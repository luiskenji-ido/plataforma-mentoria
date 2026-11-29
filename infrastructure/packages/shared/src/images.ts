/**
 * Catálogo de AMIs: famílias de sistema operacional, origem da imagem e compatibilidade AMI × tipo de instância.
 * Código puro (sem AWS SDK): a API usa para validar antes do Pulumi e o painel usa para bloquear combinações erradas.
 */

export const OS_FAMILIES = ["ubuntu", "amazon-linux", "debian", "rhel", "suse", "windows", "custom"] as const;
export type OsFamily = (typeof OS_FAMILIES)[number];

export const OS_FAMILY_LABELS: Record<OsFamily, string> = {
  ubuntu: "Ubuntu",
  "amazon-linux": "Amazon Linux",
  debian: "Debian",
  rhel: "Red Hat Enterprise Linux",
  suse: "SUSE Linux Enterprise",
  windows: "Windows Server",
  custom: "AMIs próprias / compartilhadas",
};

/**
 * De onde a AMI vem:
 * - official: dona é um publicador confiável, consultado na AWS pelo ID da conta dele (nunca pelo nome da imagem);
 * - owned: da conta AWS conectada;
 * - shared: de outra conta, compartilhada explicitamente com a conta conectada;
 * - public: pública de um terceiro não verificado (só aparece na busca por ID).
 */
export const IMAGE_SOURCES = ["official", "owned", "shared", "public"] as const;
export type ImageSource = (typeof IMAGE_SOURCES)[number];
export const IMAGE_SOURCE_LABELS: Record<ImageSource, string> = {
  official: "Oficial",
  owned: "Da sua conta",
  shared: "Compartilhada",
  public: "Pública de terceiro",
};

export interface AmiSummary {
  imageId: string;
  name: string;
  description?: string;
  osFamily: OsFamily;
  osVersion?: string;
  /** Rótulo legível, ex.: "Ubuntu 24.04 LTS". */
  osLabel: string;
  lts?: boolean;
  /** x86_64, arm64 (ou i386/x86_64_mac/arm64_mac, que o painel não suporta). */
  architecture: string;
  state: string;
  ownerId: string;
  /** Nome do publicador (Canonical, Amazon…), "Sua conta" ou "Conta 123…". */
  ownerName: string;
  source: ImageSource;
  creationDate?: string;
  deprecationTime?: string;
  rootDeviceType: string;
  rootDeviceName?: string;
  /** Tamanho do snapshot do disco raiz da AMI (o disco da instância não pode ser menor). */
  rootVolumeSizeGb?: number;
  virtualizationType: string;
  bootMode?: string;
  enaSupport?: boolean;
  platform: "linux" | "windows";
  /** A mais recente da versão (por arquitetura) entre as listadas. */
  latest?: boolean;
}

export interface InstanceTypeInfo {
  type: string;
  vcpus: number;
  memoryGiB: number;
  architectures: string[];
  burstable: boolean;
  supportedBootModes: string[];
  virtualizationTypes: string[];
  rootDeviceTypes: string[];
  enaSupport: "required" | "supported" | "unsupported";
  currentGeneration: boolean;
}

export interface CompatibilityIssue {
  code:
    | "AMI_NOT_FOUND"
    | "AMI_UNAVAILABLE"
    | "AMI_DEPRECATED"
    | "AMI_UNTRUSTED"
    | "ARCH_UNSUPPORTED"
    | "ARCH_MISMATCH"
    | "INSTANCE_TYPE_UNAVAILABLE"
    | "VIRTUALIZATION_MISMATCH"
    | "ROOT_DEVICE_UNSUPPORTED"
    | "BOOT_MODE_MISMATCH"
    | "ENA_REQUIRED"
    | "ROOT_DISK_TOO_SMALL"
    | "DEPLOY_UNSUPPORTED_OS"
    | "DEPLOY_ASSUMES_UBUNTU";
  severity: "error" | "warning";
  message: string;
}

const ARCH_LABEL: Record<string, string> = { x86_64: "x86_64", arm64: "ARM64", i386: "i386 (32 bits)", x86_64_mac: "x86_64 (Mac)", arm64_mac: "ARM64 (Mac)" };
const archLabel = (a: string) => ARCH_LABEL[a] ?? a;

/** O que o fluxo do painel (cloud-init com apt + agente SSM pré-instalado + Docker) consegue implantar nessa imagem. */
export function deploymentIssues(image: Pick<AmiSummary, "osFamily" | "osLabel" | "source" | "platform">): CompatibilityIssue[] {
  if (image.source === "public") {
    return [{
      code: "AMI_UNTRUSTED",
      severity: "error",
      message: "Esta AMI é pública e de um publicador não verificado. Use uma imagem oficial ou copie a AMI para a sua conta (ela passa a ser uma AMI própria).",
    }];
  }
  if (image.platform === "windows") {
    return [{ code: "DEPLOY_UNSUPPORTED_OS", severity: "error", message: "O painel implanta contêineres Linux com Docker: imagens Windows Server podem ser listadas, mas não provisionadas por este fluxo." }];
  }
  if (image.source === "official" && image.osFamily !== "ubuntu") {
    return [{
      code: "DEPLOY_UNSUPPORTED_OS",
      severity: "error",
      message: `A instalação automática do Docker e o deploy do app usam cloud-init com apt, snap e o agente SSM do Ubuntu. ${image.osLabel} ainda não é suportado por este fluxo: escolha uma AMI do Ubuntu.`,
    }];
  }
  if (image.source !== "official") {
    return [{
      code: "DEPLOY_ASSUMES_UBUNTU",
      severity: "warning",
      message: "AMI própria/compartilhada: o bootstrap assume uma base Ubuntu com cloud-init, apt, snap e o agente SSM. Confirme que a imagem atende a isso.",
    }];
  }
  return [];
}

