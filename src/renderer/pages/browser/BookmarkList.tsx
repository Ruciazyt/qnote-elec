import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Trash2, Loader2, Library, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/ui/use-toast";
import type { BookmarkRow } from "./types";

export function isBookmarkable(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

function prettyHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function bookmarkLabel(item: BookmarkRow): string {
  const title = item.title?.trim();
  if (title && !/^https?:\/\//i.test(title)) return title;
  return prettyHost(item.url);
}

function useBookmarkImport(onImported: () => Promise<void>) {
  const { toast } = useToast();
  const [importing, setImporting] = useState(false);

  const startImport = async () => {
    setImporting(true);
    try {
      const res = await window.electron.browserBookmarkImport();
      if (!res.success) {
        if (!res.canceled) {
          toast({
            title: "导入书签失败",
            description: res.error ?? "未知错误",
            variant: "destructive",
          });
        }
        return;
      }
      await onImported();
      const imported = res.imported ?? 0;
      const skipped = res.skipped ?? 0;
      toast({
        title: imported > 0 ? `已导入 ${imported} 条书签` : "没有可导入的新书签",
        description: skipped > 0 ? `跳过 ${skipped} 条重复或无效记录` : undefined,
      });
    } catch (err) {
      console.error("导入书签失败", err);
      toast({
        title: "导入书签失败",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  return { importing, startImport };
}

export function BookmarkList({
  onNavigate,
  onListChanged,
}: {
  onNavigate: (url: string) => void;
  onListChanged: () => void;
}) {
  const [items, setItems] = useState<BookmarkRow[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setItems(await window.electron.browserBookmarkList());
    } catch (err) {
      console.error("读取书签失败", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { importing, startImport } = useBookmarkImport(async () => {
    await load();
    onListChanged();
  });

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return items;
    return items.filter(
      (item) =>
        (item.title ?? "").toLowerCase().includes(kw) || item.url.toLowerCase().includes(kw)
    );
  }, [items, keyword]);

  const handleDelete = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    await window.electron.browserBookmarkDelete(id);
    await load();
    onListChanged();
  };

  const handleOpenExternal = async (url: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await window.electron.openExternal(url);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-3 py-2 border-b border-border/60 flex-shrink-0 flex items-center gap-1.5">
        <Input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="搜索收藏"
          spellCheck={false}
          className="h-7 text-xs"
        />
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          disabled={importing}
          title="导入书签（Chrome / Edge 的 Bookmarks 文件或导出的 HTML）"
          aria-label="导入书签"
          onClick={() => void startImport()}>
          {importing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-[11px] text-muted-foreground/70">
            <Loader2 className="h-3 w-3 animate-spin" />
            加载中...
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Library className="h-5 w-5 text-muted-foreground/30" />
            <p className="text-[11px] text-muted-foreground/70">
              {keyword.trim() ? "没有匹配的收藏" : "还没有收藏"}
            </p>
            {!keyword.trim() && (
              <p className="text-[10px] text-muted-foreground/50">点工具栏的星标收藏当前页</p>
            )}
          </div>
        ) : (
          filtered.map((item) => {
            const label = bookmarkLabel(item);
            const hasTitle = label !== prettyHost(item.url);
            return (
              <div
                key={item.id}
                onClick={() => onNavigate(item.url)}
                role="button"
                tabIndex={0}
                aria-label={`打开 ${label}`}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onNavigate(item.url);
                  }
                }}
                title={item.url}
                className="group flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-accent/50 transition-colors">
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium truncate text-foreground/90">
                    {label}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate">
                    {hasTitle ? prettyHost(item.url) : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleOpenExternal(item.url, e)}
                  aria-label="用系统浏览器打开"
                  title="用系统浏览器打开"
                  className="shrink-0 rounded-sm p-1 text-muted-foreground/0 group-hover:text-muted-foreground/70 focus-visible:text-muted-foreground hover:!text-foreground hover:bg-foreground/10 transition-all">
                  <ExternalLink className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => handleDelete(item.id, e)}
                  aria-label="删除收藏"
                  title="删除收藏"
                  className="shrink-0 rounded-sm p-1 text-muted-foreground/0 group-hover:text-muted-foreground/70 focus-visible:text-muted-foreground hover:!text-destructive hover:bg-foreground/10 transition-all">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function useBookmarkState(url: string | undefined, title?: string | null) {
  const [saved, setSaved] = useState(false);

  const refresh = useCallback(async () => {
    if (!url || !isBookmarkable(url)) {
      setSaved(false);
      return;
    }
    try {
      setSaved(await window.electron.browserBookmarkIsSaved(url));
    } catch (err) {
      console.error("查询收藏状态失败", err);
    }
  }, [url]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = useCallback(async () => {
    if (!url || !isBookmarkable(url)) return false;
    if (saved) {
      const res = await window.electron.browserBookmarkRemove(url);
      if (!res.success) {
        throw new Error(res.error ?? "取消收藏失败");
      }
      setSaved(false);
      return false;
    }
    const cleanTitle = title?.trim();
    const res = await window.electron.browserBookmarkAdd(url, cleanTitle || undefined);
    if (!res.success) {
      throw new Error(res.error ?? "收藏失败");
    }
    setSaved(true);
    return true;
  }, [url, title, saved]);

  return { saved, toggle, refresh };
}
