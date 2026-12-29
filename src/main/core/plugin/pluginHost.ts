import * as path from "node:path";
import type { BrowserWindow } from "electron";
import type { Knex } from "knex";
import { PluginCatalog } from "./catalog/pluginCatalog";
import { PluginCommandRegistry } from "./runtime/commandRegistry";
import { PluginRuntime } from "./runtime/pluginRuntime";
import { PluginRpcServer } from "./sdk/rpcServer";
import { PluginHostApi } from "./sdk/hostApi";
import {
  PLUGIN_SURFACE_SCHEME,
  PluginSurface,
  type SurfaceRect,
} from "./surface/pluginSurface";
import {
  parsePluginPreview,
  previewPortUrl,
} from "../../../shared/plugin/manifest/pluginPreview";
import type {
  MarketImportPayload,
  PluginCapacityInfo,
  PluginCommandEntry,
  PluginGrantRecord,
  PluginImportResult,
  PluginLogLine,
  PluginManifestDraft,
  PluginRecord,
  PluginRuntimeState,
  PluginStartResult,
  PluginSurfaceOpenResult,
  StartConfirmation,
} from "../../../shared/plugin/manifest/pluginTypes";

export interface PluginHostSink {
  onPluginsChanged(plugins: PluginRecord[]): void;
  onStateChanged(state: PluginRuntimeState): void;
  onLog(line: PluginLogLine): void;
  onNotify(pluginId: string, level: string, message: string): void;
}

function encodeRelativePath(relative: string): string {
  return relative
    .split("/")
    .filter((s) => s.length > 0)
    .map((s) => encodeURIComponent(s))
    .join("/");
}

export class PluginHost {
  readonly catalog: PluginCatalog;
  readonly commands = new PluginCommandRegistry();
  readonly runtime: PluginRuntime;
  readonly surface = new PluginSurface();
  private readonly rpcServer: PluginRpcServer;
  private readonly hostApi: PluginHostApi;
  private sink: PluginHostSink | null = null;

  constructor(
    readonly DB: Knex,
    hostVersion: string
  ) {
    this.catalog = new PluginCatalog(DB, hostVersion);
    this.hostApi = new PluginHostApi({
      DB,
      catalog: this.catalog,
      commands: this.commands,
      bridge: {
        notify: (pluginId, level, message) =>
          this.runtime.notifyPlugin(pluginId, level, message),
        log: (pluginId, level, message) =>
          this.runtime.logFromPlugin(pluginId, level, message),
        touch: (pluginId) => this.runtime.touch(pluginId),
        executeCommand: (command) => this.runtime.executeCommand(command),
      },
    });
    this.rpcServer = new PluginRpcServer(this.hostApi);
    this.runtime = new PluginRuntime({
      DB,
      catalog: this.catalog,
      commands: this.commands,
      rpc: this.rpcServer,
    });

    this.catalog.setSink({
      onPluginsChanged: (plugins) => {
        this.commands.replaceStatic(plugins);
        this.sink?.onPluginsChanged(plugins);
      },
    });
    this.runtime.setSink({
      onStateChanged: (state) => {
        this.sink?.onStateChanged(state);
        if (state.state === "ready") void this.loadSurfaceOf(state.pluginId);
      },
      onLog: (line) => this.sink?.onLog(line),
      onNotify: (pluginId, level, message) =>
        this.sink?.onNotify(pluginId, level, message),
    });
  }

  setSink(sink: PluginHostSink | null): void {
    this.sink = sink;
  }

  getHostVersion(): string {
    return this.catalog.getHostVersion();
  }

  async listPlugins(): Promise<PluginRecord[]> {
    const plugins = await this.catalog.list();
    this.commands.replaceStatic(plugins);
    return plugins;
  }

  getPlugin(id: string): Promise<PluginRecord | null> {
    return this.catalog.get(id);
  }

  importPlugin(
    dirPath: string,
    origin?: "local" | "market"
  ): Promise<PluginImportResult> {
    return this.catalog.import(dirPath, origin);
  }

  async removePlugin(id: string): Promise<{ ok: boolean; error?: string }> {
    await this.runtime.stop(id);
    return await this.catalog.remove(id);
  }

  async setEnabled(
    id: string,
    enabled: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    if (!enabled) await this.runtime.stop(id);
    return await this.catalog.setEnabled(id, enabled);
  }

  refreshPlugins(): Promise<PluginRecord[]> {
    return this.catalog.refresh();
  }

  writeManifest(
    pluginPath: string,
    payload: PluginManifestDraft
  ): Promise<{ ok: boolean; error?: string }> {
    return this.catalog.writeManifest(pluginPath, payload);
  }

  importFromMarket(
    dirPath: string,
    payload: MarketImportPayload
  ): Promise<PluginImportResult> {
    return this.catalog.importFromMarket(dirPath, payload);
  }

  async upgradeFromMarket(
    pluginId: string,
    payload: MarketImportPayload
  ): Promise<PluginImportResult> {
    await this.runtime.stop(pluginId);
    return await this.catalog.upgradeFromMarket(pluginId, payload);
  }

  listGrants(pluginId: string): Promise<PluginGrantRecord[]> {
    return this.catalog.listGrants(pluginId);
  }

  setGrant(
    pluginId: string,
    capability: string,
    granted: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    return this.catalog.setGrant(pluginId, capability, granted);
  }

