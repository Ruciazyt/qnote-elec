import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useToast } from "@/hooks/ui/use-toast";
import { useRouteActive } from "@/hooks/system/useRouteActive";
import { useCollapsedState } from "@/hooks/panel/useCollapsedState";
import type { PluginManifestForm } from "@/pages/plugin/manifest/PluginManifestDialog";
import {
  defaultPluginId,
  readManifestForm,
} from "@/pages/plugin/manifest/manifestForm";
import { pluginPreviewAddress } from "@shared/plugin/manifest/pluginPreview";
import type {
  PluginCapacityInfo,
  PluginLogLine,
  PluginManifestDraft,
  PluginRecord,
  PluginRuntimeState,
} from "@shared/plugin/manifest/pluginTypes";
import type { CloudBackend } from "@shared/cloud/cloudTypes";
import { usePluginActions } from "./usePluginActions";
import { usePluginHostData } from "./usePluginHostData";

const LOG_COLLAPSED_KEY = "qnote-plugins-log-collapsed";

export interface PluginManifestTarget {
  path: string;
  title: string;
  initial: Partial<PluginManifestForm>;
}

export interface PluginPageState {
  isRouteActive: boolean;
  showPlaceholder: boolean;
  plugins: PluginRecord[];
  runtime: Record<string, PluginRuntimeState>;
  capacity: PluginCapacityInfo | null;
  cloudBackend: CloudBackend;
  selected: PluginRecord | null;
  selectedRuntime?: PluginRuntimeState;
  selectedLogs: PluginLogLine[];
  address?: string;
  manifestTarget: PluginManifestTarget | null;
  manifestOpen: boolean;
  specOpen: boolean;
  marketOpen: boolean;
  busy: boolean;
  openToken: number;
  reloadToken: number;
  confirmedHash?: string;
  logCollapsed: boolean;
  actions: ReturnType<typeof usePluginActions>;
  openManifest: () => void;
  closeManifest: () => void;
  setSpecOpen: (open: boolean) => void;
  setMarketOpen: (open: boolean) => void;
  toggleLogCollapsed: () => void;
  openPlugin: (id: string) => void;
  backToHome: () => void;
  reloadPage: () => void;
  refresh: () => Promise<void>;
  importFromFolder: () => Promise<void>;
  marketImported: () => Promise<void>;
  saveManifest: (payload: PluginManifestDraft) => Promise<void>;
  removeSelected: () => Promise<void>;
  clearSelectedLogs: () => Promise<void>;
  urlLoaded: (localId: number, address: string) => void;
}

