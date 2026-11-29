/**
 * Descoberta de AMIs direto na AWS (DescribeImages), sempre na região escolhida.
 *
 * A AWS não tem um catálogo único de "todas as AMIs utilizáveis". O painel separa três origens:
 * - oficiais: consultadas com Owners = [conta do publicador] (a AWS garante a dona; o nome da imagem só serve para
 *   extrair a versão, nunca para decidir se ela é oficial);
 * - da conta conectada: Owners = ["self"];
 * - compartilhadas: ExecutableUsers = ["self"] e não públicas, de outra conta.
 * AMIs públicas de terceiros só aparecem quando buscadas pelo ID, marcadas como não verificadas.
 */
import { DescribeImagesCommand, EC2Client, paginateDescribeImages, type DescribeImagesCommandInput, type Filter, type Image } from "@aws-sdk/client-ec2";
import { OS_FAMILY_LABELS, type AmiSummary, type OsFamily } from "@infra/shared";
import type { AwsSession } from "./credentials";
import { AwsApiError, withAwsErrors } from "./errors";

// ---------------------------------------------------------------- cache simples com validade

export class TtlCache {
  private readonly entries = new Map<string, { at: number; value: Promise<unknown> }>();
  constructor(private readonly ttlMs: number, private readonly now: () => number = Date.now) {}

  /** Valor em cache (ou carregado agora). Falhas não ficam em cache. */
  async get<T>(key: string, refresh: boolean, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (!refresh && hit && this.now() - hit.at < this.ttlMs) {
      return hit.value as Promise<T>;
    }
    const value = load();
    this.entries.set(key, { at: this.now(), value });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    return value;
  }

  /** Quando o valor foi carregado (para o painel mostrar "atualizado às ..."). */
  loadedAt(key: string): number | undefined {
    return this.entries.get(key)?.at;
  }

