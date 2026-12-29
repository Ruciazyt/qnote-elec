import { Boxes } from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  PluginRecord,
  PluginRunState,
  PluginRuntimeState,
  PluginStatus,
} from "@shared/plugin/manifest/pluginTypes";

interface PluginCardProps {
  plugin: PluginRecord;
  runtime?: PluginRuntimeState;
  onOpen: (pluginId: string) => void;
}

const RUNTIME_CHIP: Record<
  PluginRunState,
  { label: string; className: string; pulse: boolean }
> = {
  ready: {
    label: "运行中",
    className: "text-emerald-700 dark:text-emerald-400",
    pulse: true,
  },
  starting: {
    label: "启动中",
    className: "text-amber-700 dark:text-amber-400",
    pulse: true,
  },
  stopping: {
    label: "停止中",
    className: "text-muted-foreground",
    pulse: false,
  },
  failed: {
    label: "启动失败",
    className: "text-destructive",
    pulse: false,
  },
  sleeping: {
    label: "已休眠",
    className: "text-muted-foreground",
    pulse: false,
  },
  stopped: {
    label: "未运行",
    className: "text-muted-foreground",
    pulse: false,
  },
};

const MANIFEST_ISSUE: Record<PluginStatus, string | null> = {
  ready: null,
  "missing-manifest": "缺少清单",
  "invalid-manifest": "清单无效",
  incompatible: "版本不兼容",
};

function tailPath(fullPath: string, segments = 2): string {
  const parts = fullPath.split(/[\\/]/).filter(Boolean);
  if (parts.length <= segments) return fullPath;
  return `…\\${parts.slice(-segments).join("\\")}`;
}

export function PluginCard({ plugin, runtime, onOpen }: PluginCardProps) {
  const chip = RUNTIME_CHIP[runtime?.state ?? "stopped"];
  const issue = MANIFEST_ISSUE[plugin.manifestStatus];

  return (
    <button
      type="button"
      onClick={() => onOpen(plugin.id)}
      aria-label={`打开 ${plugin.name}`}
      className={cn(
        "group flex h-full flex-col gap-2 rounded-lg border border-border/60 bg-card p-3 text-left transition-colors",
        "hover:border-primary/40 hover:bg-accent/40",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      )}>
      <div className="flex items-start gap-2.5">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-strong">
          <Boxes className="h-4 w-4" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-foreground" title={plugin.name}>
            {plugin.name}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="truncate">{plugin.publisher || "local"}</span>
            {plugin.version && <span className="flex-shrink-0">v{plugin.version}</span>}
          </p>
        </div>

        <span
          className={cn("flex flex-shrink-0 items-center gap-1 text-[11px]", chip.className)}
          title={runtime?.error ?? runtime?.detail ?? chip.label}>
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full bg-current",
              chip.pulse && "animate-pulse"
            )}
            aria-hidden="true"
          />
          {chip.label}
        </span>
      </div>

      {plugin.description && (
        <p className="line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
          {plugin.description}
        </p>
      )}

      <div className="mt-auto flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
        {issue && (
          <span className="flex-shrink-0 text-amber-700 dark:text-amber-400">{issue}</span>
        )}
        <span className="truncate font-mono" title={plugin.path}>
          {tailPath(plugin.path)}
        </span>
        <span className="ml-auto flex-shrink-0 text-muted-foreground transition-colors group-hover:text-primary">
          打开
        </span>
      </div>
    </button>
  );
}
