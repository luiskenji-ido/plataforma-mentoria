/**
 * Escolha do sistema operacional e da AMI com dados vindos da AWS (região e arquitetura da configuração):
 * sistemas com imagens de fato disponíveis, lista de AMIs com os detalhes, busca por ID/nome, atualização
 * explícita do cache e conferência da compatibilidade com o tipo de instância.
 */
import { RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  checkCompatibility,
  IMAGE_SOURCE_LABELS,
  OS_FAMILY_LABELS,
  type AmiSummary,
  type ImageValidationResult,
  type InstanceTypeInfo,
  type OsFamily,
} from "@infra/shared";
import { useAsync } from "../hooks/useAsync";
import { get, post } from "../services/api";
import type { ImageListResponse, OsSummary } from "../services/types";
import { Alert, Badge, Button, Field, Input, Select, Switch } from "./ui";

export interface AmiPickerProps {
  connected: boolean;
  region: string;
  architecture: "x86_64" | "arm64";
  instanceType: string;
  rootDiskGb: number;
  amiId?: string;
  /** Família/versão escolhidas antes (para reabrir no mesmo sistema). */
  osFamily?: OsFamily;
  osVersion?: string;
  instanceTypes?: InstanceTypeInfo[];
  onSelect: (image: AmiSummary) => void;
}

const SOURCE_TONE = { official: "green", owned: "blue", shared: "amber", public: "red" } as const;
const AMI_ID = /^ami-[0-9a-f]{8,17}$/;
const MAX_ROWS = 60;

function date(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString() : "—";
}