  async peek<T>(key: string): Promise<T | undefined> {
    const hit = this.entries.get(key);
    if (!hit || this.now() - hit.at >= this.ttlMs) return undefined;
    return (hit.value as Promise<T>).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- publicadores oficiais

interface Parsed {
  version: string;
  /** Agrupa as builds de uma mesma versão (a mais nova de cada grupo é a "latest"). */
  group: string;
  label: string;
  lts?: boolean;
}

export interface OfficialSource {
  family: Exclude<OsFamily, "custom">;
  /** Conta da AWS do publicador (partição aws). Conferida em DescribeImages e de novo em cada resultado. */
  ownerId: string;
  ownerName: string;
  namePatterns: string[];
  parse: (name: string) => Parsed | null;
}

export const OFFICIAL_SOURCES: OfficialSource[] = [
  {
    family: "ubuntu",
    ownerId: "099720109477",
    ownerName: "Canonical",
    namePatterns: ["ubuntu/images/hvm-ssd*/ubuntu-*-server-*"],
    parse: (name) => {
      const m = /^ubuntu\/images\/hvm-ssd(?:-gp3)?\/ubuntu-([a-z]+)-(\d{2})\.(\d{2})-(?:amd64|arm64)-server-\d{8}(?:\.\d+)?$/.exec(name);
      if (!m) return null;
      const version = `${m[2]}.${m[3]}`;
      const lts = m[3] === "04" && Number(m[2]) % 2 === 0;
      return { version, group: version, lts, label: `Ubuntu ${version}${lts ? " LTS" : ""} (${m[1]})` };
    },
  },
  {
    family: "amazon-linux",
    ownerId: "137112412989",
    ownerName: "Amazon",
    namePatterns: ["al2023-ami-2023.*"],
    parse: (name) => {
      const m = /^al2023-ami-(2023\.\d+\.\d+(?:\.\d+)?)-kernel-([\d.]+)-(?:x86_64|arm64)$/.exec(name);
      if (!m) return null;
      return { version: "2023", group: `2023-kernel-${m[2]}`, label: `Amazon Linux 2023 (${m[1]}, kernel ${m[2]})` };
    },
  },
  {
    family: "debian",
    ownerId: "136693071363",
    ownerName: "Debian",
    namePatterns: ["debian-*"],
    parse: (name) => {
      const m = /^debian-(\d{2})-(?:amd64|arm64)-\d{8}-\d+$/.exec(name);
      return m ? { version: m[1]!, group: m[1]!, label: `Debian ${m[1]}` } : null;
    },
  },
  {
    family: "rhel",
    ownerId: "309956199498",
    ownerName: "Red Hat",
    namePatterns: ["RHEL-*_HVM-*"],
    parse: (name) => {
      // Só as imagens "Hourly2" (licença cobrada pela AWS); "Access2" exige assinatura Red Hat Cloud Access
      const m = /^RHEL-(\d+)\.(\d+)(?:\.\d+)?_HVM-\d{8}-(?:x86_64|arm64)-\d+-Hourly2-GP[23]$/.exec(name);
      if (!m) return null;
      const version = `${m[1]}.${m[2]}`;
      return { version, group: version, label: `Red Hat Enterprise Linux ${version}` };
    },
  },
  {
    family: "suse",
    ownerId: "013907871322",
    ownerName: "SUSE",
    namePatterns: ["suse-sles-*-hvm-ssd-*"],
    parse: (name) => {
      const m = /^suse-sles-(\d+)(?:-sp(\d+))?-v\d{8}-hvm-ssd-(?:x86_64|arm64)$/.exec(name);
      if (!m) return null;
      const version = m[2] ? `${m[1]} SP${m[2]}` : m[1]!;
      return { version, group: version, label: `SUSE Linux Enterprise Server ${version}` };
    },
  },
  {
    family: "windows",
    ownerId: "801119661308",
    ownerName: "Amazon (Windows)",
    namePatterns: ["Windows_Server-*-English-Full-Base-*"],
    parse: (name) => {
      const m = /^Windows_Server-(\d{4})-English-Full-Base-\d{4}\.\d{2}\.\d{2}$/.exec(name);
      return m ? { version: m[1]!, group: m[1]!, label: `Windows Server ${m[1]}` } : null;
    },
  },
];

const BY_OWNER = new Map(OFFICIAL_SOURCES.map((s) => [s.ownerId, s]));
/** Quantas builds por versão o painel mostra (as mais novas). */
export const BUILDS_PER_VERSION = 3;
const MAX_PAGES = 10;
const MAX_CUSTOM = 200;

// ---------------------------------------------------------------- conversão

function rootSize(image: Image): number | undefined {
  const root = image.BlockDeviceMappings?.find((b) => b.DeviceName === image.RootDeviceName);
  return root?.Ebs?.VolumeSize;
}

function base(image: Image): Omit<AmiSummary, "osFamily" | "osLabel" | "ownerName" | "source"> {
  return {
    imageId: image.ImageId ?? "",
    name: image.Name ?? image.ImageId ?? "",
    description: image.Description,
    architecture: image.Architecture ?? "",
    state: image.State ?? "unknown",
    ownerId: image.OwnerId ?? "",
    creationDate: image.CreationDate,
    deprecationTime: image.DeprecationTime,
    rootDeviceType: image.RootDeviceType ?? "",
    rootDeviceName: image.RootDeviceName,
    rootVolumeSizeGb: rootSize(image),
    virtualizationType: image.VirtualizationType ?? "",
    bootMode: image.BootMode,
    enaSupport: image.EnaSupport,
    platform: String(image.Platform ?? "").toLowerCase() === "windows" ? "windows" : "linux",
  };
}

/** Classifica uma imagem pela dona (nunca pelo nome). */
export function classifyImage(image: Image, accountId?: string): AmiSummary & { group?: string } {
  const b = base(image);
  const official = BY_OWNER.get(b.ownerId);
  if (official) {
    const parsed = official.parse(b.name);
    return {
      ...b,
      source: "official",
      osFamily: official.family,
      osVersion: parsed?.version,
      lts: parsed?.lts,
      osLabel: parsed?.label ?? `${OS_FAMILY_LABELS[official.family]} (${b.name})`,
      ownerName: official.ownerName,
      group: parsed?.group,
    };
  }
  const source = accountId && b.ownerId === accountId ? "owned" : image.Public ? "public" : "shared";
  return {
    ...b,
    source,
    osFamily: "custom",
    osLabel: `AMI personalizada (${image.PlatformDetails ?? (b.platform === "windows" ? "Windows" : "Linux/UNIX")})`,
    ownerName: source === "owned" ? "Sua conta" : `Conta ${b.ownerId}`,
  };
}

const byNewest = (a: AmiSummary, b: AmiSummary) => (b.creationDate ?? "").localeCompare(a.creationDate ?? "");

function compareVersions(a?: string, b?: string): number {
  const na = (a ?? "").match(/\d+/g)?.map(Number) ?? [];
  const nb = (b ?? "").match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (nb[i] ?? -1) - (na[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

// ---------------------------------------------------------------- serviço

export interface ImageQuery {
  region: string;
  os: OsFamily;
  architecture?: "x86_64" | "arm64";
  search?: string;
  /** Todas as builds (não só as mais novas de cada versão). */
  all?: boolean;
  refresh?: boolean;
}

export interface ImageListResult {
  region: string;
  os: OsFamily;
  architecture?: string;
  images: AmiSummary[];
  cachedAt: string;
}

export interface OsSummary {
  os: OsFamily;
  label: string;
  count: number;
  versions: string[];
  error?: string;
}

const TEN_MINUTES = 10 * 60_000;

export class AmiDiscovery {
  private readonly cache: TtlCache;

  constructor(
    private readonly session: Pick<AwsSession, "clientConfig" | "getStatus">,
    options: { ttlMs?: number; now?: () => number } = {},
  ) {
    this.cache = new TtlCache(options.ttlMs ?? TEN_MINUTES, options.now);
  }

  private ec2(region: string) {
    return new EC2Client(this.session.clientConfig(region));
  }

  private accountId(): string | undefined {
    return this.session.getStatus().accountId;
  }

  private async describeAll(region: string, input: DescribeImagesCommandInput): Promise<Image[]> {
    const images: Image[] = [];
    let pages = 0;
    for await (const page of paginateDescribeImages({ client: this.ec2(region), pageSize: 1000 }, input)) {
      images.push(...(page.Images ?? []));
      if (++pages >= MAX_PAGES) break;
    }
    return images;
  }

  private filters(architecture?: string, extra: Filter[] = []): Filter[] {
    return [
      { Name: "state", Values: ["available"] },
      { Name: "image-type", Values: ["machine"] },
      { Name: "root-device-type", Values: ["ebs"] },
      { Name: "virtualization-type", Values: ["hvm"] },
      ...(architecture ? [{ Name: "architecture", Values: [architecture] }] : []),
      ...extra,
    ];
  }

  /** Builds oficiais de uma família, agrupadas por versão (as mais novas primeiro). */
  private async official(region: string, source: OfficialSource, architecture: string | undefined, all: boolean): Promise<AmiSummary[]> {
    const raw = await withAwsErrors({ action: "ec2:DescribeImages", region }, () =>
      this.describeAll(region, { Owners: [source.ownerId], Filters: this.filters(architecture, [{ Name: "name", Values: source.namePatterns }]) }),
    );
    const groups = new Map<string, (AmiSummary & { group?: string })[]>();
    for (const image of raw) {
      // Defesa extra: a dona tem que ser a conta consultada (o filtro Owners já garante isso na AWS)
      if (image.OwnerId !== source.ownerId) continue;
      const c = classifyImage(image, this.accountId());
      if (!c.group) continue; // nomes fora do padrão (minimal, pro, eks...) ficam de fora da lista
      const key = `${c.group}|${c.architecture}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const out: AmiSummary[] = [];
    for (const list of groups.values()) {
      list.sort(byNewest);
      list.slice(0, all ? list.length : BUILDS_PER_VERSION).forEach((img, i) => {
        const { group: _group, ...rest } = img;
        out.push({ ...rest, latest: i === 0 });
      });
    }
    return out.sort((a, b) => compareVersions(a.osVersion, b.osVersion) || byNewest(a, b));
  }

  /** AMIs da conta conectada e as compartilhadas com ela. */
  private async custom(region: string, architecture: string | undefined): Promise<AmiSummary[]> {
    const account = this.accountId();
    const [owned, shared] = await Promise.all([
      withAwsErrors({ action: "ec2:DescribeImages", region }, () => this.describeAll(region, { Owners: ["self"], Filters: this.filters(architecture) })),
      withAwsErrors({ action: "ec2:DescribeImages", region }, () =>
        this.describeAll(region, { ExecutableUsers: ["self"], Filters: this.filters(architecture, [{ Name: "is-public", Values: ["false"] }]) }),
      ),
    ]);
    const seen = new Set<string>();
    return [...owned, ...shared]
      .filter((i) => i.ImageId && !seen.has(i.ImageId) && seen.add(i.ImageId))
      .map((i) => classifyImage(i, account))
      // Uma AMI compartilhada por um publicador oficial continua "oficial"; aqui ficam só as próprias e as compartilhadas
      .filter((i) => i.source === "owned" || i.source === "shared")
      .sort(byNewest)
      .slice(0, MAX_CUSTOM);
  }

  async list(q: ImageQuery): Promise<ImageListResult> {
    const key = `images:${q.region}:${q.os}:${q.architecture ?? "*"}:${q.all ? "all" : "latest"}`;
    let images = await this.cache.get(key, Boolean(q.refresh), () => {
      if (q.os === "custom") return this.custom(q.region, q.architecture);
      const source = OFFICIAL_SOURCES.find((s) => s.family === q.os)!;
      return this.official(q.region, source, q.architecture, Boolean(q.all));
    });
    if (q.search) {
      const s = q.search.trim().toLowerCase();
      images = images.filter((i) => i.imageId === s || i.name.toLowerCase().includes(s) || i.osLabel.toLowerCase().includes(s));
    }
    return { region: q.region, os: q.os, architecture: q.architecture, images, cachedAt: new Date(this.cache.loadedAt(key) ?? Date.now()).toISOString() };
  }

  /** Quais sistemas existem de fato na região (para o seletor mostrar só o que dá para escolher). */
  async operatingSystems(region: string, architecture: "x86_64" | "arm64" | undefined, refresh = false): Promise<{ region: string; operatingSystems: OsSummary[] }> {
    const families: OsFamily[] = [...OFFICIAL_SOURCES.map((s) => s.family), "custom"];
    const results = await Promise.allSettled(families.map((os) => this.list({ region, os, architecture, refresh })));
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    // Tudo falhou (ex.: região bloqueada por SCP, credencial expirada): devolve o erro em vez de uma lista vazia
    if (failures.length === results.length) {
      throw failures[0]!.reason;
    }
    return {
      region,
      operatingSystems: families.map((os, i) => {
        const r = results[i]!;
        if (r.status === "rejected") {
          return { os, label: OS_FAMILY_LABELS[os], count: 0, versions: [], error: (r.reason as Error).message };
        }
        return { os, label: OS_FAMILY_LABELS[os], count: r.value.images.length, versions: [...new Set(r.value.images.map((x) => x.osVersion).filter((v): v is string => Boolean(v)))] };
      }),
    };
  }

  /** Uma AMI pelo ID na região (própria, compartilhada, oficial ou pública). null se não existe/não está acessível. */
  async get(region: string, amiId: string): Promise<AmiSummary | null> {
    try {
      const out = await withAwsErrors({ action: "ec2:DescribeImages", region, amiId }, () =>
        this.ec2(region).send(new DescribeImagesCommand({ ImageIds: [amiId], IncludeDeprecated: true })),
      );
      const image = out.Images?.[0];
      if (!image) return null;
      const { group: _group, ...summary } = classifyImage(image, this.accountId());
      return summary;
    } catch (error) {
      if (error instanceof AwsApiError && error.kind === "ami-not-found") return null;
      throw error;
    }
  }
}
