import * as path from "node:path";
import { readPluginManifestFromDir } from "../manifest/pluginManifest";
import {
  buildPluginCommandLine,
  satisfiesRange,
} from "../../../../shared/plugin/manifest/pluginManifest";
import { previewToDraftText } from "../../../../shared/plugin/manifest/pluginPreview";
import type {
  PluginCapabilities,
  PluginContributes,
  PluginOrigin,
  PluginRecord,
  PluginRuntimeConfig,
  PluginStatus,
} from "../../../../shared/plugin/manifest/pluginTypes";

export interface PluginDbRecord {
  id: string;
  name: string;
  version: string;
  publisher: string;
  description: string | null;
  status: PluginStatus;
  manifest_text: string | null;
  command: string | null;
  preview: string | null;
  error: string | null;
  runtime_json: string | null;
  capabilities_json: string | null;
  contributes_json: string | null;
}

export function readPluginRecord(dir: string, hostVersion: string): PluginDbRecord {
  const parsed = readPluginManifestFromDir(dir);

  if (!parsed.manifest) {
    return {
      id: "",
      name: path.basename(dir) || dir,
      version: "0.0.0",
      publisher: "",
      description: null,
      status: parsed.missing ? "missing-manifest" : "invalid-manifest",
      manifest_text: parsed.raw ?? null,
      command: null,
      preview: null,
      error: parsed.error ?? "清单不可用",
      runtime_json: null,
      capabilities_json: null,
      contributes_json: null,
    };
  }

  const manifest = parsed.manifest;
  const compatible = satisfiesRange(hostVersion, manifest.engines.qnote);

  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    publisher: manifest.publisher,
    description: manifest.description ?? null,
    status: compatible ? "ready" : "incompatible",
    manifest_text: parsed.raw ?? null,
    command: manifest.runtime.command ? buildPluginCommandLine(manifest.runtime) : null,
    preview: previewToDraftText(manifest.runtime.preview) || null,
    error: compatible
      ? null
      : `这个插件与当前 QNote 版本不兼容：它要求 ${manifest.engines.qnote}，当前版本是 ${hostVersion}`,
    runtime_json: JSON.stringify(manifest.runtime),
    capabilities_json: manifest.capabilities ? JSON.stringify(manifest.capabilities) : null,
    contributes_json: manifest.contributes ? JSON.stringify(manifest.contributes) : null,
  };
}

export function toPluginRecord(row: Record<string, unknown>): PluginRecord {
  return {
    localId: Number(row.local_id),
    id: String(row.id),
    name: String(row.name),
    version: String(row.version),
    publisher: String(row.publisher),
    description: (row.description as string | null) ?? undefined,
    path: String(row.path),
    manifestStatus: row.status as PluginStatus,
    manifestText: (row.manifest_text as string | null) ?? undefined,
    command: (row.command as string | null) ?? undefined,
    preview: (row.preview as string | null) ?? undefined,
    error: (row.error as string | null) ?? undefined,
    origin: (row.origin as PluginOrigin) ?? "local",
    enabled: Number(row.enabled) !== 0,
    confirmedManifestHash: (row.confirmed_manifest_hash as string) || undefined,
    assignedPort: row.assigned_port ? Number(row.assigned_port) : undefined,
    runtime: parseJson<PluginRuntimeConfig>(row.runtime_json),
    capabilities: parseJson<PluginCapabilities>(row.capabilities_json),
    contributes: parseJson<PluginContributes>(row.contributes_json),
  };
}

export function parseJson<T>(text: unknown): T | undefined {
  if (typeof text !== "string" || !text) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}
