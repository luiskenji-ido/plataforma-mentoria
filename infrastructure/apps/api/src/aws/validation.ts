/**
 * Conferência da AMI e do tipo de instância direto na AWS, antes da prévia e do provisionamento:
 * a AMI existe e está acessível na região, está disponível, é de origem confiável e combina com o tipo e o disco.
 */
import { checkCompatibility, hasBlockingIssue, type ImageValidationResult } from "@infra/shared";
import type { AwsCatalog } from "./catalog";
import type { AmiDiscovery } from "./images";

export interface ImageValidationInput {
  region: string;
  amiId: string;
  instanceType: string;
  rootDiskGb?: number;
}

export async function validateImageSelection(
  input: ImageValidationInput,
  deps: { images: Pick<AmiDiscovery, "get">; catalog: Pick<AwsCatalog, "instanceType">; accountId?: string },
): Promise<ImageValidationResult> {
  const [image, type] = await Promise.all([deps.images.get(input.region, input.amiId), deps.catalog.instanceType(input.region, input.instanceType)]);
  if (!image) {
    return {
      ok: false,
      region: input.region,
      accountId: deps.accountId,
      image: null,
      instanceType: type ?? null,
      issues: [{
        code: "AMI_NOT_FOUND",
        severity: "error",
        message: `A AMI ${input.amiId} não foi encontrada na região ${input.region} (ou não está acessível para esta conta). Atualize a lista de AMIs e escolha uma imagem disponível.`,
      }],
    };
  }
  const issues = checkCompatibility(image, type, { instanceType: input.instanceType, region: input.region, rootDiskGb: input.rootDiskGb });
  return { ok: !hasBlockingIssue(issues), region: input.region, accountId: deps.accountId, image, instanceType: type ?? null, issues };
}
