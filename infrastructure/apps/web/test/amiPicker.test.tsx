/** Seletor de AMIs com a API simulada: só sistemas disponíveis, erro acionável, compatibilidade e escolha. */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AmiSummary, InstanceTypeInfo } from "@infra/shared";
import { AmiPicker } from "../src/components/AmiPicker";

afterEach(() => vi.unstubAllGlobals());

const ami = (o: Partial<AmiSummary>): AmiSummary => ({
  imageId: "ami-0aaaaaaaaaaaaaaaa",
  name: "ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-20261120",
  osFamily: "ubuntu",
  osVersion: "24.04",
  osLabel: "Ubuntu 24.04 LTS (noble)",
  architecture: "x86_64",
  state: "available",
  ownerId: "099720109477",
  ownerName: "Canonical",
  source: "official",
  creationDate: "2026-11-20T00:00:00Z",
  rootDeviceType: "ebs",
  rootVolumeSizeGb: 8,
  virtualizationType: "hvm",
  platform: "linux",
  latest: true,
  ...o,
});
const t3: InstanceTypeInfo = { type: "t3.medium", vcpus: 2, memoryGiB: 4, architectures: ["x86_64"], burstable: true, supportedBootModes: ["legacy-bios", "uefi"], virtualizationTypes: ["hvm"], rootDeviceTypes: ["ebs"], enaSupport: "required", currentGeneration: true };

function stubApi(handler: (url: string, init?: RequestInit) => { status?: number; body: unknown } | undefined) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/session") return new Response(JSON.stringify({ csrfToken: "t" }), { status: 200 });
    const r = handler(url, init) ?? { body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const props = { connected: true, region: "us-east-2", architecture: "x86_64" as const, instanceType: "t3.medium", rootDiskGb: 20, instanceTypes: [t3] };

describe("seletor de AMIs", () => {
  it("lista só os sistemas encontrados e mostra os detalhes da AMI", async () => {
    stubApi((url) => {
      if (url.startsWith("/api/aws/operating-systems")) {
        return { body: { operatingSystems: [
          { os: "ubuntu", label: "Ubuntu", count: 2, versions: ["26.04", "24.04"] },
          { os: "debian", label: "Debian", count: 0, versions: [] },
          { os: "custom", label: "AMIs próprias / compartilhadas", count: 1, versions: [] },
        ] } };
      }
      if (url.startsWith("/api/aws/images?")) return { body: { region: "us-east-2", os: "ubuntu", images: [ami({}), ami({ imageId: "ami-0bbbbbbbbbbbbbbbb", architecture: "arm64", osVersion: "26.04", osLabel: "Ubuntu 26.04 LTS" })], cachedAt: new Date().toISOString() } };
      return undefined;
    });
    const onSelect = vi.fn();
    render(<AmiPicker {...props} onSelect={onSelect} />);
    await waitFor(() => expect(screen.getByRole("option", { name: /Ubuntu \(26\.04, 24\.04\)/ })).toBeInTheDocument());
    expect(screen.queryByRole("option", { name: /Debian/ })).toBeNull();
    expect(screen.getByRole("option", { name: /AMIs próprias/ })).toBeInTheDocument();
    expect(screen.getByText("ami-0aaaaaaaaaaaaaaaa")).toBeInTheDocument();
    expect(screen.getAllByText("Oficial").length).toBeGreaterThan(0);
    // ARM64 com t3.medium: marcada como incompatível, com o motivo
    expect(screen.getByText(/Incompatível: A AMI usa arquitetura ARM64/)).toBeInTheDocument();
    // Sem AMI escolhida: escolhe sozinho a mais nova da versão anterior
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("radio", { name: "Escolher ami-0bbbbbbbbbbbbbbbb" }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ imageId: "ami-0bbbbbbbbbbbbbbbb" }));
  });

  it("região bloqueada: mostra a mensagem da API em vez de uma lista com um item só", async () => {
    const scp = "A política da organização da AWS (SCP) bloqueia ec2:DescribeImages na região us-east-1.";
    stubApi(() => ({ status: 403, body: { error: scp } }));
    render(<AmiPicker {...props} region="us-east-1" onSelect={() => undefined} />);
    await waitFor(() => expect(screen.getAllByText(/SCP\) bloqueia/).length).toBeGreaterThan(0));
  });

  it("AMI escolhida é conferida na AWS e o erro de compatibilidade aparece", async () => {
    const fetchMock = stubApi((url) => {
      if (url === "/api/aws/images/validate") {
        return { body: { ok: false, region: "us-east-2", image: ami({}), instanceType: t3, issues: [{ code: "ROOT_DISK_TOO_SMALL", severity: "error", message: "O disco raiz (8 GiB) é menor que o snapshot da AMI (30 GiB)." }] } };
      }
      if (url.startsWith("/api/aws/operating-systems")) return { body: { operatingSystems: [] } };
      if (url.startsWith("/api/aws/images?")) return { body: { region: "us-east-2", os: "ubuntu", images: [], cachedAt: new Date().toISOString() } };
      return undefined;
    });
    render(<AmiPicker {...props} rootDiskGb={8} amiId="ami-0aaaaaaaaaaaaaaaa" onSelect={() => undefined} />);
    await waitFor(() => expect(screen.getByText(/menor que o snapshot/)).toBeInTheDocument());
    const call = fetchMock.mock.calls.find(([u]) => u === "/api/aws/images/validate")!;
    expect(JSON.parse(call[1]!.body as string)).toEqual({ region: "us-east-2", amiId: "ami-0aaaaaaaaaaaaaaaa", instanceType: "t3.medium", rootDiskGb: 8 });
  });
});
