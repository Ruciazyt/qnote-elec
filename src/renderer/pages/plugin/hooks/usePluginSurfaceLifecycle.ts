import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PluginRuntimeState,
  StartConfirmation,
} from "@shared/plugin/manifest/pluginTypes";

export type SurfacePhase = "opening" | "ready" | "error";

export interface PluginSurfaceLifecycle {
  phase: SurfacePhase;
  error: string | null;
  retry: () => void;
}

interface PluginSurfaceLifecycleOptions {
  localId: number;
  hasPreview: boolean;
  openToken: number;
  reloadToken: number;
  confirmedHash?: string;
  runtime?: PluginRuntimeState;
  onNeedsConfirmation: (confirmation: StartConfirmation) => void;
  onUrlLoaded?: (localId: number, address: string) => void;
}

export function usePluginSurfaceLifecycle({
  localId,
  hasPreview,
  openToken,
  reloadToken,
  confirmedHash,
  runtime,
  onNeedsConfirmation,
  onUrlLoaded,
}: PluginSurfaceLifecycleOptions): PluginSurfaceLifecycle {
  const [phase, setPhase] = useState<SurfacePhase>("opening");
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const eventRef = useRef<"loaded" | "error" | null>(null);

  const onUrlLoadedRef = useRef(onUrlLoaded);
  useEffect(() => {
    onUrlLoadedRef.current = onUrlLoaded;
  }, [onUrlLoaded]);

  const onNeedsConfirmationRef = useRef(onNeedsConfirmation);
  useEffect(() => {
    onNeedsConfirmationRef.current = onNeedsConfirmation;
  }, [onNeedsConfirmation]);

  useEffect(() => {
    const offLoaded = window.electron.onPluginSurfaceLoaded((payload) => {
      if (payload.localId !== localId) return;
      eventRef.current = "loaded";
      setPhase("ready");
      setError(null);
      if (payload.display) onUrlLoadedRef.current?.(localId, payload.display);
    });
    const offError = window.electron.onPluginSurfaceError((payload) => {
      if (payload.localId !== localId) return;
      eventRef.current = "error";
      setError(payload.message);
      setPhase("error");
    });
    return () => {
      offLoaded();
      offError();
    };
  }, [localId]);

  useEffect(() => {
    if (!hasPreview) return;
    let cancelled = false;
    eventRef.current = null;
    setPhase("opening");
    setError(null);

    void (async () => {
      try {
        const res = await window.electron.pluginSurfaceOpen(localId, confirmedHash);
        if (cancelled || eventRef.current) return;
        if (!res.ok) {
          if (res.needsConfirmation) {
            setError("这个插件来自市场，要先确认它要执行的命令");
            setPhase("error");
            onNeedsConfirmationRef.current(res.needsConfirmation);
            return;
          }
          setError(res.error ?? "页面打不开");
          setPhase("error");
          return;
        }
        if (res.display) onUrlLoadedRef.current?.(localId, res.display);
        setPhase(res.pending ? "opening" : "ready");
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [localId, hasPreview, openToken, retryToken, confirmedHash]);

  useEffect(() => {
    if (reloadToken === 0 || !hasPreview) return;
    let cancelled = false;
    eventRef.current = null;
    setPhase("opening");
    setError(null);

    void (async () => {
      try {
        const res = await window.electron.pluginSurfaceReload();
        if (cancelled || eventRef.current) return;
        if (!res.ok) {
          setError(res.error ?? "页面刷新失败");
          setPhase("error");
          return;
        }
        setPhase("ready");
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadToken, hasPreview]);

  useEffect(() => {
    if (phase !== "opening") return;
    if (runtime?.state !== "failed") return;
    setError(runtime.error ?? "插件没有启动成功");
    setPhase("error");
  }, [phase, runtime?.state, runtime?.error]);

  const retry = useCallback(() => setRetryToken((token) => token + 1), []);

  return { phase, error, retry };
}
