/**
 * Traduz erros do AWS SDK em mensagens acionáveis (em vez de "Erro interno.") com o status HTTP certo.
 * Guarda o código e o request ID da AWS para diagnóstico; nunca inclui credenciais nem o texto cru da AWS
 * (que traz ARNs e IDs de conta) na resposta.
 */

export interface AwsErrorContext {
  /** Ação da AWS, ex.: ec2:DescribeImages. */
  action?: string;
  region?: string;
  amiId?: string;
  instanceType?: string;
}

interface SdkErrorLike {
  name?: string;
  Code?: string;
  code?: string;
  message?: string;
  $metadata?: { httpStatusCode?: number; requestId?: string; extendedRequestId?: string };
}

export class AwsApiError extends Error {
  override readonly name = "AwsApiError";
  constructor(
    message: string,
    readonly statusCode: number,
    /** Código da AWS (ex.: UnauthorizedOperation). */
    readonly awsCode: string,
    readonly requestId?: string,
    readonly kind: AwsErrorKind = "aws",
  ) {
    super(message);
  }
}

export type AwsErrorKind =
  | "scp-deny"
  | "access-denied"
  | "credentials"
  | "ami-not-found"
  | "instance-type"
  | "region"
  | "throttled"
  | "timeout"
  | "not-connected"
  | "aws";

/** É um erro vindo do AWS SDK (tem $metadata ou um nome conhecido de erro de credencial/rede)? */
export function isAwsSdkError(error: unknown): error is SdkErrorLike {
  if (!error || typeof error !== "object" || error instanceof AwsApiError) return false;
  const e = error as SdkErrorLike;
  return Boolean(e.$metadata) || ["CredentialsProviderError", "TimeoutError", "TokenProviderError"].includes(e.name ?? "");
}

const ACCESS_DENIED = new Set(["AccessDenied", "AccessDeniedException", "UnauthorizedOperation", "UnauthorizedAccess", "Forbidden"]);
const BAD_CREDENTIALS = new Set([
  "ExpiredToken", "ExpiredTokenException", "RequestExpired", "InvalidClientTokenId", "UnrecognizedClientException", "AuthFailure",
  "SignatureDoesNotMatch", "InvalidSignatureException", "CredentialsProviderError", "TokenProviderError", "InvalidAccessKeyId",
]);
const AMI_NOT_FOUND = new Set(["InvalidAMIID.NotFound", "InvalidAMIID.Malformed", "InvalidAMIID.Unavailable"]);
const THROTTLED = new Set(["Throttling", "ThrottlingException", "RequestLimitExceeded", "TooManyRequestsException", "RequestThrottled"]);
const BAD_REGION = new Set(["OptInRequired", "InvalidRegion", "UnknownEndpoint", "InvalidEndpointException"]);

export function describeAwsError(error: unknown, ctx: AwsErrorContext = {}): AwsApiError {
  if (error instanceof AwsApiError) return error;
  const e = (error ?? {}) as SdkErrorLike & { code?: string };
  const code = e.Code ?? e.name ?? "Unknown";
  const raw = e.message ?? "";
  const requestId = e.$metadata?.requestId;
  const where = ctx.region ? ` na região ${ctx.region}` : "";
  const action = ctx.action ?? "esta consulta";
  const make = (message: string, status: number, kind: AwsErrorKind) => new AwsApiError(message, status, code, requestId, kind);

  if (ACCESS_DENIED.has(code) || /not authorized to perform|AccessDenied/i.test(code)) {
    if (/service control policy/i.test(raw)) {
      return make(
        `A política da organização da AWS (SCP) bloqueia ${action}${where}. Escolha uma região liberada para esta conta ` +
          `(use "Testar conexão" para ver quais) ou peça ao administrador da organização para liberar o acesso.`,
        403,
        "scp-deny",
      );
    }
    if (/permissions boundary/i.test(raw)) {
      return make(`O limite de permissões (permissions boundary) do usuário/papel bloqueia ${action}${where}. Verifique as permissões do IAM.`, 403, "access-denied");
    }
    return make(
      `As credenciais da AWS não têm permissão para ${action}${where}. Verifique as permissões do IAM necessárias (lista no README do painel).`,
      403,
      "access-denied",
    );
  }
  if (BAD_CREDENTIALS.has(code)) {
    return make("As credenciais da AWS expiraram ou são inválidas. Reconecte em Credenciais AWS (no SSO, faça o login de novo).", 401, "credentials");
  }
  if (AMI_NOT_FOUND.has(code)) {
    return make(
      `A AMI ${ctx.amiId ?? "escolhida"} não foi encontrada${where} (ou não está acessível para esta conta). Atualize a lista de AMIs e escolha uma imagem disponível.`,
      404,
      "ami-not-found",
    );
  }
  if (code === "InvalidInstanceType") {
    return make(`O tipo de instância ${ctx.instanceType ?? "escolhido"} não existe${where}.`, 400, "instance-type");
  }
  if (BAD_REGION.has(code) || (e.code === "ENOTFOUND" && /amazonaws\.com/.test(raw))) {
    return make(`A região ${ctx.region ?? "escolhida"} é inválida ou não está habilitada para esta conta.`, 400, "region");
  }
  if (THROTTLED.has(code)) {
    return make("A AWS limitou o número de requisições. Aguarde alguns segundos e tente de novo.", 503, "throttled");
  }
  if (code === "TimeoutError" || e.code === "ETIMEDOUT" || e.code === "ECONNRESET" || e.code === "ECONNREFUSED") {
    return make(`A AWS não respondeu a tempo (${action}${where}). Verifique a conexão com a internet e tente de novo.`, 504, "timeout");
  }
  if (code === "NotConnectedError") {
    return make("Conecte-se à AWS primeiro (menu Credenciais AWS).", 409, "not-connected");
  }
  return make(`A AWS recusou ${action}${where} (código ${code}${requestId ? `, request ID ${requestId}` : ""}).`, 502, "aws");
}

/** Executa uma chamada à AWS traduzindo o erro e registrando código + request ID (sem credenciais). */
export async function withAwsErrors<T>(ctx: AwsErrorContext, fn: () => Promise<T>, log?: (entry: Record<string, unknown>) => void): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const described = describeAwsError(error, ctx);
    log?.({ awsCode: described.awsCode, requestId: described.requestId, action: ctx.action, region: ctx.region, kind: described.kind });
    throw described;
  }
}
