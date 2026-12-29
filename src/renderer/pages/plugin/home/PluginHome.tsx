import { useMemo, useState } from "react";
import { FolderPlus, Package, RefreshCw, ScrollText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PluginCard } from "@/pages/plugin/home/PluginCard";
import { PublishedPluginMarket } from "@/pages/plugin/market/PublishedPluginMarket";
import type {
  PluginCapacityInfo,
  PluginRecord,
  PluginRuntimeState,
} from "@shared/plugin/manifest/pluginTypes";
import type { CloudBackend } from "@shared/cloud/cloudTypes";

interface PluginHomeProps {
  plugins: PluginRecord[];
  runtime: Record<string, PluginRuntimeState>;
  capacity: PluginCapacityInfo | null;
  busy: boolean;
  marketOpen: boolean;
  cloudBackend: CloudBackend;
  onOpen: (pluginId: string) => void;
  onImport: () => void;
  onRefresh: () => void;
  onShowSpec: () => void;
  onToggleMarket: (open: boolean) => void;
  onMarketImported: (plugin: PluginRecord) => void;
}

export function PluginHome({
  plugins,
  runtime,
  capacity,
  busy,
  marketOpen,
  cloudBackend,
  onOpen,
  onImport,
  onRefresh,
  onShowSpec,
  onToggleMarket,
  onMarketImported,
}: PluginHomeProps) {
  const [keyword, setKeyword] = useState("");

  const visible = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return plugins;
    return plugins.filter(
      (plugin) =>
        plugin.name.toLowerCase().includes(kw) ||
        plugin.id.toLowerCase().includes(kw) ||
        plugin.path.toLowerCase().includes(kw)
    );
  }, [plugins, keyword]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex flex-shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
        <span className="text-sm font-medium text-foreground">插件</span>
        <span className="text-xs text-muted-foreground">
          {keyword.trim() ? `${visible.length} / ${plugins.length}` : plugins.length}
        </span>
        {capacity && (
          <span
            className="text-xs text-muted-foreground"
            title="同时运行的应用数量上限，按本机内存分档；超限时最久没用的那个会被休眠">
            运行 {capacity.running} / {capacity.limit}
          </span>
        )}

        <div className="flex-1" />

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs btn-hover"
          onClick={onShowSpec}>
          <ScrollText className="mr-1 h-3.5 w-3.5" />
          清单规范
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs btn-hover"
          disabled={busy}
          onClick={onRefresh}>
          <RefreshCw className={cn("mr-1 h-3.5 w-3.5", busy && "animate-spin")} />
          刷新清单
        </Button>
        <Button
          type="button"
          variant={marketOpen ? "secondary" : "ghost"}
          size="sm"
          className="h-7 px-2 text-xs btn-hover"
          aria-pressed={marketOpen}
          onClick={() => onToggleMarket(!marketOpen)}>
          <Package className="mr-1 h-3.5 w-3.5" />
          插件市场
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs btn-hover"
          onClick={onImport}>
          <FolderPlus className="mr-1 h-3.5 w-3.5" />
          导入文件夹
        </Button>
      </div>

      {marketOpen ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <PublishedPluginMarket backend={cloudBackend} onImported={onMarketImported} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {plugins.length > 0 && (
            <div className="relative mb-3 max-w-sm">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索插件"
                aria-label="搜索插件"
                className="h-7 pl-7 text-xs"
              />
            </div>
          )}

          {plugins.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <p className="text-sm text-muted-foreground">还没有导入任何插件</p>
              <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                插件 = 一个文件夹 + 一份 plugin.json 清单。清单决定它怎么启动、打开哪个页面、要哪些权限。
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-3 text-xs btn-hover"
                onClick={onImport}>
                <FolderPlus className="mr-1 h-3.5 w-3.5" />
                导入文件夹
              </Button>
            </div>
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">没有匹配的插件</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              {visible.map((plugin) => (
                <PluginCard
                  key={plugin.id}
                  plugin={plugin}
                  runtime={runtime[plugin.id]}
                  onOpen={onOpen}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
