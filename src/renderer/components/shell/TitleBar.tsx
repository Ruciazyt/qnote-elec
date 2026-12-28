import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSidebar } from "../ui/sidebar";
import { useTitleBarSlotRef } from "./titleBarSlot";
import "./titleBar.css";

const APP_NAME = "QNote";

export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false);
  const titleBarSlotRef = useTitleBarSlotRef();
  const { state: sidebarState, sidebarWidth } = useSidebar();
  const sidebarExpanded = sidebarState === "expanded";

  useEffect(() => {
    const unsubscribe = window.electron.onWindowMaximized((nextIsMaximized) => {
      setIsMaximized(nextIsMaximized);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const handleMinimize = () => {
    window.electron.minimizeWindow();
  };

  const handleMaximize = () => {
    window.electron.maximizeWindow();
  };

  const handleHide = () => {
    window.electron.minimizeWindow();
  };

  return (
    <>
      {}
      <div className="h-10 w-[calc(100%-120px)] title-drag fixed top-0 left-0 z-50 px-2 flex items-center">
        <div
          className="flex shrink-0 items-center gap-2 pr-2"
          style={sidebarExpanded ? { width: `calc(${sidebarWidth} - 8px)` } : undefined}>
          <img
            src="./icon.ico"
            alt="icon"
            className="h-5 w-5 shrink-0 translate-y-[3px] border-none outline-none select-none object-contain"
          />
          <p className="shrink-0 translate-y-[3px] truncate">{APP_NAME}</p>
        </div>
        <div ref={titleBarSlotRef} className="flex h-full min-w-0 flex-1 items-start gap-1" />
      </div>

      {}
      <div className="titlebar-window-controls h-10 w-[120px] fixed right-0 top-0 flex z-50 items-center justify-center gap-1 title-drag">
        <button
          type="button"
          className="flex h-8 w-8 translate-y-[3px] items-center justify-center rounded-lg no-drag window-btn-minimize"
          onClick={handleMinimize}
          title="最小化"
          aria-label="最小化">
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="flex h-8 w-8 translate-y-[3px] items-center justify-center rounded-lg no-drag window-btn-maximize"
          onClick={handleMaximize}
          title={isMaximized ? "还原" : "最大化"}
          aria-label={isMaximized ? "还原窗口" : "最大化窗口"}>
          {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button
          type="button"
          className="flex h-8 w-8 translate-y-[3px] items-center justify-center rounded-lg no-drag"
          onClick={handleHide}
          title="最小化"
          aria-label="最小化">
          <X className="h-4 w-4" />
        </button>
      </div>
    </>
  );
}
