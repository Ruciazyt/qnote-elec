import type {
  MarketImportPayload,
  PluginCapabilities,
  PluginContributes,
  PluginManifest,
  PluginManifestDraft,
  PluginRuntimeConfig,
} from "../../../../shared/plugin/manifest/pluginTypes";

function defaultEngines(hostVersion: string): string {
  return `^${hostVersion.split(".").slice(0, 2).join(".")}.0`;
}

export function mergeManifest(
  existing: PluginManifest | null,
  payload: PluginManifestDraft,
  hostVersion: string
): PluginManifest | null {
  const name = payload.name?.trim() || existing?.name;
  const id = payload.id?.trim() || existing?.id;
  const version = payload.version?.trim() || existing?.version || "0.0.1";
  const publisher = payload.publisher?.trim() || existing?.publisher || "local";
  const enginesQnote =
    payload.engines?.qnote?.trim() ||
    existing?.engines.qnote ||
    defaultEngines(hostVersion);

  if (!name || !id) return null;

  const runtime: PluginRuntimeConfig = payload.runtime ?? existing?.runtime ?? {};
  const capabilities: PluginCapabilities | undefined =
    payload.capabilities ?? existing?.capabilities;
  const contributes: PluginContributes | undefined =
    payload.contributes ?? existing?.contributes;

  const manifest: PluginManifest = {
    id,
    name,
    version,
    publisher,
    engines: { qnote: enginesQnote },
    runtime,
  };

  const description = payload.description?.trim() ?? existing?.description;
  if (description) manifest.description = description;
  const license = payload.license?.trim() ?? existing?.license;
  if (license) manifest.license = license;
  const icon = payload.icon?.trim() ?? existing?.icon;
  if (icon) manifest.icon = icon;

  const activationEvents = payload.activationEvents ?? existing?.activationEvents;
  if (activationEvents?.length) manifest.activationEvents = activationEvents;
  if (capabilities) manifest.capabilities = capabilities;
  if (contributes) manifest.contributes = contributes;
  const dependencies =
    payload.extensionDependencies ?? existing?.extensionDependencies;
  if (dependencies?.length) manifest.extensionDependencies = dependencies;

  return manifest;
}

export function buildMarketManifest(
  payload: MarketImportPayload,
  hostVersion: string
): { ok: boolean; manifest?: PluginManifest; error?: string } {
  const name = payload.name?.trim();
  const id = payload.id?.trim();
  if (!name || !id) {
    return { ok: false, error: "发布记录里的清单缺少 id 或 name" };
  }

  const manifest: PluginManifest = {
    id,
    name,
    version: payload.version?.trim() || "0.0.1",
    publisher: payload.publisher?.trim() || "market",
    engines: {
      qnote: payload.engines?.qnote?.trim() || defaultEngines(hostVersion),
    },
    runtime: {
      command: payload.runtime?.command ?? payload.command,
      args: payload.runtime?.args ?? payload.args,
      cwd: payload.runtime?.cwd ?? payload.cwd,
      env: payload.runtime?.env ?? payload.env,
      preview: payload.runtime?.preview ?? payload.preview,
    },
  };

  const description = payload.description?.trim();
  if (description) manifest.description = description;
  if (payload.capabilities) manifest.capabilities = payload.capabilities;
  if (payload.contributes) manifest.contributes = payload.contributes;
  const dependencies = payload.extensionDependencies
    ?.map((item) => item.trim())
    .filter(Boolean);
  if (dependencies?.length) manifest.extensionDependencies = dependencies;

  return { ok: true, manifest };
}
