const TCODE_PROCESS_PREFIX = "tcode";
const MAX_PROCESS_NAME_SEGMENT_LENGTH = 24;

function sanitizeProcessNameSegment(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!normalized) {
    return null;
  }

  return normalized.slice(0, MAX_PROCESS_NAME_SEGMENT_LENGTH);
}

function joinTCodeProcessName(...segments: Array<string | null | undefined>): string {
  const sanitizedSegments = segments
    .map((segment) => sanitizeProcessNameSegment(segment))
    .filter((segment): segment is string => Boolean(segment));
  return [TCODE_PROCESS_PREFIX, ...sanitizedSegments].join("-");
}

function pickWorkspaceTag(workspacePath: string | null | undefined): string | undefined {
  const trimmedPath = workspacePath?.trim();
  if (!trimmedPath) {
    return undefined;
  }

  const parts = trimmedPath.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? trimmedPath;
}

export function formatTCodeMainProcessName(): string {
  return joinTCodeProcessName("main");
}

export function formatTCodeGpuProcessName(): string {
  return joinTCodeProcessName("gpu");
}

export function formatTCodeHostProcessName(label?: string): string {
  return joinTCodeProcessName("host", label);
}

export function formatTCodeRendererProcessName(windowTitle?: string): string {
  const normalizedTitle = windowTitle?.trim();
  if (!normalizedTitle || normalizedTitle === "TCode") {
    return joinTCodeProcessName("renderer", "main");
  }

  if (normalizedTitle === "Resource Manager") {
    return joinTCodeProcessName("renderer", "resource-manager");
  }

  const remoteWindowPrefix = "TCode - ";
  if (normalizedTitle.startsWith(remoteWindowPrefix)) {
    return joinTCodeProcessName(
      "renderer",
      "remote",
      normalizedTitle.slice(remoteWindowPrefix.length),
    );
  }

  return joinTCodeProcessName("renderer", normalizedTitle);
}

export function formatTCodeAgentProcessName(provider: string, workspacePath?: string): string {
  return joinTCodeProcessName("agent", provider, pickWorkspaceTag(workspacePath));
}

export function formatTCodeUtilityProcessName(name?: string, type = "utility"): string {
  return joinTCodeProcessName(type, name);
}
