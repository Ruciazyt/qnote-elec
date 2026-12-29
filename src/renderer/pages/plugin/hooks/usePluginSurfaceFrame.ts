import { useCallback, useEffect, useRef } from "react";
import { setNativeViewCover } from "@/hooks/plugin/useNativeViewCover";

const COVER_OWNER = "plugin-surface";

export function usePluginSurfaceFrame(shouldShow: boolean) {
  const containerRef = useRef<HTMLDivElement>(null);

  const syncBounds = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    void window.electron.pluginSurfaceBounds({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => syncBounds());
    observer.observe(el);
    let node: HTMLElement | null = el.parentElement;
    while (node && node !== document.body) {
      observer.observe(node);
      node = node.parentElement;
    }

    window.addEventListener("resize", syncBounds);
    syncBounds();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncBounds);
    };
  }, [syncBounds]);

  useEffect(() => {
    void window.electron.pluginSurfaceVisible(shouldShow);
    setNativeViewCover(shouldShow, COVER_OWNER);
    if (shouldShow) syncBounds();
  }, [shouldShow, syncBounds]);

  useEffect(() => {
    return () => {
      void window.electron.pluginSurfaceVisible(false);
      void window.electron.pluginSurfaceClose();
      setNativeViewCover(false, COVER_OWNER);
    };
  }, []);

  return containerRef;
}
