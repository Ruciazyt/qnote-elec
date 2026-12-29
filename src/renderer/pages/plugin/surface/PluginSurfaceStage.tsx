import { Loader2, MonitorPlay, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { parsePluginPreview } from "@shared/plugin/manifest/pluginPreview";
import { usePluginSurfaceFrame } from "@/pages/plugin/hooks/usePluginSurfaceFrame";
import { usePluginSurfaceLifecycle } from "@/pages/plugin/hooks/usePluginSurfaceLifecycle";
import type {
  PluginRecord,
  PluginRuntimeState,
  StartConfirmation,
} from "@shared/plugin/manifest/pluginTypes";

interface PluginSurfaceStageProps {
  plugin: PluginRecord;
  runtime?: PluginRuntimeState;
  active: boolean;
  suspended?: boolean;
  openToken: number;
  reloadToken: number;
  confirmedHash?: string;
  onNeedsConfirmation: (confirmation: StartConfirmation) => void;
  onUrlLoaded?: (localId: number, address: string) => void;
  className?: string;
}

export function PluginSurfaceStage({
  plugin,
  runtime,
  active,
  suspended = false,
  openToken,
  reloadToken,
  confirmedHash,
  onNeedsConfirmation,
  onUrlLoaded,
  className,
}: PluginSurfaceStageProps) {
  const localId = plugin.localId;
  const hasPreview = parsePluginPreview(plugin.runtime?.preview) !== null;

  const { phase, error, retry } = usePluginSurfaceLifecycle({
    localId,
    hasPreview,
    openToken,
    reloadToken,
    confirmedHash,
    runtime,
    onNeedsConfirmation,
    onUrlLoaded,
  });

  const containerRef = usePluginSurfaceFrame(
    active && hasPreview && !suspended && phase === "ready"
  );

  const starting = runtime?.state === "starting";

  return (
    <div className={cn("relative min-h-0 overflow-hidden bg-background", className)}>
      <div ref={containerRef} className="absolute inset-0" />

      {!hasPreview && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
          <MonitorPlay className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">这个插件没有配置预览页面</p>
          <p className="text-xs text-muted-foreground">
            在 plugin.json 里填一个 <code className="font-mono">runtime.preview</code>{" "}
            就能在这里看到它
          </p>
        </div>
      )}

      {hasPreview && phase === "opening" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-foreground">
            {starting ? "正在启动这个应用" : "正在打开页面"}
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            {starting
              ? "启动完成后页面会自动打开，不用手动刷新。"
              : "页面就绪后会显示在这里。"}
          </p>
        </div>
      )}

      {hasPreview && phase === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-6 text-center">
          <WifiOff className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-foreground">页面没有打开</p>
          <p className="max-w-[360px] text-xs leading-relaxed text-muted-foreground">{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs btn-hover"
            onClick={retry}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            重试
          </Button>
        </div>
      )}
    </div>
  );
}
