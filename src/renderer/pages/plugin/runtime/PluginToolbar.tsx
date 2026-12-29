import type { ReactNode } from "react";
import {
  ArrowLeft,
  Copy,
  FolderOpen,
  Link2,
  Pencil,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type {
  PluginRecord,
  PluginRunState,
  PluginRuntimeState,
  PluginStatus,
} from "@shared/plugin/manifest/pluginTypes";

interface PluginToolbarProps {
  plugin: PluginRecord;
  runtime?: PluginRuntimeState;
  address?: string;
  onBack: () => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onReload: () => void;
  onEditManifest: () => void;
  onOpenFolder: () => void;
  onShowPermissions: () => void;
  onShowSettings: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onRemove: () => void;
  onPublish: () => void;
  onCopyAddress: (address: string) => void;
}

const RUNTIME_LABEL: Record<PluginRunState, string> = {
  stopped: "未运行",
  starting: "启动中",
  ready: "运行中",
  stopping: "停止中",
  failed: "启动失败",
  sleeping: "已休眠",
};

const STATUS_BADGE: Record<PluginStatus, { label: string; className: string }> = {
  ready: {
    label: "可用",
    className: "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
  },
  "missing-manifest": {
    label: "缺少清单",
    className: "border-amber-500/40 text-amber-700 dark:text-amber-400",
  },
  "invalid-manifest": {
    label: "清单无效",
    className: "border-destructive/40 text-destructive",
  },
  incompatible: {
    label: "版本不兼容",
    className: "border-violet-500/40 text-violet-700 dark:text-violet-400",
  },
};

const LINE = "inline-flex h-5 items-center leading-none min-w-0";

interface IconButtonOptions {
  variant?: "outline" | "ghost";
  destructive?: boolean;
  hint?: string;
  disabled?: boolean;
}

export function PluginToolbar({
  plugin,
  runtime,
  address,
  onBack,
  onStart,
  onStop,
  onRestart,
  onReload,
  onEditManifest,
  onOpenFolder,
  onShowPermissions,
  onShowSettings,
  onToggleEnabled,
  onRemove,
  onPublish,
  onCopyAddress,
}: PluginToolbarProps) {
  const state = runtime?.state ?? "stopped";
  const running = state === "ready" || state === "starting";
  const hasCommand = Boolean(plugin.command);
  const canStart =
    hasCommand && plugin.enabled && plugin.manifestStatus === "ready" && !running;
  const badge = STATUS_BADGE[plugin.manifestStatus];

  const iconButton = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    options?: IconButtonOptions
  ) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={options?.variant ?? "ghost"}
          size="icon"
          className={cn("h-7 w-7 btn-hover", options?.destructive && "hover:text-destructive")}
          onClick={onClick}
          disabled={options?.disabled}
          aria-label={label}>
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <p className="text-xs">{options?.hint ?? label}</p>
      </TooltipContent>
    </Tooltip>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-11 flex-shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 btn-hover"
              onClick={onBack}
              aria-label="返回插件列表">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            <p className="text-xs">返回插件列表</p>
          </TooltipContent>
        </Tooltip>

        <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
          <span className={cn(LINE, "max-w-[240px] flex-shrink")}>
            <span className="min-w-0 truncate text-[15px] font-medium" title={plugin.name}>
              {plugin.name}
            </span>
          </span>

          <span
            className={cn(
              LINE,
              "flex-shrink-0 rounded border px-1.5 text-[11px]",
              badge.className
            )}>
            {badge.label}
          </span>

          {plugin.version && (
            <span className={cn(LINE, "flex-shrink-0 text-[11px] text-muted-foreground")}>
              v{plugin.version}
            </span>
          )}

          <span
            className={cn(
              LINE,
              "flex-shrink-0 rounded border border-border/60 px-1.5 text-[11px] text-muted-foreground"
            )}
            title={runtime?.error ?? runtime?.detail}>
            {RUNTIME_LABEL[state]}
          </span>

          {plugin.origin === "market" && (
            <span
              className={cn(
                LINE,
                "flex-shrink-0 rounded border border-amber-500/40 px-1.5 text-[11px] text-amber-700 dark:text-amber-400"
              )}
              title="来自插件市场 —— 清单是发布者写的，第一次运行前会让你确认它要执行的命令">
              来自市场
            </span>
          )}

          {address && (
            <span
              className={cn(
                LINE,
                "group hidden max-w-[340px] flex-shrink gap-1.5 text-[12px] font-mono text-muted-foreground xl:inline-flex"
              )}
              title={address}>
              <Link2 className="h-3 w-3 flex-shrink-0" />
              <span className="truncate">{address}</span>
              <button
                type="button"
                aria-label="复制地址"
                className="flex-shrink-0 text-muted-foreground transition-opacity hover:text-foreground"
                onClick={() => onCopyAddress(address)}>
                <Copy className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>

        <div className="flex flex-shrink-0 items-center gap-0.5">
          {iconButton("发布到插件市场", <Upload className="h-3.5 w-3.5" />, onPublish, {
            variant: "outline",
          })}

          {hasCommand &&
            (running
              ? iconButton("停止", <Square className="h-3.5 w-3.5" />, onStop, {
                  variant: "outline",
                })
              : iconButton(
                  "启动",
                  <Play className="h-3.5 w-3.5" />,
                  onStart,
                  {
                    variant: "outline",
                    disabled: !canStart,
                    hint: canStart ? "启动" : "插件已禁用或清单不可用，先处理再启动",
                  }
                ))}

          {iconButton("刷新页面", <RefreshCw className="h-3.5 w-3.5" />, onReload)}
          {iconButton("重启", <RotateCcw className="h-3.5 w-3.5" />, onRestart, {
            disabled: !hasCommand,
          })}
          {iconButton("编辑清单", <Pencil className="h-3.5 w-3.5" />, onEditManifest)}
          {iconButton("打开目录", <FolderOpen className="h-3.5 w-3.5" />, onOpenFolder)}
          {iconButton("权限", <ShieldCheck className="h-3.5 w-3.5" />, onShowPermissions)}
          {iconButton("设置", <SlidersHorizontal className="h-3.5 w-3.5" />, onShowSettings)}
          {iconButton(
            plugin.enabled ? "禁用" : "启用",
            <Power className="h-3.5 w-3.5" />,
            () => onToggleEnabled(!plugin.enabled)
          )}
          {iconButton("移除", <Trash2 className="h-3.5 w-3.5" />, onRemove, {
            destructive: true,
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
