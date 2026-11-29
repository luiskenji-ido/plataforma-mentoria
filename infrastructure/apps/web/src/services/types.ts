import type { AmiSummary, AwsConnectionStatus, DeploymentConfig, HealthState, OperationSummary, OsFamily } from "@infra/shared";

export type { InstanceTypeInfo } from "@infra/shared";

export interface StoredConfigResponse {
  config: DeploymentConfig;
  updatedAt: string;
  secretsVersion: number;
  configHash: string;
}

export interface ToolCheck {
  name: string;
  ok: boolean;
  version?: string;
  required: boolean;
  help: string;
}

export interface DoctorResponse {
  tools: ToolCheck[];
  passphraseSet: boolean;
  aws: AwsConnectionStatus;
}

export interface RegionInfo {
  code: string;
  name: string;
  optInStatus?: string;
  accessible?: boolean;
  reason?: string;
}

export interface RegionsResponse {
  source: "static" | "aws";
  regions: RegionInfo[];
}

export interface OsSummary {
  os: OsFamily;
  label: string;
  count: number;
  versions: string[];
  error?: string;
}

export interface ImageListResponse {
  region: string;
  os: OsFamily;
  architecture?: string;
  images: AmiSummary[];
  cachedAt: string;
}

export interface ConnectionTestResponse {
  ok: boolean;
  region: string;
  accountId?: string;
  arn?: string;
  checks: { action: string; ok: boolean; message: string; awsCode?: string; requestId?: string }[];
}

export interface ProjectInfo {
  repoRoot: string;
  dockerfiles: { path: string; exposedPorts: number[]; envPort?: number; hasHealthcheck: boolean; buildArgs: string[]; baseImages: string[]; stages: number; user?: string }[];
  composeFiles: string[];
  envExampleKeys: string[];
  healthEndpoints: string[];
}

export interface InstancesResponse {
  provisioned: boolean;
  stackName: string;
  region?: string;
  instance?: {
    instanceId: string;
    state: string;
    instanceType?: string;
    publicIp?: string;
    privateIp?: string;
    launchTime?: string;
    availabilityZone?: string;
    name?: string;
    systemStatus?: string;
    instanceStatus?: string;
  } | null;
  ubuntu?: string;
  ssmOnline?: boolean;
  docker?: { active: boolean; version?: string; bootstrapDone: boolean };
  image?: string;
  containers?: { name: string; state: string; status: string }[];
  appUrl?: string;
  http?: { ok: boolean; status?: number; error?: string; ms?: number };
  health?: { state: HealthState; reason: string };
  outputs?: Record<string, unknown>;
}

export interface OperationStarted {
  operationId: string;
  summary: OperationSummary;
}
