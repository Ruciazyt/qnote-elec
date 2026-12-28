import { BrowserWindow, WebContentsView, session, shell, type WebContents } from "electron";
import { log } from "../../system/log";
import { parseExternalUrl } from "../../../utils/externalUrl";

export const BROWSER_SESSION_PARTITION = "persist:qnote-browser";

export const BROWSER_HOME_URL = "https://www.bing.com";

const BACKGROUND_VIEWPORT = { width: 1280, height: 800 };

export interface BrowserTabState {
  id: string;
  webContentsId: number;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface BrowserTabHooks {
  onTabCreated?: (webContents: WebContents, host: BrowserWindow) => void;
  onTabActivated?: (webContents: WebContents) => void;
  onTabRemoved?: (webContents: WebContents) => void;
  resolveNewTabUrl?: () => string | null;
}

let tabHooks: BrowserTabHooks | null = null;

export function setBrowserTabHooks(hooks: BrowserTabHooks | null) {
  tabHooks = hooks;
}

function resolveNewTabUrl(): string {
  const override = tabHooks?.resolveNewTabUrl?.();
  if (override && /^(https?:|chrome-extension:)\/\//i.test(override)) {
    return override;
  }
  return BROWSER_HOME_URL;
}

export interface BrowserState {
  tabs: BrowserTabState[];
  activeTabId: string | null;
}

interface TabEntry {
  id: string;
  view: WebContentsView;
  state: BrowserTabState;
  faviconUrl: string;
}

function findEntryByWebContents(webContents: WebContents): TabEntry | undefined {
  return entries.find((entry) => entry.view.webContents === webContents);
}

let entries: TabEntry[] = [];
let activeTabId: string | null = null;
let host: BrowserWindow | null = null;
let bounds: { x: number; y: number; width: number; height: number } | null = null;
let browserVisible = false;
let overlayBorrowCount = 0;
let seq = 0;

function isSafeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function send(channel: string, payload: unknown) {
  if (host && !host.isDestroyed()) {
    host.webContents.send(channel, payload);
  }
}

function findEntry(id: string | null): TabEntry | undefined {
  if (!id) return undefined;
  return entries.find((e) => e.id === id);
}

function emitTabsChanged() {
  send("browser:tabs-changed", getState());
}

function syncEntry(entry: TabEntry) {
  const wc = entry.view?.webContents;
  if (!wc || wc.isDestroyed()) return;

  const next: BrowserTabState = {
    id: entry.id,
    webContentsId: wc.id,
    title: wc.getTitle() || "新标签页",
    url: wc.getURL() || "",
    loading: wc.isLoading(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
  };

  const prev = entry.state;
  if (
    prev.webContentsId === next.webContentsId &&
    prev.title === next.title &&
    prev.url === next.url &&
    prev.loading === next.loading &&
    prev.canGoBack === next.canGoBack &&
    prev.canGoForward === next.canGoForward
  ) {
    return;
  }

  entry.state = next;
  send("browser:tab-updated", next);
}

function applyVisibility() {
  const surfaceAvailable = overlayBorrowCount === 0;

  for (const entry of entries) {
    const shouldShow = browserVisible && surfaceAvailable && entry.id === activeTabId;
    const wc = entry.view?.webContents;
    if (wc && !wc.isDestroyed()) {
      entry.view.setVisible(shouldShow);
      if (shouldShow && bounds) {
        entry.view.setBounds(bounds);
      } else if (!shouldShow) {
        entry.view.setBounds({ x: 0, y: 0, ...BACKGROUND_VIEWPORT });
      }
    }
  }
}

function createTab(url?: string, activate = true): TabEntry {
  if (!host || host.isDestroyed()) {
    throw new Error("主窗口不可用，无法创建浏览器标签页");
  }

  const id = `bt-${++seq}-${Date.now().toString(36)}`;
  const view = new WebContentsView({
    webPreferences: {
      session: session.fromPartition(BROWSER_SESSION_PARTITION),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });

  const entry: TabEntry = {
    id,
    view,
    faviconUrl: "",
    state: {
      id,
      webContentsId: view.webContents.id,
      title: "新标签页",
      url: "",
      loading: false,
      canGoBack: false,
      canGoForward: false,
    },
  };

  host.contentView.addChildView(view);

  const wc = view.webContents;

  wc.setBackgroundThrottling(false);

  wc.on("page-title-updated", () => syncEntry(entry));
  wc.on("page-favicon-updated", (_event, favicons) => {
    entry.faviconUrl = favicons[0] ?? "";
    syncEntry(entry);
  });
  wc.on("did-start-loading", () => syncEntry(entry));
  wc.on("did-stop-loading", () => syncEntry(entry));
  wc.on("did-navigate", () => syncEntry(entry));
  wc.on("did-navigate-in-page", () => syncEntry(entry));

  wc.on("did-fail-load", (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (errorCode === -3 || !isMainFrame) return;
    log.warn("网页加载失败", { errorCode, errorDescription, url: validatedURL });
    entry.state = { ...entry.state, loading: false, url: validatedURL || entry.state.url };
    send("browser:load-error", {
      tabId: entry.id,
      url: validatedURL,
      errorCode,
      errorDescription,
    });
  });

  wc.on("will-navigate", (event, url) => {
    if (!isSafeUrl(url)) {
      log.warn("拦截非法协议跳转", { url });
      event.preventDefault();
    }
  });

  wc.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = input.key.toLowerCase();
    const isF12 = input.key === "F12";
    const isChromeCombo = (input.control || input.meta) && input.shift && key === "i";
    const isMacCombo = input.meta && input.alt && key === "i";
    if (!isF12 && !isChromeCombo && !isMacCombo) return;
    event.preventDefault();
    toggleDevTools(entry.id);
  });

  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (isSafeUrl(url)) {
      createTab(url, disposition !== "background-tab");
    } else {
      const parsed = parseExternalUrl(url);
      if (parsed) {
        shell.openExternal(parsed.toString()).catch(() => log.warn("无法打开外部链接", { url }));
      } else {
        log.warn("已拦截不允许交给系统打开的链接", { url });
      }
    }
    return { action: "deny" };
  });

  wc.on("destroyed", () => {
    closeTab(id);
  });

  entries.push(entry);

  tabHooks?.onTabCreated?.(wc, host);

  if (activate) {
    activeTabId = id;
    tabHooks?.onTabActivated?.(wc);
  }

  const target = url && isSafeUrl(url) ? url : resolveNewTabUrl();
  wc.loadURL(target).catch((err) => log.warn("loadURL 调用失败", err));

  applyVisibility();
  emitTabsChanged();

  return entry;
}

