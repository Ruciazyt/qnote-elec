import { BrowserWindow, WebContentsView, protocol } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { log } from "../../system/log";
import { resolveWithin } from "../manifest/pluginPath";

export const PLUGIN_SURFACE_SCHEME = "qnote-app";

const HOST_PREFIX = "p";

export interface SurfaceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SurfaceDirResolver = (
  localId: number
) => string | null | Promise<string | null>;

export function registerPluginSurfaceScheme(): void {
  try {
    protocol.registerSchemesAsPrivileged([
      {
        scheme: PLUGIN_SURFACE_SCHEME,
        privileges: {
          standard: true,
          secure: true,
          supportFetchAPI: true,
          corsEnabled: true,
          stream: true,
        },
      },
    ]);
  } catch (err) {
    log.error("[plugin] 注册页面协议失败:", err);
  }
}

export class PluginSurface {
  private host: BrowserWindow | null = null;
  private view: WebContentsView | null = null;
  private visible = false;
  private bounds: SurfaceRect | null = null;
  private currentLocalId: number | null = null;

  attach(win: BrowserWindow): void {
    this.host = win;
    this.dispose();
  }

  initProtocol(resolveDir: SurfaceDirResolver): void {
    try {
      protocol.handle(PLUGIN_SURFACE_SCHEME, async (request) => {
        try {
          const url = new URL(request.url);
          const match = new RegExp(String.raw`^${HOST_PREFIX}(\d+)$`).exec(url.hostname);
          if (!match) {
            return new Response("无效的插件地址", { status: 400 });
          }
          const dir = await resolveDir(Number(match[1]));
          if (!dir) {
            return new Response("插件不存在", { status: 404 });
          }

          const segments = url.pathname
            .split("/")
            .filter((s) => s.length > 0)
            .map((s) => {
              try {
                return decodeURIComponent(s);
              } catch {
                return s;
              }
            });
          const relative = segments.join("/");

          let target = resolveWithin(dir, relative || "index.html");
          if (!target) {
            return new Response("非法路径", { status: 403 });
          }

          let stat: fs.Stats;
          try {
            stat = fs.statSync(target); // NOSONAR
          } catch {
            return new Response("文件不存在", { status: 404 });
          }
          if (stat.isDirectory()) {
            target = path.join(target, "index.html");
            if (!fs.existsSync(target)) {
              return new Response("目录里没有 index.html", { status: 404 });
            }
          }

          const buffer = fs.readFileSync(target);
          return new Response(buffer, {
            status: 200,
            headers: {
              "content-type": guessMimeType(target),
              "cache-control": "no-store",
            },
          });
        } catch (err) {
          log.error("[plugin] 处理页面请求失败:", err);
          return new Response("页面加载失败", { status: 500 });
        }
      });
    } catch (err) {
      log.error("[plugin] 安装页面协议处理器失败:", err);
    }
  }

  current(): number | null {
    return this.currentLocalId;
  }

  setCurrent(localId: number | null): void {
    this.currentLocalId = localId;
    if (localId === null) this.setVisible(false);
  }

  load(localId: number, url: string, display: string): boolean {
    if (!this.host || this.host.isDestroyed()) return false;
    this.currentLocalId = localId;

    if (!this.view) {
      this.view = new WebContentsView({
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          spellcheck: false,
        },
      });
      this.host.contentView.addChildView(this.view);

      const wc = this.view.webContents;
      wc.setBackgroundThrottling(false);

      wc.setWindowOpenHandler(({ url: target }) => {
        log.warn("[plugin] 拦截页面尝试打开新窗口", { url: target });
        return { action: "deny" };
      });

      wc.on("will-navigate", (event, target) => {
        const allowed =
          target.startsWith(`${PLUGIN_SURFACE_SCHEME}://`) ||
          /^https?:\/\//i.test(target);
        if (!allowed) {
          log.warn("[plugin] 拦截页面非法跳转", { url: target });
          event.preventDefault();
        }
      });
    }

    this.view.webContents
      .loadURL(url)
      .then(() => {
        this.notifyLoaded(localId, url, display);
      })
      .catch((err: unknown) => {
        if (isAbortedError(err)) {
          return;
        }
        log.warn("[plugin] 页面加载失败:", err);
        this.notifyError(localId, url, err);
      });
    this.applyVisibility();
    return true;
  }

  setVisible(next: boolean): void {
    this.visible = next;
    this.applyVisibility();
  }

  setBounds(next: SurfaceRect): void {
    if (next.width <= 0 || next.height <= 0) return;
    this.bounds = next;
    this.applyVisibility();
  }

  dispose(): void {
    if (this.view && !this.view.webContents.isDestroyed()) {
      try {
        this.host?.contentView.removeChildView(this.view);
      } catch {
      }
      this.view.webContents.close();
    }
    this.view = null;
    this.visible = false;
    this.bounds = null;
  }

  private applyVisibility(): void {
    if (!this.view || this.view.webContents.isDestroyed()) return;
    const shouldShow = this.visible && !!this.bounds;
    this.view.setVisible(shouldShow);
    if (shouldShow && this.bounds) {
      this.view.setBounds(this.bounds);
    }
  }

  private notifyLoaded(localId: number, url: string, display: string): void {
    if (!this.host || this.host.isDestroyed()) return;
    try {
      this.host.webContents.send("plugin:surface-loaded", { localId, url, display });
    } catch {
    }
  }

  private notifyError(localId: number, url: string, err: unknown): void {
    if (!this.host || this.host.isDestroyed()) return;
    try {
      this.host.webContents.send("plugin:surface-error", {
        localId,
        url,
        message: describeLoadError(err),
      });
    } catch {
    }
  }
}

function isAbortedError(err: unknown): boolean {
  return err instanceof Error && /ERR_ABORTED/i.test(err.message);
}

function describeLoadError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : (JSON.stringify(err) ?? String(err));
  const table: [RegExp, string][] = [
    [/ERR_CONNECTION_REFUSED/i, "连接被拒绝 —— 服务可能还没启动"],
    [/ERR_NAME_NOT_RESOLVED/i, "域名解析失败"],
    [/ERR_CONNECTION_TIMED_OUT/i, "连接超时"],
    [/ERR_ADDRESS_UNREACHABLE/i, "地址不可达"],
    [/ERR_FILE_NOT_FOUND/i, "文件不存在"],
    [/ERR_ACCESS_DENIED/i, "访问被拒绝"],
  ];
  for (const [pattern, text] of table) {
    if (pattern.test(raw)) return text;
  }
  return raw;
}

function guessMimeType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const map: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".cjs": "text/javascript; charset=utf-8",
    ".jsx": "text/javascript; charset=utf-8",
    ".ts": "text/plain; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".txt": "text/plain; charset=utf-8",
    ".wasm": "application/wasm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
  };
  return map[ext] ?? "application/octet-stream";
}
