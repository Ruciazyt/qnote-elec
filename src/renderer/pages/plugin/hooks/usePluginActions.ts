import { useCallback } from "react";
import { useToast } from "@/hooks/ui/use-toast";
import { normalizeManifestPreview } from "@shared/plugin/manifest/pluginPreview";
import { baseName } from "@/pages/plugin/manifest/manifestForm";
import type {
  PluginRecord,
  StartConfirmation,
} from "@shared/plugin/manifest/pluginTypes";

export interface PluginActionsDeps {
  reload: () => Promise<void>;
}

export interface PluginImportOutcome {
  ok: boolean;
  plugin?: PluginRecord;
  needsManifest?: { path: string; name: string };
}

export function usePluginActions({ reload }: PluginActionsDeps) {
  const { toast } = useToast();

  const askConfirmation = useCallback(
    async (confirmation: StartConfirmation) => {
      const opened = await window.electron.dialogOpen({
        type: "start-confirm",
        payload: confirmation as unknown as Record<string, unknown>,
      });
      if (!opened?.ok) {
        toast({
          title: "启动失败",
          description: opened?.error ?? "打不开确认窗口",
          variant: "destructive",
        });
      }
    },
    [toast]
  );

  const start = useCallback(
    async (plugin: PluginRecord) => {
      try {
        const res = await window.electron.pluginStart(plugin.id);
        if (res.needsConfirmation) {
          await askConfirmation(res.needsConfirmation);
          return;
        }
        if (!res.ok) {
          toast({
            title: "启动失败",
            description: res.error,
            variant: "destructive",
          });
        }
      } catch (err) {
        toast({ title: "启动失败", description: String(err), variant: "destructive" });
      }
    },
    [askConfirmation, toast]
  );

  const startWithHash = useCallback(
    async (pluginId: string, manifestHash: string) => {
      try {
        const res = await window.electron.pluginStart(pluginId, manifestHash);
        if (res.needsConfirmation) {
          toast({
            title: "启动失败",
            description: "清单已经变了，请重新确认",
            variant: "destructive",
          });
          return;
        }
        if (!res.ok) {
          toast({ title: "启动失败", description: res.error, variant: "destructive" });
        }
      } catch (err) {
        toast({ title: "启动失败", description: String(err), variant: "destructive" });
      }
    },
    [toast]
  );

  const stop = useCallback(
    async (plugin: PluginRecord) => {
      try {
        const res = await window.electron.pluginStop(plugin.id);
        if (!res.ok) {
          toast({ title: "停止失败", description: res.error, variant: "destructive" });
        }
      } catch (err) {
        toast({ title: "停止失败", description: String(err), variant: "destructive" });
      }
    },
    [toast]
  );

  const restart = useCallback(
    async (plugin: PluginRecord) => {
      try {
        await window.electron.pluginStop(plugin.id);
      } catch (err) {
        toast({ title: "重启失败", description: String(err), variant: "destructive" });
        return;
      }
      await start(plugin);
    },
    [start, toast]
  );

  const toggleEnabled = useCallback(
    async (plugin: PluginRecord, enabled: boolean) => {
      try {
        const res = await window.electron.pluginSetEnabled(plugin.id, enabled);
        if (!res.ok) {
          toast({
            title: enabled ? "启用失败" : "禁用失败",
            description: res.error,
            variant: "destructive",
          });
          return;
        }
      } catch (err) {
        toast({
          title: enabled ? "启用失败" : "禁用失败",
          description: String(err),
          variant: "destructive",
        });
        return;
      }
      await reload();
    },
    [reload, toast]
  );

  const remove = useCallback(
    async (plugin: PluginRecord): Promise<boolean> => {
      try {
        const res = await window.electron.pluginRemove(plugin.id);
        if (!res.ok) {
          toast({ title: "移除失败", description: res.error, variant: "destructive" });
          return false;
        }
        await reload();
        toast({ title: "已移除插件", description: plugin.name });
        return true;
      } catch (err) {
        toast({ title: "移除失败", description: String(err), variant: "destructive" });
        return false;
      }
    },
    [reload, toast]
  );

  const importFromFolder = useCallback(
    async (): Promise<PluginImportOutcome> => {
      try {
        const picked = await window.electron.pluginPickDir();
        if (!picked) return { ok: false };

        const res = await window.electron.pluginImport(picked);
        if (res.ok && res.plugin) {
          await reload();
          toast({ title: "已导入", description: res.plugin.name });
          return { ok: true, plugin: res.plugin };
        }

        if (res.reason === "missing-manifest" || res.reason === "invalid-manifest") {
          return {
            ok: false,
            needsManifest: { path: picked, name: baseName(picked) },
          };
        }

        toast({
          title: "导入失败",
          description: res.error ?? "该文件夹不符合插件规范",
          variant: "destructive",
        });
        return { ok: false };
      } catch (err) {
        toast({ title: "导入失败", description: String(err), variant: "destructive" });
        return { ok: false };
      }
    },
    [reload, toast]
  );

  const publish = useCallback(
    async (plugin: PluginRecord) => {
      const opened = await window.electron.dialogOpen({
        type: "publish",
        payload: {
          name: plugin.name,
          description: plugin.description ?? "",
          manifest: normalizeManifestPreview(plugin.manifestText ?? ""),
          pluginId: plugin.id,
        },
      });
      if (!opened?.ok) {
        toast({
          title: "发布失败",
          description: opened?.error ?? "打不开发布窗口",
          variant: "destructive",
        });
      }
    },
    [toast]
  );

  const openFolder = useCallback(
    async (path: string) => {
      try {
        const res = await window.electron.pluginOpenFolder(path);
        if (!res.ok) {
          toast({ title: "打开目录失败", description: res.error, variant: "destructive" });
        }
      } catch (err) {
        toast({ title: "打开目录失败", description: String(err), variant: "destructive" });
      }
    },
    [toast]
  );

  const copyAddress = useCallback(
    async (address: string) => {
      try {
        await navigator.clipboard.writeText(address);
        toast({ title: "地址已复制", description: address });
      } catch (err) {
        toast({
          title: "复制失败",
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      }
    },
    [toast]
  );

  return {
    askConfirmation,
    start,
    startWithHash,
    stop,
    restart,
    toggleEnabled,
    remove,
    importFromFolder,
    publish,
    openFolder,
    copyAddress,
  };
}