export function AmiPicker(props: AmiPickerProps) {
  const { connected, region, architecture, instanceType, rootDiskGb, amiId, onSelect } = props;
  const [os, setOs] = useState<OsFamily>(props.osFamily ?? "ubuntu");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [lookup, setLookup] = useState<{ image?: AmiSummary; error?: string; loading?: boolean }>({});
  // Só a consulta disparada pelo botão "Atualizar" ignora o cache da API
  const forced = useRef({ systems: 0, images: 0 });
  const refreshParam = (key: "systems" | "images") => {
    const force = refreshKey > forced.current[key];
    forced.current[key] = refreshKey;
    return force ? "&refresh=1" : "";
  };

  const systems = useAsync(
    () => get<{ operatingSystems: OsSummary[] }>(`/api/aws/operating-systems?region=${region}&architecture=${architecture}${refreshParam("systems")}`),
    [region, architecture, connected, refreshKey],
    connected,
  );
  const images = useAsync(
    () => get<ImageListResponse>(`/api/aws/images?region=${region}&os=${os}&architecture=${architecture}${all ? "&all=1" : ""}${refreshParam("images")}`),
    [region, os, architecture, all, connected, refreshKey],
    connected,
  );
  const validation = useAsync(
    () => post<ImageValidationResult>("/api/aws/images/validate", { region, amiId, instanceType, rootDiskGb }),
    [region, amiId, instanceType, rootDiskGb, connected],
    connected && Boolean(amiId) && rootDiskGb > 0,
  );

  const available = systems.data?.operatingSystems.filter((s) => s.count > 0) ?? [];
  const failed = systems.data?.operatingSystems.filter((s) => s.error) ?? [];
  const typeInfo = props.instanceTypes?.find((t) => t.type === instanceType);

  // Sem AMI escolhida (ex.: trocou a região ou a arquitetura): escolhe a build mais nova da mesma versão
  useEffect(() => {
    if (amiId || !images.data || images.data.os !== os) return;
    const same = images.data.images.find((i) => i.latest && (!props.osVersion || i.osVersion === props.osVersion));
    if (same) onSelect(same);
  }, [images.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = images.data?.images ?? [];
    const filtered = s ? list.filter((i) => i.imageId === s || i.name.toLowerCase().includes(s) || i.osLabel.toLowerCase().includes(s)) : list;
    return filtered.slice(0, MAX_ROWS);
  }, [images.data, search]);

  async function lookupId() {
    const id = search.trim().toLowerCase();
    setLookup({ loading: true });
    try {
      const r = await get<{ image: AmiSummary }>(`/api/aws/images/${id}?region=${region}`);
      setLookup({ image: r.image });
    } catch (e) {
      setLookup({ error: (e as Error).message });
    }
  }

  if (!connected) {
    return <Alert tone="warning">Conecte-se à AWS para listar os sistemas e as AMIs disponíveis na região.</Alert>;
  }

  const lookupRow = lookup.image && !rows.some((r) => r.imageId === lookup.image!.imageId) ? [lookup.image] : [];
  const selected = [...(images.data?.images ?? []), ...lookupRow].find((i) => i.imageId === amiId);

  return (
    <div className="space-y-4">
      {systems.error && <Alert tone="error" title="Não foi possível consultar as imagens">{systems.error}</Alert>}
      {failed.length > 0 && !systems.error && (
        <Alert tone="warning">
          Algumas origens não puderam ser consultadas: {failed.map((f) => `${f.label} (${f.error})`).join("; ")}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Sistema operacional" htmlFor="os" help={systems.loading ? "Consultando a AWS…" : `Só o que existe em ${region} para ${architecture}.`}>
          <Select
            id="os"
            value={os}
            onChange={(e) => {
              setOs(e.target.value as OsFamily);
              setSearch("");
              setLookup({});
            }}
          >
            {!available.some((s) => s.os === os) && <option value={os}>{OS_FAMILY_LABELS[os]}{systems.data ? " (nenhuma imagem)" : ""}</option>}
            {available.map((s) => (
              <option key={s.os} value={s.os}>
                {s.label} ({s.versions.length ? s.versions.slice(0, 4).join(", ") : `${s.count} imagens`})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Buscar por ID ou nome" htmlFor="ami-busca" help="Ex.: ami-0abc… ou noble. Um ID fora da lista é procurado direto na AWS.">
          <div className="flex gap-2">
            <Input id="ami-busca" value={search} maxLength={128} onChange={(e) => setSearch(e.target.value)} placeholder="ami-… ou nome" />
            {AMI_ID.test(search.trim().toLowerCase()) && !rows.some((r) => r.imageId === search.trim().toLowerCase()) && (
              <Button variant="secondary" onClick={() => void lookupId()} loading={lookup.loading} icon={<Search className="h-4 w-4" />}>
                Procurar
              </Button>
            )}
          </div>
        </Field>
        <div className="flex items-end pb-1">
          <Button
            variant="secondary"
            onClick={() => setRefreshKey((k) => k + 1)}
            loading={images.loading || systems.loading}
            icon={<RefreshCw className="h-4 w-4" />}
            aria-label="Buscar as AMIs de novo na AWS"
          >
            Atualizar
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {images.data ? `${images.data.images.length} AMI(s) · consultado na AWS às ${new Date(images.data.cachedAt).toLocaleTimeString()} (cache de 10 min)` : images.loading ? "Consultando a AWS…" : ""}
        </span>
        {os !== "custom" && <Switch checked={all} onChange={setAll} label="Todas as builds" description="Por padrão, as 3 mais novas de cada versão." />}
      </div>

      {images.error && <Alert tone="error">{images.error}</Alert>}
      {lookup.error && <Alert tone="error">{lookup.error}</Alert>}
      {images.data && rows.length === 0 && lookupRow.length === 0 && (
        <Alert tone="info">
          {os === "custom" ? "Nenhuma AMI própria ou compartilhada com esta conta nesta região e arquitetura." : "Nenhuma AMI encontrada com esses filtros."}
        </Alert>
      )}

      {(rows.length > 0 || lookupRow.length > 0) && (
        <div className="max-h-[28rem] overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <caption className="sr-only">AMIs disponíveis em {region}</caption>
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500 dark:bg-slate-900">
              <tr>
                <th className="px-2 py-2 font-medium"><span className="sr-only">Escolher</span></th>
                <th className="px-2 py-2 font-medium">AMI</th>
                <th className="px-2 py-2 font-medium">Sistema / versão</th>
                <th className="px-2 py-2 font-medium">Arquitetura</th>
                <th className="px-2 py-2 font-medium">Dona</th>
                <th className="px-2 py-2 font-medium">Criação</th>
                <th className="px-2 py-2 font-medium">Disco raiz</th>
                <th className="px-2 py-2 font-medium">Virtualização</th>
                <th className="px-2 py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {[...lookupRow, ...rows].map((img) => {
                const errors = checkCompatibility(img, typeInfo, { rootDiskGb }).filter((i) => i.severity === "error");
                const checked = img.imageId === amiId;
                return (
                  <tr key={img.imageId} className={`border-t border-slate-100 align-top dark:border-slate-800 ${checked ? "bg-sky-50 dark:bg-sky-950/40" : ""}`}>
                    <td className="px-2 py-2">
                      <input
                        type="radio"
                        name="ami"
                        aria-label={`Escolher ${img.imageId}`}
                        checked={checked}
                        onChange={() => onSelect(img)}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <code className="text-xs">{img.imageId}</code>
                      <span className="block max-w-[18rem] truncate text-xs text-slate-500" title={img.name}>{img.name}</span>
                    </td>
                    <td className="px-2 py-2">
                      {img.osLabel}
                      {img.latest && <span className="ml-1"><Badge tone="green">mais nova</Badge></span>}
                      {errors.length > 0 && (
                        <span className="mt-1 block text-xs text-red-700 dark:text-red-400" title={errors.map((e) => e.message).join(" ")}>
                          Incompatível: {errors[0]!.message}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2">{img.architecture}</td>
                    <td className="px-2 py-2">
                      <Badge tone={SOURCE_TONE[img.source]}>{IMAGE_SOURCE_LABELS[img.source]}</Badge>
                      <span className="block text-xs text-slate-500">{img.ownerName} · {img.ownerId}</span>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{date(img.creationDate)}</td>
                    <td className="px-2 py-2">{img.rootDeviceType}{img.rootVolumeSizeGb ? ` · ${img.rootVolumeSizeGb} GiB` : ""}</td>
                    <td className="px-2 py-2">{img.virtualizationType}{img.bootMode ? ` · ${img.bootMode}` : ""}</td>
                    <td className="px-2 py-2">{img.state}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ValidationView amiId={amiId} selected={selected} instanceType={instanceType} region={region} loading={validation.loading} error={validation.error} result={validation.data} />
    </div>
  );
}

function ValidationView({ amiId, selected, instanceType, region, loading, error, result }: {
  amiId?: string;
  selected?: AmiSummary;
  instanceType: string;
  region: string;
  loading: boolean;
  error?: string;
  result?: ImageValidationResult;
}) {
  if (!amiId) return <Alert tone="info">Escolha uma AMI na lista.</Alert>;
  if (loading) return <p className="text-sm text-slate-500">Conferindo {amiId} na AWS…</p>;
  if (error) return <Alert tone="error" title="Não foi possível conferir a AMI">{error}</Alert>;
  if (!result) return null;
  const errors = result.issues.filter((i) => i.severity === "error");
  const warnings = result.issues.filter((i) => i.severity === "warning");
  const label = result.image?.osLabel ?? selected?.osLabel ?? amiId;
  return (
    <div className="space-y-2">
      {errors.length > 0 ? (
        <Alert tone="error" title={`${amiId} não pode ser provisionada com ${instanceType}`}>
          <ul className="list-disc pl-4">{errors.map((e) => <li key={e.code + e.message}>{e.message}</li>)}</ul>
        </Alert>
      ) : (
        <Alert tone="success" title="AMI conferida na AWS">
          {label} ({amiId}) está disponível em {region} e é compatível com {instanceType}.
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert tone="warning">
          <ul className="list-disc pl-4">{warnings.map((w) => <li key={w.code}>{w.message}</li>)}</ul>
        </Alert>
      )}
    </div>
  );
}