  startPlugin(
    pluginId: string,
    confirmedManifestHash?: string
  ): Promise<PluginStartResult> {
    return this.runtime.start(pluginId, confirmedManifestHash);
  }

  stopPlugin(pluginId: string): Promise<{ ok: boolean; error?: string }> {
    return this.runtime.stop(pluginId);
  }

  ensureReady(
    pluginId: string,
    confirmedManifestHash?: string
  ): Promise<PluginStartResult> {
    return this.runtime.ensureReady(pluginId, confirmedManifestHash);
  }

  checkStartConfirmation(pluginId: string): Promise<StartConfirmation | null> {
    return this.runtime.checkStartConfirmation(pluginId);
  }

  confirmStart(pluginId: string, manifestHash: string): Promise<boolean> {
    return this.runtime.confirmStart(pluginId, manifestHash);
  }

  runtimeStates(): PluginRuntimeState[] {
    return this.runtime.states();
  }

  runtimeState(pluginId: string): PluginRuntimeState | null {
    return this.runtime.stateOf(pluginId);
  }

  capacityInfo(): PluginCapacityInfo {
    return this.runtime.capacityInfo();
  }

  getLogs(pluginId: string): PluginLogLine[] {
    return this.runtime.getLogs(pluginId);
  }

  clearLogs(pluginId: string): void {
    this.runtime.clearLogs(pluginId);
  }

  listCommands(): PluginCommandEntry[] {
    return this.runtime.listCommands();
  }

  executeCommand(command: string): Promise<unknown> {
    return this.runtime.executeCommand(command);
  }

  attachSurface(win: BrowserWindow): void {
    this.surface.attach(win);
    this.surface.initProtocol(async (localId) => {
      const known = this.catalog.dirOfLocalId(localId);
      if (known) return known;
      const plugin = await this.catalog.getByLocalId(localId);
      return plugin?.path ?? null;
    });
  }

  async openSurface(
    localId: number,
    confirmedManifestHash?: string
  ): Promise<PluginSurfaceOpenResult> {
    const plugin = await this.catalog.getByLocalId(localId);
    if (!plugin) return { ok: false, error: "插件不存在" };

    this.surface.setCurrent(localId);
    this.runtime.setProtected(plugin.id);
    this.runtime.touch(plugin.id);

    if (!parsePluginPreview(plugin.runtime?.preview)) {
      return { ok: false, error: "这个插件没有配置预览页面" };
    }

    if (plugin.command) {
      const state = this.runtime.stateOf(plugin.id);
      if (state?.state === "starting") return { ok: true, pending: true };
      if (state?.state !== "ready") {
        const started = await this.runtime.start(plugin.id, confirmedManifestHash);
        if (!started.ok) {
          return {
            ok: false,
            error: started.error,
            needsConfirmation: started.needsConfirmation,
          };
        }
        return { ok: true, pending: true };
      }
    }

    return await this.loadSurface(localId);
  }

  closeSurface(): void {
    this.surface.setCurrent(null);
    this.runtime.setProtected(null);
  }

  async reloadSurface(): Promise<PluginSurfaceOpenResult> {
    const localId = this.surface.current();
    if (localId === null) return { ok: false, error: "没有打开的页面" };
    const plugin = await this.catalog.getByLocalId(localId);
    if (plugin) this.runtime.touch(plugin.id);
    return await this.loadSurface(localId);
  }

  setSurfaceBounds(rect: SurfaceRect): void {
    this.surface.setBounds(rect);
  }

  setSurfaceVisible(visible: boolean): void {
    this.surface.setVisible(visible);
  }

  disposeAllSync(): void {
    this.runtime.disposeAllSync();
    this.surface.dispose();
  }

  async dispose(): Promise<void> {
    await this.runtime.dispose();
    this.surface.dispose();
  }

  private async loadSurfaceOf(pluginId: string): Promise<void> {
    const plugin = await this.catalog.get(pluginId);
    if (!plugin || this.surface.current() !== plugin.localId) return;
    await this.loadSurface(plugin.localId);
  }

  private async loadSurface(localId: number): Promise<PluginSurfaceOpenResult> {
    const plugin = await this.catalog.getByLocalId(localId);
    if (!plugin) return { ok: false, error: "插件不存在" };

    const spec = parsePluginPreview(plugin.runtime?.preview);
    if (!spec) return { ok: false, error: "这个插件没有配置预览页面" };

    let url: string;
    let display: string;
    if (spec.type === "port") {
      url = previewPortUrl(spec.port);
      display = url;
    } else if (spec.type === "host-port") {
      const port = this.runtime.stateOf(plugin.id)?.port ?? plugin.assignedPort;
      if (!port) {
        return { ok: false, error: "宿主还没有给这个插件分配端口，先启动它" };
      }
      url = previewPortUrl(port);
      display = url;
    } else if (spec.type === "url") {
      url = spec.url;
      display = spec.url;
    } else {
      url = `${PLUGIN_SURFACE_SCHEME}://p${localId}/${encodeRelativePath(spec.path)}`;
      display = path.join(plugin.path, spec.path.replace(/\//g, path.sep));
    }

    if (this.surface.current() !== localId) {
      return { ok: false, error: "页面已经切换" };
    }
    const ok = this.surface.load(localId, url, display);
    if (!ok) return { ok: false, error: "页面视图不可用" };
    return { ok: true, url, display };
  }
}
