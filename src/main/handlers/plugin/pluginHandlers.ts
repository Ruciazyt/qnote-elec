import { BrowserWindow } from "electron";
import type { Knex } from "knex";
import { appVersion } from "../../core/system/appVersion";
import { log } from "../../core/system/log";
import { PluginHost } from "../../core/plugin/pluginHost";
import { migrateLegacyProjects } from "../../core/plugin/migration/legacyMigration";
import { registerCatalogHandlers } from "./catalog/catalogHandlers";
import { registerRuntimeHandlers } from "./runtime/runtimeHandlers";
import { registerSurfaceHandlers } from "./surface/surfaceHandlers";

let host: PluginHost | null = null;

function broadcast(channel: string, payload?: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    win.webContents.send(channel, payload);
  }
}

export function registerPluginHandlers(DB: Knex): PluginHost {
  const pluginHost = new PluginHost(DB, appVersion());
  host = pluginHost;

  pluginHost.setSink({
    onPluginsChanged(plugins) {
      broadcast("plugin:plugins-changed", plugins);
    },
    onStateChanged(state) {
      broadcast("plugin:runtime-changed", state);
    },
    onLog(line) {
      broadcast("plugin:log", line);
    },
    onNotify(pluginId, level, message) {
      broadcast("plugin:notify", { pluginId, level, message });
    },
  });

  registerCatalogHandlers(pluginHost, DB);
  registerRuntimeHandlers(pluginHost);
  registerSurfaceHandlers(pluginHost);

  void migrateLegacyProjects(DB, pluginHost.getHostVersion())
    .then((result) => {
      if (result.migrated > 0) {
        void pluginHost.refreshPlugins();
      }
    })
    .catch((err) => log.error("[plugin] 旧应用迁移失败:", err));

  log.info("插件管理 IPC 处理器已注册");
  return pluginHost;
}

export function getPluginHost(): PluginHost | null {
  return host;
}

export function teardownPluginHandlers(): void {
  host?.disposeAllSync();
  void host?.dispose();
  host = null;
}
