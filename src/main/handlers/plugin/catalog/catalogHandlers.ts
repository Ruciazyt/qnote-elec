import { dialog, ipcMain, shell } from "electron";
import * as path from "node:path";
import type { Knex } from "knex";
import { log } from "../../../core/system/log";
import { getMainWindow } from "../../../core/window/index";
import { packProjectBundle } from "../../../core/plugin/runtime/bundle";
import type { PluginHost } from "../../../core/plugin/pluginHost";
import type {
  MarketImportPayload,
  PluginImportResult,
  PluginManifestDraft,
} from "../../../../shared/plugin/manifest/pluginTypes";

export function registerCatalogHandlers(host: PluginHost, DB: Knex): void {
  ipcMain.handle("plugin:list", async () => {
    return await host.listPlugins();
  });

  ipcMain.handle("plugin:import", async (_event, dirPath: string) => {
    return await host.importPlugin(String(dirPath ?? ""));
  });

  ipcMain.handle("plugin:remove", async (_event, id: string) => {
    return await host.removePlugin(String(id ?? ""));
  });

  ipcMain.handle("plugin:set-enabled", async (_event, id: string, enabled: boolean) => {
    return await host.setEnabled(String(id ?? ""), !!enabled);
  });

  ipcMain.handle("plugin:refresh", async () => {
    return await host.refreshPlugins();
  });

  ipcMain.handle(
    "plugin:write-manifest",
    async (_event, pluginPath: string, payload: PluginManifestDraft) => {
      return await host.writeManifest(String(pluginPath ?? ""), payload ?? {});
    }
  );

  ipcMain.handle("plugin:open-folder", async (_event, target: string) => {
    try {
      const dir = path.resolve(String(target ?? ""));
      const plugins = await host.listPlugins();
      const known = plugins.some((plugin) => path.resolve(plugin.path) === dir);
      if (!known) {
        log.warn("[plugin] 拒绝打开未登记的目录:", dir);
        return { ok: false, error: "只能打开已登记的插件目录" };
      }
      const failure = await shell.openPath(dir); // NOSONAR
      if (failure) return { ok: false, error: failure };
      return { ok: true };
    } catch (err) {
      log.error("plugin:open-folder error:", err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle("plugin:pick-dir", async () => {
    try {
      const win = getMainWindow();
      if (!win || win.isDestroyed()) {
        log.error("plugin:pick-dir 调用时主窗口不存在");
        return null;
      }
      const res = await dialog.showOpenDialog(win, {
        title: "选择插件文件夹",
        properties: ["openDirectory"],
      });
      return res.filePaths[0] ?? null;
    } catch (err) {
      log.error("plugin:pick-dir error:", err);
      return null;
    }
  });

  ipcMain.handle(
    "plugin:import-from-market",
    async (
      _event,
      dirPath: string,
      payload: MarketImportPayload
    ): Promise<PluginImportResult> => {
      return await host.importFromMarket(String(dirPath ?? ""), payload ?? {});
    }
  );

  ipcMain.handle(
    "plugin:upgrade-from-market",
    async (
      _event,
      pluginId: string,
      payload: MarketImportPayload
    ): Promise<PluginImportResult> => {
      return await host.upgradeFromMarket(String(pluginId ?? ""), payload ?? {});
    }
  );

  ipcMain.handle(
    "plugin:build-bundle",
    async (
      _event,
      pluginId: string
    ): Promise<{
      ok: boolean;
      error?: string;
      bundle?: string;
      fileCount?: number;
      bytes?: number;
      skipped?: string[];
      tooLarge?: boolean;
    }> => {
      const plugin = await host.getPlugin(String(pluginId ?? ""));
      if (!plugin) {
        return { ok: false, error: "插件不存在" };
      }
      try {
        const packed = packProjectBundle(plugin.path);
        return {
          ok: true,
          bundle: packed.bundle,
          fileCount: packed.fileCount,
          bytes: packed.bytes,
          skipped: packed.skipped,
          tooLarge: packed.tooLarge,
        };
      } catch (err) {
        log.error("plugin:build-bundle error:", err);
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle("plugin:list-grants", async (_event, pluginId: string) => {
    const id = String(pluginId ?? "");
    if (!id) return [];
    return await host.listGrants(id);
  });

  ipcMain.handle(
    "plugin:set-grant",
    async (
      _event,
      pluginId: string,
      capability: string,
      granted: boolean
    ): Promise<{ ok: boolean; error?: string }> => {
      const id = String(pluginId ?? "");
      const key = String(capability ?? "");
      if (!id || !key) return { ok: false, error: "参数不完整" };
      return await host.setGrant(id, key, !!granted);
    }
  );

  ipcMain.handle("plugin:get-settings", async (_event, pluginId: string) => {
    const id = String(pluginId ?? "");
    const rows = await DB("plugin_setting")
      .where("plugin_id", id)
      .select("key", "value");
    return rows.map((row) => ({
      key: String(row.key),
      value:
        row.value === null || row.value === undefined ? null : String(row.value),
    }));
  });

  ipcMain.handle(
    "plugin:set-setting",
    async (_event, pluginId: string, key: string, value: unknown) => {
      const id = String(pluginId ?? "");
      const settingKey = String(key ?? "");
      if (!id || !settingKey) return { ok: false, error: "参数不完整" };

      const plugin = await host.getPlugin(id);
      if (!plugin) return { ok: false, error: "插件不存在" };

      const declared = plugin.contributes?.settings?.find(
        (item) => item.key === settingKey
      );
      if (!declared) {
        return { ok: false, error: `这个插件没有声明设置项 ${settingKey}` };
      }

      const text = value === null || value === undefined ? null : String(value);
      if (text !== null) {
        if (declared.type === "number" && !Number.isFinite(Number(text))) {
          return { ok: false, error: `设置项 ${settingKey} 要的是数字` };
        }
        if (declared.type === "boolean" && text !== "true" && text !== "false") {
          return { ok: false, error: `设置项 ${settingKey} 要的是布尔值` };
        }
      }

      const existing = await DB("plugin_setting")
        .where("plugin_id", id)
        .where("key", settingKey)
        .first();
      if (existing) {
        await DB("plugin_setting")
          .where("plugin_id", id)
          .where("key", settingKey)
          .update({ value: text });
      } else {
        await DB("plugin_setting").insert({
          plugin_id: id,
          key: settingKey,
          value: text,
        });
      }
      return { ok: true };
    }
  );
}
