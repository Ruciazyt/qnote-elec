import path from "path";
import { BrowserWindow, session, webContents, type Extension, type WebContents } from "electron";
import { ElectronChromeExtensions } from "electron-chrome-extensions";
import { log } from "../../system/log";
import { getMainWindow } from "../mainWindow";
import {
  BROWSER_SESSION_PARTITION,
  activateTabByWebContents,
  closeTabByWebContents,
  createTabFromExtension,
  getActiveWebContents,
  getTabFaviconUrl,
  setBrowserTabHooks,
} from "./browserViewManager";

interface EceRouter {
  sendEvent(targetExtensionId: string, eventName: string, ...args: unknown[]): void;
}

interface EceActionState {
  id: string;
  title?: string;
  text?: string;
  color?: string;
  iconModified?: number;
  tabs?: Record<
    string,
    { title?: string; text?: string; color?: string; iconModified?: number }
  >;
}

interface EceBrowserActionApi {
  getState?: () => { activeTabId?: number; actions?: EceActionState[] };
  activate?: (event: { type: string }, details: unknown) => void;
  onUpdate?: () => void;
}

interface EceInternals {
  ctx: { router: EceRouter };
  api: {
    tabs: { getTabDetails(tab: WebContents): unknown };
    browserAction?: EceBrowserActionApi;
  };
}

export interface BrowserExtensionActionInfo {
  id: string;
  title: string;
  iconUrl: string;
  badgeText: string;
  badgeColor: string;
}

export interface BrowserExtensionActionActivatePayload {
  extensionId: string;
  tabId: number;
  anchorRect: { x: number; y: number; width: number; height: number };
}

interface CommandDefinition {
  suggested_key?: {
    default?: string;
    windows?: string;
    mac?: string;
    linux?: string;
  };
}

interface ParsedAccelerator {
  control: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}

interface CommandBinding extends ParsedAccelerator {
  extensionId: string;
  command: string;
}

const KEY_ALIASES: Record<string, string> = {
  return: "Enter",
  enter: "Enter",
  esc: "Escape",
  escape: "Escape",
  space: " ",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  pageup: "PageUp",
  pagedown: "PageDown",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  comma: ",",
  period: ".",
  slash: "/",
  backslash: "\\",
  semicolon: ";",
  quote: "'",
  backquote: "`",
  minus: "-",
  equal: "=",
  bracketleft: "[",
  bracketright: "]",
  plus: "+",
};

let extensionsInstance: ElectronChromeExtensions | null = null;
let hooksWired = false;
const extensionWindows = new Map<number, BrowserWindow>();

export function closeExtensionWindow(sender: WebContents): boolean {
  const win = extensionWindows.get(sender.id);
  if (!win || win.isDestroyed()) return false;
  win.close();
  return true;
}

function getBrowserSession(): Electron.Session {
  return session.fromPartition(BROWSER_SESSION_PARTITION);
}

function getEceInternals(): EceInternals | null {
  return extensionsInstance as unknown as EceInternals | null;
}

function normalizeKey(key: string): string {
  if (!key) return "";
  if (key.length === 1) return key.toUpperCase();
  return KEY_ALIASES[key.toLowerCase()] ?? key;
}

function parseAccelerator(accelerator: string): ParsedAccelerator | null {
  if (!accelerator) return null;
  const parts = accelerator.split("+").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const keyToken = parts[parts.length - 1];
  const parsed: ParsedAccelerator = {
    control: false,
    shift: false,
    alt: false,
    meta: false,
    key: normalizeKey(keyToken),
  };
  for (const token of parts.slice(0, -1)) {
    switch (token.toLowerCase()) {
      case "ctrl":
      case "control":
        parsed.control = true;
        break;
      case "commandorcontrol":
      case "cmdorctrl":
        if (process.platform === "darwin") parsed.meta = true;
        else parsed.control = true;
        break;
      case "shift":
        parsed.shift = true;
        break;
      case "alt":
      case "option":
        parsed.alt = true;
        break;
      case "command":
      case "cmd":
      case "super":
      case "meta":
        parsed.meta = true;
        break;
      default:
        break;
    }
  }
  return parsed;
}

function resolveSuggestedKey(definition: CommandDefinition): string | null {
  const key = definition?.suggested_key;
  if (!key || typeof key !== "object") return null;
  if (process.platform === "darwin") return key.mac ?? key.default ?? null;
  if (process.platform === "linux") return key.linux ?? key.default ?? null;
  return key.windows ?? key.default ?? null;
}

