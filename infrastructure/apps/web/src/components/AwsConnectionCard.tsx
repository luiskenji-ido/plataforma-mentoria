/** Conta conectada, situação da conexão e teste das permissões de leitura que o painel usa na região. */
import { CheckCircle2, PlugZap, XCircle } from "lucide-react";
import { useState } from "react";
import type { AwsConnectionStatus } from "@infra/shared";
import { post } from "../services/api";
import type { ConnectionTestResponse } from "../services/types";
import { Alert, Badge, Button, Card, KeyValue } from "./ui";

export function AwsConnectionCard({ aws, region, onGoCredentials }: { aws?: AwsConnectionStatus; region: string; onGoCredentials?: () => void }) {
  const [test, setTest] = useState<{ loading?: boolean; result?: ConnectionTestResponse; error?: string }>({});
  const connected = Boolean(aws?.connected);

  async function run() {
    setTest({ loading: true });
    try {
      setTest({ result: await post<ConnectionTestResponse>("/api/aws/connection/test", { region }) });
    } catch (e) {
      setTest({ error: (e as Error).message });
    }
  }

  return (
    <Card
      title="Conexão com a AWS"
      description="As chamadas à AWS saem só da API local; chaves e tokens nunca chegam ao navegador."
      actions={<Badge tone={connected ? "green" : "red"}>{connected ? "Conectado" : "Desconectado"}</Badge>}
    >
      {connected ? (
        <KeyValue
          items={[
            ["Conta", <code key="a">{aws?.accountId ?? "—"}</code>],
            ["Identidade", <span key="i" className="break-all text-xs">{aws?.arn ?? "—"}</span>],
            ["Acesso", aws?.mode === "temporary" ? "Credenciais temporárias" : `Perfil ${aws?.profile ?? "—"}${aws?.mode === "sso" ? " (SSO)" : ""}`],
            ["Região da EC2", region],
          ]}
        />
      ) : (
        <div className="space-y-2">
          <Alert tone="warning">{aws?.error ?? "Conecte-se à AWS para descobrir regiões, tipos de instância e AMIs."}</Alert>
          {onGoCredentials && <Button variant="secondary" onClick={onGoCredentials}>Ir para Credenciais AWS</Button>}
        </div>
      )}
      {connected && (
        <div className="mt-3 space-y-2">
          <Button variant="secondary" onClick={() => void run()} loading={test.loading} icon={<PlugZap className="h-4 w-4" />}>
            Testar conexão em {region}
          </Button>
          {test.error && <Alert tone="error">{test.error}</Alert>}
          {test.result && (
            <ul className="space-y-1 text-sm" aria-label="Resultado do teste de conexão">
              {test.result.checks.map((c) => (
                <li key={c.action} className="flex gap-2">
                  {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />}
                  <span>
                    <code className="text-xs">{c.action}</code>
                    {!c.ok && <span className="block text-xs text-red-700 dark:text-red-400">{c.message}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
