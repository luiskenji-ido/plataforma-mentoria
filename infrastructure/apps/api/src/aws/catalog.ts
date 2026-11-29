/** Dados da AWS para os formulários: regiões (com teste de acesso), tipos de instância, zonas, VPCs e sub-redes. */
import {
  DescribeAvailabilityZonesCommand,
  DescribeImagesCommand,
  DescribeInstanceTypesCommand,
  DescribeRegionsCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  EC2Client,
  type InstanceTypeInfo as Ec2InstanceTypeInfo,
  type _InstanceType as InstanceType,
} from "@aws-sdk/client-ec2";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { regionName, type InstanceTypeInfo } from "@infra/shared";
import type { AwsSession } from "./credentials";
import { describeAwsError, withAwsErrors } from "./errors";
import { TtlCache } from "./images";

export type { InstanceTypeInfo };

/** Tipos oferecidos no painel (baratos e adequados a um app web com banco). A disponibilidade vem da API da região. */
export const CURATED_INSTANCE_TYPES = [
  "t3.micro", "t3.small", "t3.medium", "t3.large", "t3.xlarge",
  "t3a.micro", "t3a.small", "t3a.medium", "t3a.large",
  "t4g.micro", "t4g.small", "t4g.medium", "t4g.large", "t4g.xlarge",
  "m6i.large", "m6i.xlarge", "m7g.large", "m7g.xlarge", "c6i.large", "c7g.large",
];

export interface RegionInfo {
  code: string;
  name: string;
  optInStatus?: string;
  /** Resultado do teste de acesso (DescribeAvailabilityZones na região); ausente se não foi testada. */
  accessible?: boolean;
  reason?: string;
}

export interface ConnectionCheck {
  action: string;
  ok: boolean;
  message: string;
  awsCode?: string;
  requestId?: string;
}

export function toInstanceTypeInfo(t: Ec2InstanceTypeInfo): InstanceTypeInfo {
  return {
    type: t.InstanceType ?? "",
    vcpus: t.VCpuInfo?.DefaultVCpus ?? 0,
    memoryGiB: Math.round(((t.MemoryInfo?.SizeInMiB ?? 0) / 1024) * 10) / 10,
    architectures: (t.ProcessorInfo?.SupportedArchitectures ?? []).filter((a) => a === "x86_64" || a === "arm64"),
    burstable: Boolean(t.BurstablePerformanceSupported),
    supportedBootModes: t.SupportedBootModes ?? [],
    virtualizationTypes: t.SupportedVirtualizationTypes ?? [],
    rootDeviceTypes: t.SupportedRootDeviceTypes ?? [],
    enaSupport: (t.NetworkInfo?.EnaSupport as InstanceTypeInfo["enaSupport"] | undefined) ?? "unsupported",
    currentGeneration: Boolean(t.CurrentGeneration),
  };
}

const TEN_MINUTES = 10 * 60_000;

export class AwsCatalog {
  private readonly cache = new TtlCache(TEN_MINUTES);

  constructor(private readonly session: Pick<AwsSession, "clientConfig" | "getStatus">) {}

  private ec2(region: string) {
    return new EC2Client(this.session.clientConfig(region));
  }

  async instanceTypes(region: string, refresh = false): Promise<InstanceTypeInfo[]> {
    return this.cache.get(`types:${region}`, refresh, () =>
      withAwsErrors({ action: "ec2:DescribeInstanceTypes", region }, async () => {
        const out = await this.ec2(region).send(new DescribeInstanceTypesCommand({ InstanceTypes: CURATED_INSTANCE_TYPES as InstanceType[] })).catch(async (error) => {
          // Algum tipo não existe na região: consulta um a um e ignora os ausentes
          if ((error as { name?: string }).name !== "InvalidInstanceType") {
            throw error;
          }
          const found = await Promise.all(
            CURATED_INSTANCE_TYPES.map((t) =>
              this.ec2(region).send(new DescribeInstanceTypesCommand({ InstanceTypes: [t as InstanceType] })).then((r) => r.InstanceTypes ?? [], () => []),
            ),
          );
          return { InstanceTypes: found.flat() };
        });
        return (out.InstanceTypes ?? [])
          .map(toInstanceTypeInfo)
          .sort((a, b) => CURATED_INSTANCE_TYPES.indexOf(a.type) - CURATED_INSTANCE_TYPES.indexOf(b.type));
      }),
    );
  }

  /** Um tipo qualquer (mesmo fora da lista do painel); undefined se não existe na região. */
  async instanceType(region: string, type: string): Promise<InstanceTypeInfo | undefined> {
    const curated = await this.cache.peek<InstanceTypeInfo[]>(`types:${region}`);
    const hit = curated?.find((t) => t.type === type);
    if (hit) return hit;
    return withAwsErrors({ action: "ec2:DescribeInstanceTypes", region, instanceType: type }, () =>
      this.ec2(region)
        .send(new DescribeInstanceTypesCommand({ InstanceTypes: [type as InstanceType] }))
        .then(
          (r) => (r.InstanceTypes?.[0] ? toInstanceTypeInfo(r.InstanceTypes[0]) : undefined),
          (error: { name?: string }) => {
            if (error.name === "InvalidInstanceType") return undefined;
            throw error;
          },
        ),
    );
  }