export function closeTab(id: string): BrowserState {
  const entry = findEntry(id);
  if (!entry) return getState();

  const index = entries.findIndex((e) => e.id === id);
  entries.splice(index, 1);

  const wc = entry.view?.webContents;
  if (wc && !wc.isDestroyed()) {
    tabHooks?.onTabRemoved?.(wc);
    if (host && !host.isDestroyed()) {
      host.contentView.removeChildView(entry.view);
    }
    wc.close();
  }

  if (activeTabId === id) {
    const next = entries[index] ?? entries[index - 1];
    activeTabId = next ? next.id : null;
    const nextWc = next?.view?.webContents;
    if (nextWc && !nextWc.isDestroyed()) {
      tabHooks?.onTabActivated?.(nextWc);
    }
    if (!next && host && !host.isDestroyed()) {
      createTab();
    }
  }

  applyVisibility();
  emitTabsChanged();
  return getState();
}

export function getState(): BrowserState {
  return {
    tabs: entries.map((e) => e.state),
    activeTabId,
  };
}

export function getActiveWebContents(): WebContents | null {
  const entry = findEntry(activeTabId);
  const wc = entry?.view?.webContents;
  if (!wc || wc.isDestroyed()) return null;
  return wc;
}

export function getActiveTabId(): string | null {
  return findEntry(activeTabId) ? activeTabId : null;
}

export function attachBrowserManager(win: BrowserWindow) {
  host = win;

  if (entries.some((e) => !e.view?.webContents || e.view.webContents.isDestroyed())) {
    entries = entries.filter((e) => e.view?.webContents && !e.view.webContents.isDestroyed());
    if (!findEntry(activeTabId)) {
      activeTabId = entries.length > 0 ? entries[0].id : null;
    }
    bounds = null;
    browserVisible = false;
    overlayBorrowCount = 0;
  }
}

