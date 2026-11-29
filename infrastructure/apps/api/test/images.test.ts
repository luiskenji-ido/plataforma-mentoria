/**
 * Descoberta de AMIs, compatibilidade AMI × tipo, erros da AWS e rotas /api/aws/* — tudo com a AWS simulada
 * (aws-sdk-client-mock). Os IDs de AMI e de conta aqui são fictícios.
 */
import {
  DescribeAvailabilityZonesCommand,
  DescribeImagesCommand,
  DescribeInstanceTypesCommand,
  DescribeRegionsCommand,
  EC2Client,
  type Image,
} from "@aws-sdk/client-ec2";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { mockClient } from "aws-sdk-client-mock";
import { afterEach, describe, expect, it } from "vitest";
import { checkCompatibility, deploymentIssues } from "@infra/shared";
import { AwsCatalog } from "../src/aws/catalog";
import { AwsApiError, describeAwsError } from "../src/aws/errors";
import { AmiDiscovery, OFFICIAL_SOURCES, classifyImage } from "../src/aws/images";
import { validateImageSelection } from "../src/aws/validation";
import type { AppContext } from "../src/context";
import { HEADERS, instanceTypeInfo, makeApp, ubuntuAmi } from "./helpers";

const ec2 = mockClient(EC2Client);
const sts = mockClient(STSClient);
afterEach(() => {
  ec2.reset();
  sts.reset();
});

const ACCOUNT = "111122223333";
const CANONICAL = "099720109477";
const session = {
  clientConfig: (region?: string) => ({ region: region ?? "us-east-2", credentials: async () => ({ accessKeyId: "a", secretAccessKey: "b" }), maxAttempts: 1 }),
  getStatus: () => ({ connected: true, accountId: ACCOUNT, region: "us-east-2" }),
} as unknown as AppContext["session"];

function img(name: string, overrides: Partial<Image> = {}): Image {
  return {
    ImageId: `ami-0${Math.abs(hash(name)).toString(16).padStart(16, "0").slice(0, 16)}`,
    Name: name,
    OwnerId: CANONICAL,
    State: "available",
    Architecture: "x86_64",
    CreationDate: "2026-11-01T00:00:00.000Z",
    RootDeviceType: "ebs",
    RootDeviceName: "/dev/sda1",
    BlockDeviceMappings: [{ DeviceName: "/dev/sda1", Ebs: { VolumeSize: 8 } }],
    VirtualizationType: "hvm",
    EnaSupport: true,
    ...overrides,
  };
}
function hash(s: string) {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}
const awsError = (name: string, message = name) => Object.assign(new Error(message), { name, $metadata: { httpStatusCode: 403, requestId: "req-123" } });