export function usePluginPageState(): PluginPageState {
  const { toast } = useToast();
  const isRouteActive = useRouteActive("/plugins");

  const {
    plugins,
    runtime,
    logs,
    capacity,
    loaded,
    reload,
    refreshManifests,
    loadLogs,
    clearLogs,
  } = usePluginHostData();

  const actions = usePluginActions({ reload });
  const { startWithHash, remove, importFromFolder: importAction } = actions;

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedId = searchParams.get("plugin");

  const [manifestOpen, setManifestOpen] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ path: string; name: string } | null>(
    null
  );
  const [cloudBackend, setCloudBackend] = useState<CloudBackend>("local");
  const [openToken, setOpenToken] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [confirmedHash, setConfirmedHash] = useState<string | undefined>(undefined);
  const [addresses, setAddresses] = useState<Record<number, string>>({});
  const [logCollapsed, setLogCollapsed] = useCollapsedState(LOG_COLLAPSED_KEY, false);

  const selected = useMemo(
    () => (requestedId ? (plugins.find((p) => p.id === requestedId) ?? null) : null),
    [plugins, requestedId]
  );
  const selectedId = selected?.id ?? null;
  const selectedRuntime = selectedId ? runtime[selectedId] : undefined;
  const selectedLogs = selectedId ? (logs[selectedId] ?? []) : [];

  useEffect(() => {
    if (!isRouteActive) return;
    let alive = true;
    void (async () => {
      try {
        const config = await window.electron.cloudGetConfig();
        if (alive) setCloudBackend(config.backend);
      } catch (err) {
        console.error("读取云端配置失败", err);
      }
    })();
    return () => {
      alive = false;
    };
  }, [isRouteActive]);

  useEffect(() => {
    if (!selectedId) return;
    void loadLogs(selectedId);
  }, [selectedId, loadLogs]);

  useEffect(() => {
    setConfirmedHash(undefined);
  }, [selectedId]);

  useEffect(() => {
    const off = window.electron.onDialogMessage((message) => {
      if (message.action === "published") {
        toast({ title: "已发布", description: String(message.payload?.name ?? "") });
        return;
      }
      if (message.action !== "confirm") return;

      const pluginId = String(message.payload?.pluginId ?? "");
      const manifestHash = String(message.payload?.manifestHash ?? "");
      if (!pluginId || !manifestHash) return;

      if (pluginId === selectedId) {
        setConfirmedHash(manifestHash);
        setOpenToken((token) => token + 1);
        return;
      }
      void startWithHash(pluginId, manifestHash);
    });
    return off;
  }, [selectedId, startWithHash, toast]);

  const openPlugin = useCallback(
    (id: string) => {
      setMarketOpen(false);
      const next = new URLSearchParams(searchParams);
      next.set("plugin", id);
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const backToHome = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete("plugin");
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      await refreshManifests();
    } catch (err) {
      console.error("刷新清单失败", err);
      toast({ title: "刷新失败", description: String(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }, [refreshManifests, toast]);

  const importFromFolder = useCallback(async () => {
    const outcome = await importAction();
    if (outcome.needsManifest) {
      setPendingImport(outcome.needsManifest);
      setManifestOpen(true);
    }
  }, [importAction]);

  const marketImported = useCallback(async () => {
    setMarketOpen(false);
    await reload();
  }, [reload]);

  const saveManifest = useCallback(
    async (payload: PluginManifestDraft) => {
      const target = pendingImport?.path ?? selected?.path;
      if (!target) return;

      const res = await window.electron.pluginWriteManifest(target, payload);
      if (!res.ok) {
        toast({ title: "保存清单失败", description: res.error, variant: "destructive" });
        throw new Error(res.error ?? "保存失败");
      }

      if (pendingImport) {
        const imported = await window.electron.pluginImport(target);
        if (!imported.ok || !imported.plugin) {
          toast({
            title: "导入失败",
            description: imported.error ?? "这个插件导入失败",
            variant: "destructive",
          });
          throw new Error(imported.error ?? "导入失败");
        }
        setPendingImport(null);
        await reload();
        toast({ title: "已导入", description: imported.plugin.name });
        return;
      }

      await refreshManifests();
      toast({ title: "清单已保存" });
    },
    [pendingImport, selected, reload, refreshManifests, toast]
  );

  const removeSelected = useCallback(async () => {
    if (!selected) return;
    const ok = await remove(selected);
    if (ok) backToHome();
  }, [selected, remove, backToHome]);

  const clearSelectedLogs = useCallback(async () => {
    if (!selectedId) return;
    await clearLogs(selectedId);
  }, [selectedId, clearLogs]);

  const urlLoaded = useCallback((localId: number, address: string) => {
    setAddresses((prev) => ({ ...prev, [localId]: address }));
  }, []);

  const openManifest = useCallback(() => setManifestOpen(true), []);
  const closeManifest = useCallback(() => {
    setManifestOpen(false);
    setPendingImport(null);
  }, []);
  const toggleLogCollapsed = useCallback(() => setLogCollapsed((v) => !v), [setLogCollapsed]);
  const reloadPage = useCallback(() => setReloadToken((token) => token + 1), []);

  const manifestTarget = useMemo<PluginManifestTarget | null>(() => {
    if (pendingImport) {
      return {
        path: pendingImport.path,
        title: "补一份 plugin.json",
        initial: {
          id: defaultPluginId(pendingImport.path),
          name: pendingImport.name,
          version: "0.0.1",
          publisher: "local",
        },
      };
    }
    if (selected) {
      return {
        path: selected.path,
        title: "插件清单 plugin.json",
        initial: readManifestForm(selected),
      };
    }
    return null;
  }, [pendingImport, selected]);

  const address = useMemo(() => {
    if (!selected) return undefined;
    const loadedAddress = addresses[selected.localId];
    if (loadedAddress) return loadedAddress;
    return (
      pluginPreviewAddress(
        selected.runtime?.preview,
        selectedRuntime?.port ?? selected.assignedPort
      ) ?? selected.preview
    );
  }, [selected, selectedRuntime?.port, addresses]);

  return {
    isRouteActive,
    showPlaceholder: Boolean(requestedId) && !loaded,
    plugins,
    runtime,
    capacity,
    cloudBackend,
    selected,
    selectedRuntime,
    selectedLogs,
    address,
    manifestTarget,
    manifestOpen,
    specOpen,
    marketOpen,
    busy,
    openToken,
    reloadToken,
    confirmedHash,
    logCollapsed,
    actions,
    openManifest,
    closeManifest,
    setSpecOpen,
    setMarketOpen,
    toggleLogCollapsed,
    openPlugin,
    backToHome,
    reloadPage,
    refresh,
    importFromFolder,
    marketImported,
    saveManifest,
    removeSelected,
    clearSelectedLogs,
    urlLoaded,
  };
}
