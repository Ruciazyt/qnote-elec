import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Loader2, Puzzle, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useBrowserSurface } from "@/hooks/browser/useBrowserSurface";
import { useToast } from "@/hooks/ui/use-toast";
import type { BrowserExtensionActionResult, BrowserExtensionItem } from "./types";

function useBrowserExtensions(open: boolean) {
  const { toast } = useToast();
  const [items, setItems] = useState<BrowserExtensionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await window.electron.browserExtensionList());
    } catch (err) {
      console.error("读取浏览器扩展失败", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  const run = useCallback(
    async (
      key: string,
      action: () => Promise<BrowserExtensionActionResult>,
      failureTitle: string,
      successTitle?: string
    ) => {
      setBusyKey(key);
      try {
        const res = await action();
        if (!res.success) {
          toast({
            title: failureTitle,
            description: res.error ?? "未知错误",
            variant: "destructive",
          });
          return;
        }
        await reload();
        if (successTitle) toast({ title: successTitle });
      } catch (err) {
        console.error(failureTitle, err);
        toast({
          title: failureTitle,
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      } finally {
        setBusyKey(null);
      }
    },
    [reload, toast]
  );

  const add = useCallback(async () => {
    setBusyKey("__add__");
    try {
      const res = await window.electron.browserExtensionAdd();
      if (!res.success) {
        if (!res.canceled) {
          toast({
            title: "添加扩展失败",
            description: res.error ?? "未知错误",
            variant: "destructive",
          });
        }
        return;
      }
      await reload();
      const ext = res.extension;
      toast({
        title: "已添加扩展",
        description: ext ? `${ext.name}${ext.version ? ` v${ext.version}` : ""}` : undefined,
      });
    } catch (err) {
      console.error("添加扩展失败", err);
      toast({
        title: "添加扩展失败",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  }, [reload, toast]);

  const toggle = useCallback(
    (item: BrowserExtensionItem, enabled: boolean) =>
      run(
        `toggle:${item.path}`,
        () => window.electron.browserExtensionSetEnabled(item.path, enabled),
        enabled ? "启用扩展失败" : "停用扩展失败"
      ),
    [run]
  );

  const reloadOne = useCallback(
    (item: BrowserExtensionItem) =>
      run(
        `reload:${item.path}`,
        () => window.electron.browserExtensionReload(item.path),
        "重新加载扩展失败",
        "扩展已重新加载"
      ),
    [run]
  );

  const remove = useCallback(
    (item: BrowserExtensionItem) =>
      run(
        `remove:${item.path}`,
        () => window.electron.browserExtensionRemove(item.path),
        "移除扩展失败"
      ),
    [run]
  );

  return { items, loading, busyKey, add, toggle, reloadOne, remove };
}

export function BrowserExtensionsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title="扩展管理"
        aria-label="扩展管理"
        onClick={() => setOpen(true)}>
        <Puzzle className="h-4 w-4" />
      </Button>
      <BrowserExtensionsDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export function BrowserExtensionsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { items, loading, busyKey, add, toggle, reloadOne, remove } = useBrowserExtensions(open);
  const { borrow, release } = useBrowserSurface();

  useEffect(() => {
    if (open) {
      void borrow();
    } else {
      void release();
    }
  }, [open, borrow, release]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl modal-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Puzzle className="h-5 w-5" />
            浏览器扩展
          </DialogTitle>
          <DialogDescription>
            仅支持加载本地已解压的 Chrome 扩展（目录内含 manifest.json），不支持 .crx
            与在线商店安装；部分扩展 API 在 Electron 中不可用。启用或重新加载后刷新网页生效。
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">
            扩展可读取和修改网页数据，请只加载可信来源。
          </p>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1.5 text-xs"
            disabled={busyKey === "__add__"}
            onClick={() => void add()}>
            {busyKey === "__add__" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderOpen className="h-3.5 w-3.5" />
            )}
            添加扩展目录
          </Button>
        </div>

        <div className="max-h-[320px] divide-y divide-border/60 overflow-y-auto rounded-md border border-border/60">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              加载中...
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-muted-foreground">
              <Puzzle className="h-5 w-5 text-muted-foreground/40" />
              还没有添加扩展
            </div>
          ) : (
            items.map((item) => {
              const busy =
                busyKey === `toggle:${item.path}` ||
                busyKey === `reload:${item.path}` ||
                busyKey === `remove:${item.path}`;
              const failed = item.enabled && !item.loaded;
              return (
                <div key={item.path} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {item.name}
                      </span>
                      {item.version ? (
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          v{item.version}
                        </span>
                      ) : null}
                      {failed ? (
                        <span className="shrink-0 rounded-sm bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive">
                          加载失败
                        </span>
                      ) : null}
                    </div>
                    <div
                      className="mt-0.5 truncate text-[10px] text-muted-foreground"
                      title={item.path}>
                      {item.path}
                    </div>
                    {failed && item.error ? (
                      <div className="mt-1 break-words text-[10px] text-destructive">
                        {item.error}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Switch
                      checked={item.enabled}
                      disabled={busy}
                      onCheckedChange={(checked) => void toggle(item, checked)}
                      aria-label={`${item.enabled ? "停用" : "启用"} ${item.name}`}
                      className="mr-1"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={busy || !item.enabled}
                      title="重新加载"
                      aria-label={`重新加载 ${item.name}`}
                      onClick={() => void reloadOne(item)}>
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      disabled={busy}
                      title="移除扩展"
                      aria-label={`移除 ${item.name}`}
                      onClick={() => void remove(item)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
