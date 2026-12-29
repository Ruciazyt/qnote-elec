import { ipcMain } from "electron";
import { log } from "../../../core/system/log";
import type { PluginHost } from "../../../core/plugin/pluginHost";

export function registerSurfaceHandlers(host: PluginHost): void {
  ipcMain.handle(
    "plugin:surface-open",
    async (_event, localId: number, confirmedManifestHash?: string) => {
      try {
        const id = Number(localId);
        if (!Number.isInteger(id) || id <= 0) {
          return { ok: false, error: "插件不存在" };
        }
        return await host.openSurface(
          id,
          confirmedManifestHash ? String(confirmedManifestHash) : undefined
        );
      } catch (err) {
        log.error("plugin:surface-open error:", err);
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle("plugin:surface-close", async () => {
    host.closeSurface();
  });

  ipcMain.handle("plugin:surface-reload", async () => {
    try {
      return await host.reloadSurface();
    } catch (err) {
      log.error("plugin:surface-reload error:", err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle("plugin:surface-visible", async (_event, visible: boolean) => {
    host.setSurfaceVisible(!!visible);
  });

  ipcMain.handle(
    "plugin:surface-bounds",
    async (
      _event,
      rect: { x: number; y: number; width: number; height: number }
    ) => {
      if (!rect) return;
      host.setSurfaceBounds({
        x: Number(rect.x) || 0,
        y: Number(rect.y) || 0,
        width: Number(rect.width) || 0,
        height: Number(rect.height) || 0,
      });
    }
  );
}
