import { useCallback, useEffect, useState } from "react";
import type {
  PluginCapacityInfo,
  PluginLogLine,
  PluginRecord,
  PluginRuntimeState,
} from "@shared/plugin/manifest/pluginTypes";

const LOG_LIMIT = 400;

export interface PluginHostData {
  plugins: PluginRecord[];
  runtime: Record<string, PluginRuntimeState>;
  logs: Record<string, PluginLogLine[]>;
  capacity: PluginCapacityInfo | null;
  loaded: boolean;
  reload: () => Promise<void>;
  refreshManifests: () => Promise<void>;
  loadLogs: (pluginId: string) => Promise<void>;
  clearLogs: (pluginId: string) => Promise<void>;
}

export function usePluginHostData(): PluginHostData {
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [runtime, setRuntime] = useState<Record<string, PluginRuntimeState>>({});
  const [logs, setLogs] = useState<Record<string, PluginLogLine[]>>({});
  const [capacity, setCapacity] = useState<PluginCapacityInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [list, states, cap] = await Promise.all([
        window.electron.pluginList(),
        window.electron.pluginRuntimeStates(),
        window.electron.pluginCapacity(),
      ]);
      setPlugins(list ?? []);
      setRuntime(Object.fromEntries((states ?? []).map((s) => [s.pluginId, s])));
      setCapacity(cap ?? null);
    } catch (err) {
      console.error("读取插件数据失败", err);
    } finally {
      setLoaded(true);
    }
  }, []);

  const refreshManifests = useCallback(async () => {
    const list = await window.electron.pluginRefresh();
    setPlugins(list ?? []);
  }, []);

  const loadLogs = useCallback(async (pluginId: string) => {
    try {
      const lines = await window.electron.pluginLogs(pluginId);
      setLogs((prev) => ({ ...prev, [pluginId]: lines ?? [] }));
    } catch (err) {
      console.error("读取运行输出失败", err);
    }
  }, []);

  const clearLogs = useCallback(async (pluginId: string) => {
    await window.electron.pluginClearLogs(pluginId);
    setLogs((prev) => ({ ...prev, [pluginId]: [] }));
  }, []);

  useEffect(() => {
    void reload();

    const offPlugins = window.electron.onPluginPluginsChanged((next) => {
      setPlugins(next ?? []);
    });
    const offRuntime = window.electron.onPluginRuntimeChanged((state) => {
      setRuntime((prev) => ({ ...prev, [state.pluginId]: state }));
      void window.electron
        .pluginCapacity()
        .then((cap) => setCapacity(cap ?? null))
        .catch(() => {});
    });
    const offLog = window.electron.onPluginLog((line) => {
      setLogs((prev) => {
        const list = prev[line.pluginId] ?? [];
        return { ...prev, [line.pluginId]: [...list, line].slice(-LOG_LIMIT) };
      });
    });

    return () => {
      offPlugins();
      offRuntime();
      offLog();
    };
  }, [reload]);

  return {
    plugins,
    runtime,
    logs,
    capacity,
    loaded,
    reload,
    refreshManifests,
    loadLogs,
    clearLogs,
  };
}