describe("descoberta de AMIs oficiais", () => {
  it("consulta pela conta do publicador, na arquitetura pedida, e agrupa por versão", async () => {
    ec2.on(DescribeImagesCommand).resolves({
      Images: [
        img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120", { CreationDate: "2026-11-20T00:00:00Z" }),
        img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261001", { CreationDate: "2026-10-01T00:00:00Z" }),
        img("ubuntu/images/hvm-ssd-gp3/ubuntu-resolute-26.04-amd64-server-20261115", { CreationDate: "2026-11-15T00:00:00Z" }),
        img("ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-20261110", { CreationDate: "2026-11-10T00:00:00Z" }),
        img("ubuntu/images/hvm-ssd-gp3/ubuntu-questing-25.10-amd64-server-20261110"),
        // Nome fora do padrão (ex.: imagem de outro produto): fica de fora
        img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-something-else"),
      ],
    });
    const r = await new AmiDiscovery(session).list({ region: "us-east-2", os: "ubuntu", architecture: "x86_64" });
    const input = ec2.commandCalls(DescribeImagesCommand)[0]!.args[0].input;
    expect(input.Owners).toEqual([CANONICAL]);
    expect(input.Filters).toEqual(expect.arrayContaining([{ Name: "architecture", Values: ["x86_64"] }, { Name: "state", Values: ["available"] }]));
    expect(r.images.map((i) => i.osVersion)).toEqual(["26.04", "25.10", "24.04", "24.04", "22.04"]);
    expect(r.images.find((i) => i.osVersion === "24.04" && i.latest)?.name).toMatch(/20261120$/);
    expect(r.images.find((i) => i.osVersion === "26.04")).toMatchObject({ lts: true, source: "official", ownerName: "Canonical", rootVolumeSizeGb: 8 });
    expect(r.images.find((i) => i.osVersion === "25.10")?.lts).toBe(false);
  });

  it("nunca confia no nome: imagem 'ubuntu' de outra dona é descartada", async () => {
    ec2.on(DescribeImagesCommand).resolves({ Images: [img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120", { OwnerId: "999999999999" })] });
    const r = await new AmiDiscovery(session).list({ region: "us-east-2", os: "ubuntu" });
    expect(r.images).toHaveLength(0);
    expect(classifyImage(img("ubuntu-noble-24.04", { OwnerId: "999999999999", Public: true }), ACCOUNT)).toMatchObject({ source: "public", osFamily: "custom" });
  });

  it("cada família usa a conta oficial do publicador e extrai a versão do nome", () => {
    const parse = (family: string, name: string) => OFFICIAL_SOURCES.find((s) => s.family === family)!.parse(name);
    expect(parse("amazon-linux", "al2023-ami-2023.12.20261127.0-kernel-6.18-x86_64")).toMatchObject({ version: "2023" });
    expect(parse("amazon-linux", "al2023-ami-minimal-2023.12.20261127.0-kernel-6.18-x86_64")).toBeNull();
    expect(parse("debian", "debian-13-arm64-20261123-2671")).toMatchObject({ version: "13" });
    expect(parse("debian", "debian-12-backports-amd64-20261117-2665")).toBeNull();
    expect(parse("rhel", "RHEL-9.8.0_HVM-20261021-x86_64-0-Hourly2-GP3")).toMatchObject({ version: "9.8" });
    expect(parse("rhel", "RHEL-9.8.0_HVM-20261021-x86_64-0-Access2-GP3")).toBeNull();
    expect(parse("suse", "suse-sles-15-sp6-v20261116-hvm-ssd-x86_64")).toMatchObject({ version: "15 SP6" });
    expect(parse("windows", "Windows_Server-2022-English-Full-Base-2026.11.19")).toMatchObject({ version: "2022" });
    expect(new Set(OFFICIAL_SOURCES.map((s) => s.ownerId)).size).toBe(OFFICIAL_SOURCES.length);
  });

  it("usa a região pedida em cada consulta (resultados diferentes por região)", async () => {
    ec2.on(DescribeImagesCommand).callsFake(async (_input, getClient) => {
      const region = await getClient().config.region();
      const name = region === "us-east-2" ? "ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120" : "ubuntu/images/hvm-ssd-gp3/ubuntu-resolute-26.04-amd64-server-20261115";
      return { Images: [img(name)] };
    });
    const d = new AmiDiscovery(session);
    const [a, b] = await Promise.all([d.list({ region: "us-east-2", os: "ubuntu" }), d.list({ region: "sa-east-1", os: "ubuntu" })]);
    expect(a.images.map((i) => i.osVersion)).toEqual(["24.04"]);
    expect(b.images.map((i) => i.osVersion)).toEqual(["26.04"]);
  });

  it("pagina até o fim (NextToken)", async () => {
    ec2.on(DescribeImagesCommand)
      .resolvesOnce({ Images: [img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120")], NextToken: "p2" })
      .resolvesOnce({ Images: [img("ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-20261110")] });
    const r = await new AmiDiscovery(session).list({ region: "us-east-2", os: "ubuntu" });
    expect(ec2.commandCalls(DescribeImagesCommand)).toHaveLength(2);
    expect(ec2.commandCalls(DescribeImagesCommand)[1]!.args[0].input.NextToken).toBe("p2");
    expect(r.images).toHaveLength(2);
  });

  it("guarda em cache por 10 minutos; refresh busca de novo na AWS", async () => {
    let now = 0;
    ec2.on(DescribeImagesCommand).resolves({ Images: [img("debian-12-amd64-20261117-2665", { OwnerId: "136693071363" })] });
    const d = new AmiDiscovery(session, { now: () => now });
    await d.list({ region: "us-east-2", os: "debian" });
    await d.list({ region: "us-east-2", os: "debian" });
    expect(ec2.commandCalls(DescribeImagesCommand)).toHaveLength(1);
    await d.list({ region: "us-east-2", os: "debian", refresh: true });
    expect(ec2.commandCalls(DescribeImagesCommand)).toHaveLength(2);
    now = 11 * 60_000;
    await d.list({ region: "us-east-2", os: "debian" });
    expect(ec2.commandCalls(DescribeImagesCommand)).toHaveLength(3);
  });

  it("busca por ID ou nome filtra a lista", async () => {
    ec2.on(DescribeImagesCommand).resolves({
      Images: [img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120"), img("ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-20261110")],
    });
    const d = new AmiDiscovery(session);
    expect((await d.list({ region: "us-east-2", os: "ubuntu", search: "jammy" })).images).toHaveLength(1);
    const all = await d.list({ region: "us-east-2", os: "ubuntu" });
    expect((await d.list({ region: "us-east-2", os: "ubuntu", search: all.images[0]!.imageId })).images).toHaveLength(1);
  });
});

describe("AMIs da conta e compartilhadas", () => {
  it("lista as próprias (Owners=self) e as compartilhadas (ExecutableUsers=self, não públicas)", async () => {
    ec2.on(DescribeImagesCommand, { Owners: ["self"] }).resolves({ Images: [img("minha-base-ubuntu-2026", { OwnerId: ACCOUNT, PlatformDetails: "Linux/UNIX" })] });
    ec2.on(DescribeImagesCommand, { ExecutableUsers: ["self"] }).resolves({
      Images: [
        img("golden-image-time-plataforma", { OwnerId: "444455556666" }),
        // A própria AMI também volta em ExecutableUsers: não duplica
        img("minha-base-ubuntu-2026", { OwnerId: ACCOUNT }),
      ],
    });
    const r = await new AmiDiscovery(session).list({ region: "us-east-2", os: "custom" });
    expect(r.images.map((i) => [i.name, i.source, i.ownerName])).toEqual(
      expect.arrayContaining([["minha-base-ubuntu-2026", "owned", "Sua conta"], ["golden-image-time-plataforma", "shared", "Conta 444455556666"]]),
    );
    expect(r.images).toHaveLength(2);
    const shared = ec2.commandCalls(DescribeImagesCommand, { ExecutableUsers: ["self"] })[0]!.args[0].input;
    expect(shared.Filters).toEqual(expect.arrayContaining([{ Name: "is-public", Values: ["false"] }]));
  });

  it("seletor de sistemas: só famílias com imagem; erro de todas devolve o erro (não lista vazia)", async () => {
    ec2.on(DescribeImagesCommand).resolves({ Images: [] });
    ec2.on(DescribeImagesCommand, { Owners: [CANONICAL] }).resolves({ Images: [img("ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120")] });
    const r = await new AmiDiscovery(session).operatingSystems("us-east-2", "x86_64");
    expect(r.operatingSystems.find((o) => o.os === "ubuntu")).toMatchObject({ count: 1, versions: ["24.04"] });
    expect(r.operatingSystems.find((o) => o.os === "debian")?.count).toBe(0);

    ec2.reset();
    ec2.on(DescribeImagesCommand).rejects(awsError("UnauthorizedOperation", "not authorized to perform: ec2:DescribeImages with an explicit deny in a service control policy"));
    await expect(new AmiDiscovery(session).operatingSystems("us-east-1", "x86_64")).rejects.toMatchObject({ statusCode: 403, kind: "scp-deny" });
  });
});

describe("AMI pelo ID", () => {
  it("inexistente ou de outra região: null", async () => {
    ec2.on(DescribeImagesCommand).rejects(awsError("InvalidAMIID.NotFound", "The image id '[ami-0aaaaaaaaaaaaaaaa]' does not exist"));
    expect(await new AmiDiscovery(session).get("us-east-2", "ami-0aaaaaaaaaaaaaaaa")).toBeNull();
  });

  it("sem permissão: erro claro (não vira 'não encontrada')", async () => {
    ec2.on(DescribeImagesCommand).rejects(awsError("UnauthorizedOperation", "You are not authorized to perform this operation."));
    await expect(new AmiDiscovery(session).get("us-east-2", "ami-0aaaaaaaaaaaaaaaa")).rejects.toThrow(/não têm permissão para ec2:DescribeImages/);
  });
});

describe("compatibilidade AMI × tipo de instância", () => {
  const codes = (issues: { code: string; severity: string }[]) => issues.filter((i) => i.severity === "error").map((i) => i.code);

  it("Ubuntu x86_64 oficial em t3.medium: tudo certo", () => {
    expect(checkCompatibility(ubuntuAmi(), instanceTypeInfo(), { rootDiskGb: 20 })).toEqual([]);
  });

  it("ARM64 em tipo x86: bloqueia e explica", () => {
    const issues = checkCompatibility(ubuntuAmi({ architecture: "arm64" }), instanceTypeInfo());
    expect(codes(issues)).toEqual(["ARCH_MISMATCH"]);
    expect(issues[0]!.message).toMatch(/ARM64.*t3\.medium.*Graviton/);
  });

  it("x86_64 em Graviton: bloqueia", () => {
    expect(codes(checkCompatibility(ubuntuAmi(), instanceTypeInfo({ type: "t4g.medium", architectures: ["arm64"] })))).toEqual(["ARCH_MISMATCH"]);
  });

  it("arquitetura sem suporte, instance-store, UEFI, ENA e disco menor que o snapshot", () => {
    expect(codes(checkCompatibility(ubuntuAmi({ architecture: "i386" }), instanceTypeInfo({ architectures: ["i386", "x86_64"] })))).toContain("ARCH_UNSUPPORTED");
    expect(codes(checkCompatibility(ubuntuAmi({ rootDeviceType: "instance-store" }), instanceTypeInfo()))).toContain("ROOT_DEVICE_UNSUPPORTED");
    expect(codes(checkCompatibility(ubuntuAmi({ bootMode: "uefi" }), instanceTypeInfo({ supportedBootModes: ["legacy-bios"] })))).toContain("BOOT_MODE_MISMATCH");
    expect(codes(checkCompatibility(ubuntuAmi({ enaSupport: false }), instanceTypeInfo()))).toContain("ENA_REQUIRED");
    expect(codes(checkCompatibility(ubuntuAmi({ rootVolumeSizeGb: 30 }), instanceTypeInfo(), { rootDiskGb: 20 }))).toContain("ROOT_DISK_TOO_SMALL");
    expect(codes(checkCompatibility(ubuntuAmi({ state: "deregistered" }), instanceTypeInfo()))).toContain("AMI_UNAVAILABLE");
    expect(codes(checkCompatibility(ubuntuAmi(), undefined, { instanceType: "x9.huge", region: "us-east-2" }))).toEqual(["INSTANCE_TYPE_UNAVAILABLE"]);
  });

  it("deploy automático: Ubuntu oficial ok; outros oficiais e Windows bloqueiam; própria avisa; pública de terceiro bloqueia", () => {
    expect(deploymentIssues(ubuntuAmi())).toEqual([]);
    expect(deploymentIssues({ osFamily: "debian", osLabel: "Debian 12", source: "official", platform: "linux" })[0]).toMatchObject({ code: "DEPLOY_UNSUPPORTED_OS", severity: "error" });
    expect(deploymentIssues({ osFamily: "windows", osLabel: "Windows Server 2022", source: "official", platform: "windows" })[0]?.severity).toBe("error");
    expect(deploymentIssues({ osFamily: "custom", osLabel: "x", source: "owned", platform: "linux" })[0]).toMatchObject({ code: "DEPLOY_ASSUMES_UBUNTU", severity: "warning" });
    expect(deploymentIssues({ osFamily: "custom", osLabel: "x", source: "public", platform: "linux" })[0]).toMatchObject({ code: "AMI_UNTRUSTED", severity: "error" });
  });

  it("validação completa: AMI ausente vira AMI_NOT_FOUND", async () => {
    const r = await validateImageSelection(
      { region: "us-east-2", amiId: "ami-0aaaaaaaaaaaaaaaa", instanceType: "t3.medium" },
      { images: { get: async () => null }, catalog: { instanceType: async () => instanceTypeInfo() } },
    );
    expect(r).toMatchObject({ ok: false, image: null, issues: [{ code: "AMI_NOT_FOUND" }] });
    expect(r.issues[0]!.message).toMatch(/não foi encontrada na região us-east-2/);
  });
});

describe("erros da AWS viram mensagens acionáveis", () => {
  it.each([
    ["UnauthorizedOperation", "with an explicit deny in a service control policy", 403, "scp-deny", /SCP/],
    ["AccessDeniedException", "not authorized", 403, "access-denied", /permissão/],
    ["ExpiredToken", "expired", 401, "credentials", /expiraram/],
    ["InvalidClientTokenId", "invalid", 401, "credentials", /Reconecte/],
    ["InvalidAMIID.NotFound", "does not exist", 404, "ami-not-found", /não foi encontrada/],
    ["OptInRequired", "opt in", 400, "region", /inválida ou não está habilitada/],
    ["RequestLimitExceeded", "slow down", 503, "throttled", /limitou/],
    ["InternalError", "boom", 502, "aws", /código InternalError, request ID req-123/],
  ])("%s → %i", (name, message, status, kind, text) => {
    const e = describeAwsError(awsError(name, message), { action: "ec2:DescribeImages", region: "us-east-1", amiId: "ami-0aaaaaaaaaaaaaaaa" });
    expect(e).toBeInstanceOf(AwsApiError);
    expect(e).toMatchObject({ statusCode: status, kind, awsCode: name, requestId: "req-123" });
    expect(e.message).toMatch(text);
    // Nunca devolve o texto cru da AWS (ARNs, IDs de conta)
    expect(e.message).not.toContain(message);
  });

  it("falha de rede/tempo esgotado", () => {
    expect(describeAwsError(Object.assign(new Error("timeout"), { name: "TimeoutError" })).statusCode).toBe(504);
  });
});

describe("regiões e teste de conexão", () => {
  it("marca as regiões bloqueadas por SCP", async () => {
    ec2.on(DescribeRegionsCommand).resolves({ Regions: [{ RegionName: "us-east-1", OptInStatus: "opt-in-not-required" }, { RegionName: "us-east-2", OptInStatus: "opt-in-not-required" }, { RegionName: "af-south-1", OptInStatus: "not-opted-in" }] });
    ec2.on(DescribeAvailabilityZonesCommand).callsFake(async (_input, getClient) => {
      if ((await getClient().config.region()) === "us-east-1") throw awsError("UnauthorizedOperation", "explicit deny in a service control policy");
      return { AvailabilityZones: [] };
    });
    const regions = await new AwsCatalog(session).regions(true);
    expect(regions.map((r) => [r.code, r.accessible])).toEqual([["us-east-1", false], ["us-east-2", true]]);
    expect(regions[0]!.reason).toMatch(/SCP/);
  });

  it("testa identidade e leituras sem criar nada", async () => {
    sts.on(GetCallerIdentityCommand).resolves({ Account: ACCOUNT, Arn: `arn:aws:iam::${ACCOUNT}:user/dev` });
    ec2.on(DescribeRegionsCommand).resolves({ Regions: [] });
    ec2.on(DescribeImagesCommand).rejects(awsError("UnauthorizedOperation", "not authorized"));
    ec2.on(DescribeInstanceTypesCommand).resolves({ InstanceTypes: [] });
    ec2.on(DescribeAvailabilityZonesCommand).resolves({ AvailabilityZones: [] });
    const r = await new AwsCatalog(session).testConnection("us-east-2");
    expect(r).toMatchObject({ ok: false, accountId: ACCOUNT });
    expect(r.checks.map((c) => [c.action, c.ok])).toEqual([
      ["sts:GetCallerIdentity", true],
      ["ec2:DescribeRegions", true],
      ["ec2:DescribeImages", false],
      ["ec2:DescribeInstanceTypes", true],
      ["ec2:DescribeAvailabilityZones", true],
    ]);
  });

  it("tipos de instância trazem modos de boot, virtualização e ENA", async () => {
    ec2.on(DescribeInstanceTypesCommand).resolves({
      InstanceTypes: [{ InstanceType: "t4g.medium", VCpuInfo: { DefaultVCpus: 2 }, MemoryInfo: { SizeInMiB: 4096 }, ProcessorInfo: { SupportedArchitectures: ["arm64"] }, SupportedBootModes: ["uefi"], SupportedVirtualizationTypes: ["hvm"], NetworkInfo: { EnaSupport: "required" } as never }],
    });
    expect(await new AwsCatalog(session).instanceTypes("us-east-2")).toEqual([expect.objectContaining({ type: "t4g.medium", architectures: ["arm64"], supportedBootModes: ["uefi"], enaSupport: "required" })]);
  });
});

describe("rotas /api/aws", () => {
  const images = {
    list: async () => ({ region: "us-east-2", os: "ubuntu", images: [ubuntuAmi()], cachedAt: new Date().toISOString() }),
    get: async (_r: string, id: string) => (id === "ami-0123456789abcdef0" ? ubuntuAmi() : null),
    operatingSystems: async () => ({ region: "us-east-2", operatingSystems: [] }),
  } as unknown as AppContext["images"];
  const catalog = { instanceType: async (_r: string, t: string) => (t === "t3.medium" ? instanceTypeInfo() : instanceTypeInfo({ type: t, architectures: ["arm64"] })) } as unknown as AppContext["catalog"];

  it("valida a consulta: região, sistema e arquitetura", async () => {
    const { app } = await makeApp({ images });
    expect((await app.inject({ method: "GET", url: "/api/aws/images?region=us-east-2&os=ubuntu&architecture=x86_64", headers: HEADERS })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/aws/images?region=marte-1&os=ubuntu", headers: HEADERS })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/aws/images?region=us-east-2&os=beos", headers: HEADERS })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/aws/images?region=us-east-2&os=ubuntu&architecture=sparc", headers: HEADERS })).statusCode).toBe(400);
  });

  it("GET /api/aws/images/:amiId: ID inválido 400, inexistente 404 com mensagem clara", async () => {
    const { app } = await makeApp({ images });
    expect((await app.inject({ method: "GET", url: "/api/aws/images/ami-xyz?region=us-east-2", headers: HEADERS })).statusCode).toBe(400);
    const missing = await app.inject({ method: "GET", url: "/api/aws/images/ami-0aaaaaaaaaaaaaaaa?region=us-east-2", headers: HEADERS });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toMatch(/Atualize a lista de AMIs/);
  });

  it("POST /api/aws/images/validate explica a incompatibilidade de arquitetura", async () => {
    const { app } = await makeApp({ images, catalog });
    const ok = await app.inject({ method: "POST", url: "/api/aws/images/validate", headers: HEADERS, payload: { region: "us-east-2", amiId: "ami-0123456789abcdef0", instanceType: "t3.medium", rootDiskGb: 20 } });
    expect(ok.json()).toMatchObject({ ok: true, issues: [] });
    const bad = await app.inject({ method: "POST", url: "/api/aws/images/validate", headers: HEADERS, payload: { region: "us-east-2", amiId: "ami-0123456789abcdef0", instanceType: "t4g.medium" } });
    expect(bad.json()).toMatchObject({ ok: false, issues: [{ code: "ARCH_MISMATCH" }] });
  });

  it("erro cru do SDK não vira 'Erro interno.'", async () => {
    const failing = { ...images, list: async () => Promise.reject(awsError("UnauthorizedOperation", "explicit deny in a service control policy")) } as unknown as AppContext["images"];
    const { app } = await makeApp({ images: failing });
    const r = await app.inject({ method: "GET", url: "/api/aws/images?region=us-east-1&os=ubuntu", headers: HEADERS });
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toMatch(/SCP/);
    expect(r.json().error).not.toMatch(/Erro interno/);
  });

  it("sem conexão: regiões fixas do painel", async () => {
    const { app } = await makeApp();
    const r = await app.inject({ method: "GET", url: "/api/aws/regions", headers: HEADERS });
    expect(r.json().source).toBe("static");
  });
});
