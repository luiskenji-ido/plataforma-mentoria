import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { amiIdSchema, ARCHITECTURES, AWS_REGIONS, awsConnectionSchema, OS_FAMILIES, regionSchema } from "@infra/shared";
import { listProfiles } from "../aws/credentials";
import { validateImageSelection } from "../aws/validation";
import type { AppContext } from "../context";
import { parse } from "./util";

const flag = z
  .enum(["0", "1", "true", "false"])
  .optional()
  .transform((v) => v === "1" || v === "true");
const regionQuery = z.object({ region: regionSchema });
const archQuery = z.enum(ARCHITECTURES, { error: "Arquitetura inválida (x86_64 ou arm64)." }).optional();

export const imageValidationSchema = z.object({
  region: regionSchema,
  amiId: amiIdSchema,
  instanceType: z.string().trim().regex(/^[a-z][a-z0-9-]*\.[a-z0-9]+$/, "Tipo de instância inválido (ex.: t3.small)."),
  rootDiskGb: z.number().int().min(1).max(16384).optional(),
});

export function awsRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get("/api/aws/status", async () => ctx.session.getStatus());

  /** Conta, identidade e região da conexão atual (nunca chaves ou tokens). */
  app.get("/api/aws/connection", async () => ctx.session.getStatus());

  /** Testa a identidade (STS) e as leituras que o painel usa na região. Só leitura: não cria nada. */
  app.post("/api/aws/connection/test", async (request) => {
    const body = parse(z.object({ region: regionSchema.optional() }), request.body ?? {});
    const region = body.region ?? ctx.session.getStatus().region ?? "us-east-1";
    return ctx.catalog.testConnection(region);
  });

  app.get("/api/aws/profiles", async () => ({ profiles: await listProfiles().catch(() => []) }));

  app.post("/api/aws/connect", async (request) => {
    const input = parse(awsConnectionSchema, request.body);
    return ctx.session.connect(input);
  });

  app.post("/api/aws/disconnect", async () => {
    ctx.session.disconnect();
    return { connected: false };
  });

  /** Abre o login do IAM Identity Center no navegador (fluxo oficial da AWS CLI; o painel nunca vê senha). */
  app.post("/api/aws/sso-login", async (request) => {
    const { profile } = parse(z.object({ profile: z.string().regex(/^[\w.+@-]{1,64}$/) }), request.body);
    const r = await ctx.runner("aws", ["sso", "login", "--profile", profile], { timeoutMs: 5 * 60_000 });
    if (r.code !== 0) {
      return { ok: false, error: `O login SSO não foi concluído: ${(r.stderr || r.stdout).split("\n").slice(-3).join(" ").trim()}` };
    }
    return { ok: true };
  });

  /**
   * Regiões: sem conexão, a lista fixa do painel; conectado, as habilitadas na conta (DescribeRegions) e, com
   * probe=1, se cada uma está acessível (SCPs costumam bloquear regiões inteiras).
   */
  app.get("/api/aws/regions", async (request) => {
    const q = parse(z.object({ probe: flag, refresh: flag }), request.query);
    if (!ctx.session.getStatus().connected) {
      return { source: "static", regions: AWS_REGIONS.map((r) => ({ code: r.code, name: r.name })) };
    }
    return { source: "aws", regions: await ctx.catalog.regions(q.probe, q.refresh) };
  });

  app.get("/api/aws/instance-types", async (request) => {
    const q = parse(regionQuery.extend({ architecture: archQuery, refresh: flag }), request.query);
    const types = await ctx.catalog.instanceTypes(q.region, q.refresh);
    return { region: q.region, instanceTypes: q.architecture ? types.filter((t) => t.architectures.includes(q.architecture!)) : types };
  });

  /** Sistemas operacionais com imagens de fato disponíveis na região (oficiais, próprias e compartilhadas). */
  app.get("/api/aws/operating-systems", async (request) => {
    const q = parse(regionQuery.extend({ architecture: archQuery, refresh: flag }), request.query);
    return ctx.images.operatingSystems(q.region, q.architecture, q.refresh);
  });

  app.get("/api/aws/images", async (request) => {
    const q = parse(
      regionQuery.extend({
        os: z.enum(OS_FAMILIES, { error: `Sistema inválido (${OS_FAMILIES.join(", ")}).` }),
        architecture: archQuery,
        search: z.string().trim().max(128).regex(/^[A-Za-z0-9 ._/*()+-]*$/, "Busca com caracteres inválidos.").optional(),
        all: flag,
        refresh: flag,
      }),
      request.query,
    );
    return ctx.images.list(q);
  });

  app.get("/api/aws/images/:amiId", async (request) => {
    const { amiId } = parse(z.object({ amiId: amiIdSchema }), request.params);
    const { region } = parse(regionQuery, request.query);
    const image = await ctx.images.get(region, amiId);
    if (!image) {
      throw Object.assign(
        new Error(`A AMI ${amiId} não foi encontrada na região ${region} (ou não está acessível para esta conta). Atualize a lista de AMIs e escolha uma imagem disponível.`),
        { statusCode: 404 },
      );
    }
    return { region, image };
  });

  /** Confere a AMI na região e a compatibilidade com o tipo de instância e o disco raiz. */
  app.post("/api/aws/images/validate", async (request) => {
    const input = parse(imageValidationSchema, request.body);
    return validateImageSelection(input, { images: ctx.images, catalog: ctx.catalog, accountId: ctx.session.getStatus().accountId });
  });

  app.get("/api/aws/zones", async (request) => {
    const { region } = parse(regionQuery, request.query);
    return { zones: await ctx.catalog.availabilityZones(region) };
  });

  app.get("/api/aws/vpcs", async (request) => {
    const { region } = parse(regionQuery, request.query);
    return { vpcs: await ctx.catalog.vpcs(region) };
  });

  app.get("/api/aws/subnets", async (request) => {
    const q = parse(regionQuery.extend({ vpcId: z.string().regex(/^vpc-[0-9a-f]{8,17}$/) }), request.query);
    return { subnets: await ctx.catalog.subnets(q.region, q.vpcId) };
  });
}
