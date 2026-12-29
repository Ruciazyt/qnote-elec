import { PluginHome } from "@/pages/plugin/home/PluginHome";
import { PluginSurfaceView } from "@/pages/plugin/surface/PluginSurfaceView";
import { PluginManifestDialog } from "@/pages/plugin/manifest/PluginManifestDialog";
import { PluginSpecDialog } from "@/pages/plugin/manifest/PluginSpecDialog";
import { usePluginPageState } from "@/pages/plugin/hooks/usePluginPageState";

export default function PluginsPage() {
  const page = usePluginPageState();
  const { selected, actions } = page;

  if (page.showPlaceholder) {
    return <div className="h-full" />;
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {selected ? (
        <PluginSurfaceView
          plugin={selected}
          runtime={page.selectedRuntime}
          logs={page.selectedLogs}
          active={page.isRouteActive}
          suspended={page.manifestOpen || page.specOpen}
          openToken={page.openToken}
          reloadToken={page.reloadToken}
          confirmedHash={page.confirmedHash}
          address={page.address}
          logCollapsed={page.logCollapsed}
          onToggleLogCollapsed={page.toggleLogCollapsed}
          onBack={page.backToHome}
          onStart={() => void actions.start(selected)}
          onStop={() => void actions.stop(selected)}
          onRestart={() => void actions.restart(selected)}
          onReload={page.reloadPage}
          onEditManifest={page.openManifest}
          onOpenFolder={() => void actions.openFolder(selected.path)}
          onPublish={() => void actions.publish(selected)}
          onToggleEnabled={(enabled) => void actions.toggleEnabled(selected, enabled)}
          onRemove={() => void page.removeSelected()}
          onClearLogs={() => void page.clearSelectedLogs()}
          onCopyAddress={(value) => void actions.copyAddress(value)}
          onNeedsConfirmation={(confirmation) => void actions.askConfirmation(confirmation)}
          onUrlLoaded={page.urlLoaded}
        />
      ) : (
        <PluginHome
          plugins={page.plugins}
          runtime={page.runtime}
          capacity={page.capacity}
          busy={page.busy}
          marketOpen={page.marketOpen}
          cloudBackend={page.cloudBackend}
          onOpen={page.openPlugin}
          onImport={() => void page.importFromFolder()}
          onRefresh={() => void page.refresh()}
          onShowSpec={() => page.setSpecOpen(true)}
          onToggleMarket={page.setMarketOpen}
          onMarketImported={() => void page.marketImported()}
        />
      )}

      {page.manifestTarget && (
        <PluginManifestDialog
          key={page.manifestTarget.path}
          open={page.manifestOpen}
          pluginPath={page.manifestTarget.path}
          title={page.manifestTarget.title}
          initial={page.manifestTarget.initial}
          onClose={page.closeManifest}
          onSave={page.saveManifest}
        />
      )}

      <PluginSpecDialog open={page.specOpen} onClose={() => page.setSpecOpen(false)} />
    </div>
  );
}
