import { previewToDraftText } from "@shared/plugin/manifest/pluginPreview";
import type { PluginRecord } from "@shared/plugin/manifest/pluginTypes";
import type { PluginManifestForm } from "./PluginManifestDialog";

export function baseName(dirPath: string): string {
  const parts = dirPath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || dirPath;
}

export function defaultPluginId(dirPath: string): string {
  const base = baseName(dirPath).replace(/[^\p{L}\p{N}._-]/gu, "-");
  const trimmed = base.replace(/^[-.]+/, "") || "plugin";
  return `local.${trimmed}`;
}

export function readManifestForm(plugin: PluginRecord): Partial<PluginManifestForm> {
  const runtime = plugin.runtime;
  const capabilities = plugin.capabilities;
  const preview = runtime?.preview;

  return {
    id: plugin.id || defaultPluginId(plugin.path),
    name: plugin.name || baseName(plugin.path),
    version: plugin.version || "0.0.1",
    publisher: plugin.publisher || "local",
    description: plugin.description ?? "",
    command: runtime?.command ?? "",
    args: (runtime?.args ?? []).join("\n"),
    cwd: runtime?.cwd ?? "",
    env: Object.entries(runtime?.env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
    previewType: preview ? preview.type : "none",
    previewValue: preview ? previewToDraftText(preview) : "",
    spawn: capabilities?.process?.spawn === true,
    notes: capabilities?.qnote?.notes ?? "none",
    todos: capabilities?.qnote?.todos ?? "none",
    clipboard: capabilities?.qnote?.clipboard === "read" ? "read" : "none",
    ai: capabilities?.qnote?.ai === "read" ? "read" : "none",
  };
}
