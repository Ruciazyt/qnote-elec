(() => {
  const { contextBridge, ipcRenderer } = require("electron");

  if (!location.href.startsWith("chrome-extension://")) return;

  contextBridge.exposeInMainWorld("qnoteExtensionBridge", {
    getBookmarksTree: () => ipcRenderer.invoke("browser:bookmarks-tree"),
    getFaviconUrl: (tabId: number) => ipcRenderer.invoke("browser:tab-favicon-url", tabId),
    closeSelf: () => ipcRenderer.send("browser:extension-window-close"),
  });

  if ("executeInMainWorld" in contextBridge) {
    contextBridge.executeInMainWorld({
      func: () => {
        const chromeObj = (globalThis as any).chrome;
        if (!chromeObj) return;
        const bridge = (globalThis as any).qnoteExtensionBridge;
        if (!bridge) return;
        if (!chromeObj.bookmarks) {
          const bookmarks = {
            getTree(callback?: (nodes: unknown[]) => void) {
              const promise = bridge.getBookmarksTree();
              if (typeof callback === "function") {
                promise.then((tree: unknown[]) => callback(tree));
                return undefined;
              }
              return promise;
            },
          };
          try {
            Object.defineProperty(chromeObj, "bookmarks", {
              value: bookmarks,
              enumerable: true,
              configurable: true,
            });
          } catch {
            chromeObj.bookmarks = bookmarks;
          }
        }
        if (!chromeObj.favicons) {
          const favicons = {
            getFaviconUrl(tabId: number, callback?: (url: string | null) => void) {
              const promise = bridge.getFaviconUrl(tabId).then((url: string) => url || null);
              if (typeof callback === "function") {
                promise.then((url: string | null) => callback(url));
                return undefined;
              }
              return promise;
            },
          };
          try {
            Object.defineProperty(chromeObj, "favicons", {
              value: favicons,
              enumerable: true,
              configurable: true,
            });
          } catch {
            chromeObj.favicons = favicons;
          }
        }
        try {
          const originalClose = (globalThis as any).close?.bind(globalThis);
          (globalThis as any).close = () => {
            try {
              bridge.closeSelf();
            } catch {
              void 0;
            }
            try {
              if (typeof originalClose === "function") originalClose();
            } catch {
              void 0;
            }
          };
        } catch {
          void 0;
        }
        delete (globalThis as any).qnoteExtensionBridge;
      },
    });
  }
})();
