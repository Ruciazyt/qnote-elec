import { dialog, ipcMain } from "electron";
import { log } from "../../core/system/log";
import { getMainWindow } from "../../core/window/mainWindow";
import {
  addBrowserExtension,
  listBrowserExtensions,
  reloadBrowserExtension,
  removeBrowserExtension,
  setBrowserExtensionEnabled,
  type BrowserExtensionItem,
} from "../../core/window/browser/browserExtensions";
import {
  activateExtensionAction,
  closeExtensionWindow,
  getExtensionActionState,
  getTabFaviconUrlById,
  type BrowserExtensionActionActivatePayload,
  type BrowserExtensionActionInfo,
} from "../../core/window/browser/browserChromeExtensions";

interface BrowserExtensionActionResult {
  success: boolean;
  canceled?: boolean;
  error?: string;
  extension?: BrowserExtensionItem;
}

function failAction(channel: string, err: unknown): BrowserExtensionActionResult {
  log.error(channel + " error:", err);
  return { success: false, error: err instanceof Error ? err.message : String(err) };
}

export function registerBrowserExtensionHandlers() {
  ipcMain.handle("browser:extension-list", async (): Promise<BrowserExtensionItem[]> => {
    try {
      return await listBrowserExtensions();
    } catch (err) {
      log.error("browser:extension-list error:", err);
      return [];
    }
  });

  ipcMain.handle("browser:extension-add", async (): Promise<BrowserExtensionActionResult> => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? null, {
      title: "选择扩展目录（包含 manifest.json）",
      properties: ["openDirectory"],
    });
    const dirPath = res.canceled ? undefined : res.filePaths[0];
    if (!dirPath) {
      return { success: false, canceled: true };
    }

    try {
      const extension = await addBrowserExtension(dirPath);
      return { success: true, extension };
    } catch (err) {
      return failAction("browser:extension-add", err);
    }
  });

  ipcMain.handle(
    "browser:extension-remove",
    async (_event, dirPath: string): Promise<BrowserExtensionActionResult> => {
      try {
        await removeBrowserExtension(String(dirPath ?? ""));
        return { success: true };
      } catch (err) {
        return failAction("browser:extension-remove", err);
      }
    }
  );

  ipcMain.handle(
    "browser:extension-set-enabled",
    async (_event, dirPath: string, enabled: boolean): Promise<BrowserExtensionActionResult> => {
      try {
        const extension = await setBrowserExtensionEnabled(String(dirPath ?? ""), !!enabled);
        return { success: true, extension };
      } catch (err) {
        return failAction("browser:extension-set-enabled", err);
      }
    }
  );

  ipcMain.handle(
    "browser:extension-reload",
    async (_event, dirPath: string): Promise<BrowserExtensionActionResult> => {
      try {
        const extension = await reloadBrowserExtension(String(dirPath ?? ""));
        return { success: true, extension };
      } catch (err) {
        return failAction("browser:extension-reload", err);
      }
    }
  );

  ipcMain.handle(
    "browser:extension-actions-state",
    (_event, tabId: number): BrowserExtensionActionInfo[] => {
      try {
        return getExtensionActionState(Number(tabId) || 0);
      } catch (err) {
        log.error("browser:extension-actions-state error:", err);
        return [];
      }
    }
  );

  ipcMain.on("browser:extension-window-close", (event) => {
    try {
      closeExtensionWindow(event.sender);
    } catch (err) {
      log.error("browser:extension-window-close error:", err);
    }
  });

  ipcMain.handle("browser:tab-favicon-url", (_event, tabId: number): string => {
    try {
      return getTabFaviconUrlById(Number(tabId));
    } catch (err) {
      log.error("browser:tab-favicon-url error:", err);
      return "";
    }
  });

  ipcMain.handle(
    "browser:extension-action-activate",
    (_event, payload: BrowserExtensionActionActivatePayload): boolean => {
      try {
        if (!payload || typeof payload.extensionId !== "string") return false;
        const rect = payload.anchorRect ?? { x: 0, y: 0, width: 0, height: 0 };
        return activateExtensionAction({
          extensionId: payload.extensionId,
          tabId: Number(payload.tabId) || -1,
          anchorRect: {
            x: Number(rect.x) || 0,
            y: Number(rect.y) || 0,
            width: Number(rect.width) || 0,
            height: Number(rect.height) || 0,
          },
        });
      } catch (err) {
        return failAction("browser:extension-action-activate", err).success;
      }
    }
  );

  log.info("浏览器扩展 IPC 处理器已注册");
}