  /**
   * Regiões habilitadas na conta (DescribeRegions). Com probe, testa o acesso em cada uma com uma leitura barata
   * (DescribeAvailabilityZones): políticas da organização (SCP) costumam bloquear regiões inteiras.
   */
  async regions(probe: boolean, refresh = false): Promise<RegionInfo[]> {
    const home = this.session.getStatus().region ?? "us-east-1";
    const list = await this.cache.get(`regions`, refresh, () =>
      withAwsErrors({ action: "ec2:DescribeRegions", region: home }, async () => {
        const out = await this.ec2(home).send(new DescribeRegionsCommand({ AllRegions: true }));
        return (out.Regions ?? [])
          .filter((r) => r.RegionName && r.OptInStatus !== "not-opted-in")
          .map((r): RegionInfo => ({ code: r.RegionName!, name: regionName(r.RegionName!), optInStatus: r.OptInStatus }))
          .sort((a, b) => a.code.localeCompare(b.code));
      }),
    );
    if (!probe) return list;
    return this.cache.get(`regions:probe`, refresh, () =>
      Promise.all(
        list.map(async (r) => {
          const check = await this.probe(r.code, "ec2:DescribeAvailabilityZones", () => this.ec2(r.code).send(new DescribeAvailabilityZonesCommand({})));
          return { ...r, accessible: check.ok, reason: check.ok ? undefined : check.message };
        }),
      ),
    );
  }

  private async probe(region: string, action: string, fn: () => Promise<unknown>): Promise<ConnectionCheck> {
    try {
      await fn();
      return { action, ok: true, message: "ok" };
    } catch (error) {
      const e = describeAwsError(error, { action, region });
      return { action, ok: false, message: e.message, awsCode: e.awsCode, requestId: e.requestId };
    }
  }

  /** Teste de conexão: identidade (STS) e as leituras que o painel usa na região. Não cria nada. */
  async testConnection(region: string): Promise<{ ok: boolean; region: string; accountId?: string; arn?: string; checks: ConnectionCheck[] }> {
    const cfg = this.session.clientConfig(region);
    let accountId: string | undefined;
    let arn: string | undefined;
    const checks: ConnectionCheck[] = [];
    checks.push(await this.probe(region, "sts:GetCallerIdentity", async () => {
      const id = await new STSClient(cfg).send(new GetCallerIdentityCommand({}));
      accountId = id.Account;
      arn = id.Arn;
    }));
    const ec2 = this.ec2(region);
    checks.push(await this.probe(region, "ec2:DescribeRegions", () => ec2.send(new DescribeRegionsCommand({}))));
    checks.push(await this.probe(region, "ec2:DescribeImages", () => ec2.send(new DescribeImagesCommand({ Owners: ["self"], MaxResults: 5 }))));
    checks.push(await this.probe(region, "ec2:DescribeInstanceTypes", () => ec2.send(new DescribeInstanceTypesCommand({ MaxResults: 5 }))));
    checks.push(await this.probe(region, "ec2:DescribeAvailabilityZones", () => ec2.send(new DescribeAvailabilityZonesCommand({}))));
    return { ok: checks.every((c) => c.ok), region, accountId, arn, checks };
  }

  async availabilityZones(region: string): Promise<string[]> {
    return withAwsErrors({ action: "ec2:DescribeAvailabilityZones", region }, async () => {
      const out = await this.ec2(region).send(new DescribeAvailabilityZonesCommand({
        Filters: [{ Name: "state", Values: ["available"] }, { Name: "zone-type", Values: ["availability-zone"] }],
      }));
      return (out.AvailabilityZones ?? []).map((z) => z.ZoneName ?? "").filter(Boolean).sort();
    });
  }

  async vpcs(region: string) {
    return withAwsErrors({ action: "ec2:DescribeVpcs", region }, async () => {
      const out = await this.ec2(region).send(new DescribeVpcsCommand({}));
      return (out.Vpcs ?? []).map((v) => ({
        id: v.VpcId ?? "",
        cidr: v.CidrBlock ?? "",
        isDefault: Boolean(v.IsDefault),
        name: v.Tags?.find((t) => t.Key === "Name")?.Value ?? "",
      }));
    });
  }

  async subnets(region: string, vpcId: string) {
    return withAwsErrors({ action: "ec2:DescribeSubnets", region }, async () => {
      const out = await this.ec2(region).send(new DescribeSubnetsCommand({ Filters: [{ Name: "vpc-id", Values: [vpcId] }] }));
      return (out.Subnets ?? []).map((s) => ({
        id: s.SubnetId ?? "",
        cidr: s.CidrBlock ?? "",
        availabilityZone: s.AvailabilityZone ?? "",
        publicByDefault: Boolean(s.MapPublicIpOnLaunch),
        name: s.Tags?.find((t) => t.Key === "Name")?.Value ?? "",
      }));
    });
  }
}
