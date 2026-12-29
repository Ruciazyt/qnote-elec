import { ipcMain } from "electron";
import type { PluginHost } from "../../../core/plugin/pluginHost";
import type { StartConfirmation } from "../../../../shared/plugin/manifest/pluginTypes";

export function registerRuntimeHandlers(host: PluginHost): void {
  ipcMain.handle(
    "plugin:start",
    async (
      _event,
      pluginId: string,
      confirmedManifestHash?: string
    ): Promise<{
      ok: boolean;
      error?: string;
      needsConfirmation?: StartConfirmation;
    }> => {
      return await host.startPlugin(
        String(pluginId ?? ""),
        confirmedManifestHash ? String(confirmedManifestHash) : undefined
      );
    }
  );

  ipcMain.handle("plugin:stop", async (_event, pluginId: string) => {
    return await host.stopPlugin(String(pluginId ?? ""));
  });

  ipcMain.handle("plugin:runtime-states", async () => {
    return host.runtimeStates();
  });

  ipcMain.handle("plugin:capacity", async () => {
    return host.capacityInfo();
  });

  ipcMain.handle("plugin:logs", async (_event, pluginId: string) => {
    return host.getLogs(String(pluginId ?? ""));
  });

  ipcMain.handle("plugin:clear-logs", async (_event, pluginId: string) => {
    host.clearLogs(String(pluginId ?? ""));
    return true;
  });

  ipcMain.handle("plugin:list-commands", async () => {
    return host.listCommands();
  });

  ipcMain.handle("plugin:execute-command", async (_event, command: string) => {
    const id = String(command ?? "");
    if (!id) return { ok: false, error: "命令不能为空" };

    const entry = host.listCommands().find((item) => item.command === id);
    if (!entry) return { ok: false, error: `没有这个命令：${id}` };

    const state = host.runtimeState(entry.pluginId);
    const alive = state?.state === "ready" || state?.state === "starting";
    if (!alive) {
      const started = await host.startPlugin(entry.pluginId);
      if (!started.ok) {
        return {
          ok: false,
          error: started.error,
          needsConfirmation: started.needsConfirmation,
        };
      }
    }

    try {
      await host.executeCommand(id);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