function getCommandBindings(): CommandBinding[] {
  let extensions: Extension[];
  try {
    extensions = getBrowserSession().extensions.getAllExtensions();
  } catch {
    return [];
  }
  const bindings: CommandBinding[] = [];
  for (const extension of extensions) {
    const commands = (extension.manifest as { commands?: Record<string, CommandDefinition> }).commands;
    if (!commands || typeof commands !== "object") continue;
    for (const [command, definition] of Object.entries(commands)) {
      const accelerator = resolveSuggestedKey(definition);
      if (!accelerator) continue;
      const parsed = parseAccelerator(accelerator);
      if (!parsed) continue;
      bindings.push({ extensionId: extension.id, command, ...parsed });
    }
  }
  return bindings;
}

function dispatchCommand(binding: CommandBinding, sourceWebContents: WebContents | null) {
  const internals = getEceInternals();
  if (!internals) return;
  const target =
    sourceWebContents && !sourceWebContents.isDestroyed()
      ? sourceWebContents
      : getActiveWebContents();
  let tabDetails: unknown;
  if (target) {
    try {
      tabDetails = internals.api.tabs.getTabDetails(target);
    } catch (err) {
      log.warn("[browser-ext] 读取标签详情失败", err);
    }
  }
  try {
    if (binding.command === "_execute_action") {
      internals.ctx.router.sendEvent(binding.extensionId, "browserAction.onClicked", tabDetails);
    } else {
      internals.ctx.router.sendEvent(
        binding.extensionId,
        "commands.onCommand",
        binding.command,
        tabDetails
      );
    }
    log.info("[browser-ext] 已派发扩展命令", { command: binding.command });
  } catch (err) {
    log.warn("[browser-ext] 派发扩展命令失败", { command: binding.command, error: err });
  }
}

function handleBeforeInput(
  event: { preventDefault(): void },
  input: Electron.Input,
  sourceWebContents: WebContents | null
) {
  if (input.type !== "keyDown" || input.isAutoRepeat) return;
  const bindings = getCommandBindings();
  if (bindings.length === 0) return;
  const key = normalizeKey(input.key);
  const matched = bindings.find(
    (binding) =>
      binding.key === key &&
      binding.control === input.control &&
      binding.shift === input.shift &&
      binding.alt === input.alt &&
      binding.meta === input.meta
  );
  if (!matched) return;
  event.preventDefault();
  dispatchCommand(matched, sourceWebContents);
}

export function attachBrowserShortcutListener(win: BrowserWindow | null) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on("before-input-event", (event, input) => {
    handleBeforeInput(event, input, null);
  });
}

function registerBrowserCompatPreload(targetSession: Electron.Session) {
  try {
    const registered = targetSession
      .getPreloadScripts()
      .some((script) => script.id === "qnote-browser-compat");
    if (registered) return;
    targetSession.registerPreloadScript({
      id: "qnote-browser-compat",
      type: "frame",
      filePath: path.join(__dirname, "browserCompatPreload.js"),
    });
  } catch (err) {
    log.error("[browser-ext] 注册扩展兼容预加载脚本失败", err);
  }
}

export function notifyBrowserExtensionActionsChanged() {
  const win = getMainWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send("browser:extension-actions-updated");
  }
}

export function getTabFaviconUrlById(tabId: number): string {
  const wc = webContents.fromId(tabId);
  if (!wc || wc.isDestroyed()) return "";
  return getTabFaviconUrl(wc);
}

export function getExtensionActionState(tabId: number): BrowserExtensionActionInfo[] {
  const browserAction = getEceInternals()?.api?.browserAction;
  if (!browserAction?.getState) return [];
  try {
    const state = browserAction.getState();
    const actions = Array.isArray(state?.actions) ? state.actions : [];
    return actions.map((action) => {
      const tabInfo = action.tabs?.[String(tabId)] ?? action.tabs?.[tabId] ?? {};
      const merged = { ...action, ...tabInfo };
      const iconModified = merged.iconModified ? `&t=${merged.iconModified}` : "";
      const iconUrl = `crx://extension-icon/${action.id}/32/2?tabId=${tabId}&partition=${encodeURIComponent(BROWSER_SESSION_PARTITION)}${iconModified}`;
      return {
        id: action.id,
        title: typeof merged.title === "string" && merged.title ? merged.title : action.id,
        iconUrl,
        badgeText: typeof merged.text === "string" ? merged.text : "",
        badgeColor: typeof merged.color === "string" ? merged.color : "",
      };
    });
  } catch (err) {
    log.warn("[browser-ext] 读取扩展动作状态失败", err);
    return [];
  }
}

