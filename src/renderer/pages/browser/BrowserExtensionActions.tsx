import { useEffect, useState } from "react";
import type { BrowserExtensionActionInfo, BrowserTabState } from "./types";

interface BrowserExtensionActionsProps {
  tab: BrowserTabState | null;
}

export function BrowserExtensionActions({ tab }: BrowserExtensionActionsProps) {
  const [actions, setActions] = useState<BrowserExtensionActionInfo[]>([]);
  const tabWcId = tab?.webContentsId ?? 0;

  useEffect(() => {
    if (!tabWcId) {
      setActions([]);
      return;
    }
    let cancelled = false;
    const load = () => {
      window.electron
        .browserExtensionActionState(tabWcId)
        .then((list) => {
          if (!cancelled) setActions(list);
        })
        .catch(() => {
          if (!cancelled) setActions([]);
        });
    };
    load();
    const off = window.electron.onBrowserExtensionActionsUpdated(load);
    return () => {
      cancelled = true;
      off();
    };
  }, [tabWcId]);

  if (!tab || actions.length === 0) return null;

  return (
    <div className="flex items-center gap-0.5 shrink-0">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          title={action.title}
          aria-label={action.title}
          className="relative h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            void window.electron
              .browserExtensionActionActivate({
                extensionId: action.id,
                tabId: tab.webContentsId,
                anchorRect: {
                  x: rect.left,
                  y: rect.top,
                  width: rect.width,
                  height: rect.height,
                },
              })
              .catch((err) => console.error("激活扩展动作失败", err));
          }}>
          <img src={action.iconUrl} alt="" className="h-5 w-5 pointer-events-none" draggable={false} />
          {action.badgeText ? (
            <span
              className="absolute -bottom-0.5 -right-0.5 max-w-[22px] truncate rounded-sm px-1 text-[9px] leading-[13px] font-medium text-white"
              style={{ backgroundColor: action.badgeColor || "#444" }}>
              {action.badgeText}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
