import { useState } from "react";
import { CircleAlert, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PluginToolbar } from "@/pages/plugin/runtime/PluginToolbar";
import { PluginLogConsole } from "@/pages/plugin/runtime/PluginLogConsole";
import { PluginSettingsPanel } from "@/pages/plugin/runtime/PluginSettingsPanel";
import { RemovePluginDialog } from "@/pages/plugin/runtime/RemovePluginDialog";
import { PluginPermissionsPanel } from "@/pages/plugin/permissions/PluginPermissionsPanel";
import { PluginSurfaceStage } from "@/pages/plugin/surface/PluginSurfaceStage";
import type {
  PluginLogLine,
  PluginRecord,
  PluginRuntimeState,
  StartConfirmation,
} from "@shared/plugin/manifest/pluginTypes";

interface PluginSurfaceViewProps {
  plugin: PluginRecord;
  runtime?: PluginRuntimeState;
  logs: PluginLogLine[];
  active: boolean;
  suspended: boolean;
  openToken: number;
  reloadToken: number;
  confirmedHash?: string;
  address?: string;
  logCollapsed: boolean;
  onToggleLogCollapsed: () => void;
  onBack: () => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onReload: () => void;
  onEditManifest: () => void;
  onOpenFolder: () => void;
  onPublish: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onRemove: () => void;
  onClearLogs: () => void;
  onCopyAddress: (address: string) => void;
  onNeedsConfirmation: (confirmation: StartConfirmation) => void;
  onUrlLoaded: (localId: number, address: string) => void;
}

export function PluginSurfaceView({
  plugin,
  runtime,
  logs,
  active,
  suspended,
  openToken,
  reloadToken,
  confirmedHash,
  address,
  logCollapsed,
  onToggleLogCollapsed,
  onBack,
  onStart,
  onStop,
  onRestart,
  onReload,
  onEditManifest,
  onOpenFolder,
  onPublish,
  onToggleEnabled,
  onRemove,
  onClearLogs,
  onCopyAddress,
  onNeedsConfirmation,
  onUrlLoaded,
}: PluginSurfaceViewProps) {
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  const stageSuspended = suspended || permissionsOpen || settingsOpen || removeOpen;
  const broken = plugin.manifestStatus !== "ready";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <PluginToolbar
        plugin={plugin}
        runtime={runtime}
        address={address}
        onBack={onBack}
        onStart={onStart}
        onStop={onStop}
        onRestart={onRestart}
        onReload={onReload}
        onEditManifest={onEditManifest}
        onOpenFolder={onOpenFolder}
        onShowPermissions={() => setPermissionsOpen(true)}
        onShowSettings={() => setSettingsOpen(true)}
        onToggleEnabled={onToggleEnabled}
        onRemove={() => setRemoveOpen(true)}
        onPublish={onPublish}
        onCopyAddress={onCopyAddress}
      />

      {broken && (
        <div
          className={cn(
            "flex flex-shrink-0 items-start gap-2 border-b px-3 py-2",
            plugin.manifestStatus === "incompatible"
              ? "border-violet-500/20 bg-violet-500/10"
              : "border-amber-500/20 bg-amber-500/10"
          )}>
          <CircleAlert
            className={cn(
              "mt-0.5 h-4 w-4 flex-shrink-0",
              plugin.manifestStatus === "incompatible"
                ? "text-violet-700 dark:text-violet-400"
                : "text-amber-700 dark:text-amber-400"
            )}
          />
          <div className="space-y-1 text-xs">
            <p
              className={cn(
                "font-medium",
                plugin.manifestStatus === "incompatible"
                  ? "text-violet-700 dark:text-violet-400"
                  : "text-amber-700 dark:text-amber-400"
              )}>
              {plugin.manifestStatus === "missing-manifest"
                ? "这个文件夹还不是一个可管理的插件"
                : plugin.manifestStatus === "incompatible"
                  ? "这个插件与当前 QNote 版本不兼容"
                  : "plugin.json 解析失败"}
            </p>
            {plugin.error && (
              <p className="leading-relaxed text-muted-foreground">{plugin.error}</p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs btn-hover"
              onClick={onEditManifest}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              {plugin.manifestStatus === "missing-manifest"
                ? "生成 plugin.json"
                : plugin.manifestStatus === "incompatible"
                  ? "编辑清单"
                  : "修正清单"}
            </Button>
          </div>
        </div>
      )}

      <PluginSurfaceStage
        plugin={plugin}
        runtime={runtime}
        active={active}
        suspended={stageSuspended}
        openToken={openToken}
        reloadToken={reloadToken}
        confirmedHash={confirmedHash}
        onNeedsConfirmation={onNeedsConfirmation}
        onUrlLoaded={onUrlLoaded}
        className="flex-1"
      />

      <PluginLogConsole
        lines={logs}
        onClear={onClearLogs}
        collapsed={logCollapsed}
        onToggleCollapsed={onToggleLogCollapsed}
      />

      <Dialog open={permissionsOpen} onOpenChange={setPermissionsOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>插件权限</DialogTitle>
            <DialogDescription>{plugin.name} 在清单里声明的权限</DialogDescription>
          </DialogHeader>
          <PluginPermissionsPanel plugin={plugin} />
        </DialogContent>
      </Dialog>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>插件设置</DialogTitle>
            <DialogDescription>{plugin.name} 在清单里声明的设置项</DialogDescription>
          </DialogHeader>
          <PluginSettingsPanel plugin={plugin} />
        </DialogContent>
      </Dialog>

      <RemovePluginDialog
        open={removeOpen}
        name={plugin.name}
        path={plugin.path}
        onClose={() => setRemoveOpen(false)}
        onConfirm={() => {
          setRemoveOpen(false);
          onRemove();
        }}
      />
    </div>
  );
}