/**
 * Compatibilidade entre a AMI e o tipo de instância (e o disco raiz pedido). Erros impedem o provisionamento;
 * avisos só informam. Sem o tipo (não existe na região), devolve o erro correspondente.
 */
export function checkCompatibility(
  image: AmiSummary,
  type: InstanceTypeInfo | undefined,
  opts: { instanceType?: string; region?: string; rootDiskGb?: number } = {},
): CompatibilityIssue[] {
  const issues: CompatibilityIssue[] = [];
  const err = (code: CompatibilityIssue["code"], message: string) => issues.push({ code, severity: "error", message });

  if (image.state !== "available") {
    err("AMI_UNAVAILABLE", `A AMI ${image.imageId} está no estado "${image.state}" e não pode ser usada. Atualize a lista e escolha uma imagem disponível.`);
  }
  if (image.deprecationTime && Date.parse(image.deprecationTime) <= Date.now()) {
    issues.push({ code: "AMI_DEPRECATED", severity: "warning", message: `A AMI foi marcada como obsoleta em ${image.deprecationTime.slice(0, 10)}: prefira a versão mais recente.` });
  }
  if (image.architecture !== "x86_64" && image.architecture !== "arm64") {
    err("ARCH_UNSUPPORTED", `A arquitetura ${archLabel(image.architecture)} não é suportada pelo painel (use x86_64 ou ARM64).`);
  }
  if (image.rootDeviceType !== "ebs") {
    err("ROOT_DEVICE_UNSUPPORTED", "A AMI usa disco raiz instance-store; o painel cria o disco raiz em EBS (gp3/gp2). Escolha uma AMI com disco raiz EBS.");
  }

  if (!type) {
    err("INSTANCE_TYPE_UNAVAILABLE", `O tipo de instância ${opts.instanceType ?? "escolhido"} não está disponível${opts.region ? ` em ${opts.region}` : " na região"}.`);
  } else {
    if (!type.architectures.includes(image.architecture)) {
      err(
        "ARCH_MISMATCH",
        `A AMI usa arquitetura ${archLabel(image.architecture)}, mas o tipo ${type.type} só suporta ${type.architectures.map(archLabel).join("/") || "outra arquitetura"}. ` +
          (image.architecture === "arm64" ? "Use um tipo Graviton (ex.: t4g, m7g, c7g)." : "Use um tipo x86 (ex.: t3, t3a, m6i)."),
      );
    }
    if (type.virtualizationTypes.length && !type.virtualizationTypes.includes(image.virtualizationType)) {
      err("VIRTUALIZATION_MISMATCH", `A AMI usa virtualização ${image.virtualizationType}, que o tipo ${type.type} não suporta (${type.virtualizationTypes.join("/")}).`);
    }
    // uefi-preferred funciona nos dois; sem bootMode a instância usa o padrão do tipo
    if (image.bootMode === "uefi" && type.supportedBootModes.length && !type.supportedBootModes.includes("uefi")) {
      err("BOOT_MODE_MISMATCH", `A AMI só inicializa em UEFI e o tipo ${type.type} só suporta ${type.supportedBootModes.join("/")}.`);
    }
    if (image.bootMode === "legacy-bios" && type.supportedBootModes.length && !type.supportedBootModes.includes("legacy-bios")) {
      err("BOOT_MODE_MISMATCH", `A AMI só inicializa em BIOS legado e o tipo ${type.type} só suporta ${type.supportedBootModes.join("/")}.`);
    }
    if (type.enaSupport === "required" && image.enaSupport === false) {
      err("ENA_REQUIRED", `O tipo ${type.type} exige rede ENA e a AMI não tem suporte a ENA habilitado.`);
    }
  }

  if (opts.rootDiskGb !== undefined && image.rootVolumeSizeGb !== undefined && opts.rootDiskGb < image.rootVolumeSizeGb) {
    err("ROOT_DISK_TOO_SMALL", `O disco raiz (${opts.rootDiskGb} GiB) é menor que o snapshot da AMI (${image.rootVolumeSizeGb} GiB). Aumente o disco raiz.`);
  }

  issues.push(...deploymentIssues(image));
  return issues;
}

export interface ImageValidationResult {
  ok: boolean;
  region: string;
  accountId?: string;
  image: AmiSummary | null;
  instanceType: InstanceTypeInfo | null;
  issues: CompatibilityIssue[];
}

export const hasBlockingIssue = (issues: CompatibilityIssue[]) => issues.some((i) => i.severity === "error");