export function disposeBrowserManager() {
  const doomed = entries;
  entries = [];
  activeTabId = null;
  host = null;
  bounds = null;
  browserVisible = false;
  overlayBorrowCount = 0;

  for (const entry of doomed) {
    const wc = entry.view?.webContents;
    if (wc && !wc.isDestroyed()) {
      tabHooks?.onTabRemoved?.(wc);
      wc.close();
    }
  }
  log.info("浏览器 WebContentsView 已全部释放");
}

export function ensureTab(): BrowserState {
  if (entries.length === 0) {
    createTab();
  }
  return getState();
}

export function activateTab(id: string) {
  const entry = findEntry(id);
  if (!entry) return;
  if (activeTabId === id) return;
  activeTabId = id;
  if (!entry.view.webContents.isDestroyed()) {
    tabHooks?.onTabActivated?.(entry.view.webContents);
  }
  applyVisibility();
  emitTabsChanged();
}

export function openTab(url?: string) {
  createTab(url, true);
  emitTabsChanged();
}

export function reloadAllTabs() {
  for (const entry of entries) {
    const wc = entry.view?.webContents;
    if (wc && !wc.isDestroyed()) {
      wc.reload();
    }
  }
  log.info("已刷新全部浏览器标签页", { count: entries.length });
}

export function loadUrl(id: string, url: string) {
  const entry = findEntry(id);
  const wc = entry?.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  wc.loadURL(isSafeUrl(url) ? url : resolveNewTabUrl()).catch((err) =>
    log.warn("loadURL 调用失败", err)
  );
}

export function toggleDevTools(id?: string) {
  const entry = findEntry(id ?? activeTabId);
  const wc = entry?.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (wc.isDevToolsOpened()) {
    wc.closeDevTools();
    return;
  }
  wc.openDevTools({ mode: "detach" });
}

export function navigate(id: string, action: "back" | "forward" | "reload" | "stop") {
  const entry = findEntry(id);
  const wc = entry?.view?.webContents;
  if (!entry || !wc || wc.isDestroyed()) return;

  switch (action) {
    case "back":
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      break;
    case "forward":
      if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      break;
    case "reload":
      wc.reload();
      break;
    case "stop":
      wc.stop();
      break;
  }
  syncEntry(entry);
}

export function setBounds(next: { x: number; y: number; width: number; height: number }) {
  if (next.width <= 0 || next.height <= 0) return;
  bounds = next;
  applyVisibility();
}

export function setBrowserVisible(visible: boolean) {
  browserVisible = visible;
  applyVisibility();
}

export function borrowBrowserSurface(): () => void {
  overlayBorrowCount++;
  if (overlayBorrowCount === 1) {
    if (host && !host.isDestroyed()) {
      host.webContents.focus();
    }
  }
  applyVisibility();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    overlayBorrowCount = Math.max(0, overlayBorrowCount - 1);
    applyVisibility();
  };
}

export function getOverlayBorrowCount(): number {
  return overlayBorrowCount;
}

export function getBrowserHostWindow(): BrowserWindow | null {
  return host && !host.isDestroyed() ? host : null;
}

export function getTabFaviconUrl(webContents: WebContents): string {
  return findEntryByWebContents(webContents)?.faviconUrl ?? "";
}

export function createTabFromExtension(
  url?: string,
  activate = true
): { webContents: WebContents; host: BrowserWindow } {
  const entry = createTab(url, activate);
  const win = getBrowserHostWindow();
  if (!win) throw new Error("主窗口不可用");
  return { webContents: entry.view.webContents, host: win };
}

export function activateTabByWebContents(webContents: WebContents) {
  const entry = findEntryByWebContents(webContents);
  if (entry) activateTab(entry.id);
}

export function closeTabByWebContents(webContents: WebContents) {
  const entry = findEntryByWebContents(webContents);
  if (entry) closeTab(entry.id);
}

export function openExternal(url: string) {
  const parsed = parseExternalUrl(url);
  if (!parsed) {
    log.warn("已拦截不允许交给系统打开的链接", { url });
    return Promise.reject(new Error(`不允许的外部链接协议: ${url}`));
  }
  return shell.openExternal(parsed.toString()); // NOSONAR
}