export function activateExtensionAction(payload: BrowserExtensionActionActivatePayload): boolean {
  const browserAction = getEceInternals()?.api?.browserAction;
  if (!browserAction?.activate) return false;
  try {
    browserAction.activate(
      { type: "frame" },
      {
        eventType: "click",
        extensionId: payload.extensionId,
        tabId: payload.tabId,
        anchorRect: payload.anchorRect,
        alignment: "bottom right",
      }
    );
    return true;
  } catch (err) {
    log.warn("[browser-ext] 激活扩展动作失败", err);
    return false;
  }
}

async function createExtensionWindow(details: chrome.windows.CreateData): Promise<BrowserWindow> {
  const width = typeof details.width === "number" ? details.width : 400;
  const height = typeof details.height === "number" ? details.height : 520;
  const win = new BrowserWindow({
    width,
    height,
    minWidth: 320,
    minHeight: 360,
    show: true,
    center: true,
    autoHideMenuBar: true,
    webPreferences: {
      session: getBrowserSession(),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  const webContentsId = win.webContents.id;
  extensionWindows.set(webContentsId, win);
  win.once("closed", () => extensionWindows.delete(webContentsId));
  const url = Array.isArray(details.url) ? details.url[0] : details.url;
  if (typeof url === "string" && /^chrome-extension:\/\//i.test(url)) {
    win.loadURL(url).catch((err) => log.warn("[browser-ext] 扩展窗口加载失败", err));
  }
  if (details.focused !== false) {
    win.focus();
  }
  return win;
}

function wireTabHooks(instance: ElectronChromeExtensions) {
  if (hooksWired) return;
  hooksWired = true;

  try {
    instance.on("url-overrides-updated", (overrides: Record<string, string>) => {
      log.info("[browser-ext] 新标签页覆盖已更新", overrides);
    });
  } catch (err) {
    log.warn("[browser-ext] 监听 URL 覆盖事件失败", err);
  }

  try {
    const sessionExtensions = getBrowserSession().extensions;
    sessionExtensions.on("extension-loaded", () => {
      const browserAction = (instance as unknown as EceInternals).api?.browserAction;
      browserAction?.onUpdate?.();
      notifyBrowserExtensionActionsChanged();
    });
    sessionExtensions.on("extension-unloaded", (_event, extension) => {
      const overrides = instance.getURLOverrides();
      const prefix = `chrome-extension://${extension.id}/`;
      for (const key of Object.keys(overrides)) {
        if (overrides[key]?.startsWith(prefix)) {
          delete overrides[key];
        }
      }
      notifyBrowserExtensionActionsChanged();
    });
  } catch (err) {
    log.warn("[browser-ext] 监听扩展卸载事件失败", err);
  }

  setBrowserTabHooks({
    onTabCreated: (webContents, host) => {
      instance.addTab(webContents, host);
      webContents.on("before-input-event", (event, input) => {
        handleBeforeInput(event, input, webContents);
      });
      notifyBrowserExtensionActionsChanged();
    },
    onTabActivated: (webContents) => {
      instance.selectTab(webContents);
      notifyBrowserExtensionActionsChanged();
    },
    onTabRemoved: (webContents) => {
      instance.removeTab(webContents);
      notifyBrowserExtensionActionsChanged();
    },
    resolveNewTabUrl: () => {
      const newtab = instance.getURLOverrides().newtab;
      return typeof newtab === "string" && newtab ? newtab : null;
    },
  });
}

export function initBrowserChromeExtensions(): void {
  const browserSession = getBrowserSession();
  try {
    registerBrowserCompatPreload(browserSession);
    const existing = ElectronChromeExtensions.fromSession(browserSession);
    if (existing) {
      extensionsInstance = existing;
    } else {
      extensionsInstance = new ElectronChromeExtensions({
        session: browserSession,
        createTab: async (details) => {
          const { webContents, host } = createTabFromExtension(
            details.url,
            details.active !== false
          );
          return [webContents, host];
        },
        selectTab: (tab) => {
          activateTabByWebContents(tab);
        },
        removeTab: (tab) => {
          closeTabByWebContents(tab);
        },
        createWindow: (details) => createExtensionWindow(details),
        removeWindow: (win) => {
          if (!win.isDestroyed()) win.close();
        },
        assignTabDetails: (details, tab) => {
          const favicon = getTabFaviconUrl(tab);
          if (favicon) details.favIconUrl = favicon;
        },
      });
    }
    wireTabHooks(extensionsInstance);
    ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);
    ElectronChromeExtensions.handleCRXProtocol(browserSession);
    log.info("[browser-ext] ElectronChromeExtensions 已初始化");
  } catch (err) {
    log.error("[browser-ext] ElectronChromeExtensions 初始化失败", err);
  }
}
