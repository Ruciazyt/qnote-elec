import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Knex } from "knex";
import { log } from "../../system/log";
import {
  buildPluginCommandLine,
  satisfiesRange,
} from "../../../../shared/plugin/manifest/pluginManifest";
import { parsePluginPreview } from "../../../../shared/plugin/manifest/pluginPreview";
import {
  checkPluginDependencies,
  formatDependencyIssues,
} from "../dependencies/pluginDependencies";
import { analyzeCommand } from "../permissions/nativePlugin";
import { checkCapability, grantKeyForRequest } from "../permissions/capabilities";
import { isGrantActive } from "../permissions/pluginGrants";
import { envGrantKey } from "../../../../shared/plugin/permissions/pluginCapabilities";
import { resolveWithin } from "../manifest/pluginPath";
import type { PluginCatalog } from "../catalog/pluginCatalog";
import type { PluginCommandRegistry } from "./commandRegistry";
import { allocatePort } from "./portAllocator";
import { READY_TIMEOUT_MS, waitForPort } from "./readiness";
import {
  deviceCapacity,
  IDLE_CHECK_INTERVAL_MS,
  IDLE_SLEEP_MS,
  isIdle,
  pickHibernateCandidate,
} from "./capacity";
import type {
  PluginCapacityInfo,
  PluginCommandEntry,
  PluginLogLine,
  PluginLogStream,
  PluginManifest,
  PluginRecord,
  PluginRunState,
  PluginRuntimeState,
  PluginStartResult,
  StartConfirmation,
} from "../../../../shared/plugin/manifest/pluginTypes";

const LOG_BUFFER_LIMIT = 400;
const SDK_HANDSHAKE_MS = 5000;
const SDK_CALL_MS = 5000;
const EXIT_WAIT_MS = 5000;

const PLUGIN_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "LANG",
  "LC_ALL",
  "TZ",
  "SHELL",
  "DISPLAY",
  "XDG_RUNTIME_DIR",
];

function hostEnvForPlugin(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of PLUGIN_ENV_ALLOWLIST) {
    const value = process.env[key];
    if (typeof value === "string") env[key] = value;
  }
  return env;
}

function taskkillPath(): string {
  const root = process.env.SystemRoot || process.env.windir || "C:\\Windows";
  return path.join(root, "System32", "taskkill.exe");
}

export interface PluginRpc {
  readonly endpoint: string;
  ensureStarted(): Promise<void>;
  createSession(pluginId: string, manifest: PluginManifest): { token: string };
  destroySession(pluginId: string): void;
  isConnected(pluginId: string): boolean;
  waitForCallback(pluginId: string, timeoutMs: number): Promise<boolean>;
  callPlugin(
    pluginId: string,
    method: string,
    params?: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<unknown>;
  dispose(): Promise<void>;
}

export interface PluginRuntimeSink {
  onStateChanged(state: PluginRuntimeState): void;
  onLog(line: PluginLogLine): void;
  onNotify(pluginId: string, level: string, message: string): void;
}

export interface PluginRuntimeDeps {
  DB: Knex;
  catalog: PluginCatalog;
  commands: PluginCommandRegistry;
  rpc: PluginRpc;
  capacity?: number;
}

interface RuntimeEntry {
  child: ChildProcess;
  state: PluginRuntimeState;
  stopping: boolean;
  sleeping: boolean;
  alive: boolean;
  lastUsedAt: number;
  probePort: number | null;
  abort: AbortController;
  settleWaiters: Array<(state: PluginRuntimeState) => void>;
  exitWaiters: Array<() => void>;
}

class LineSplitter {
  private buffer = "";

  constructor(
    private readonly pluginId: string,
    private readonly stream: PluginLogStream,
    private readonly emit: (line: PluginLogLine) => void
  ) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let index = this.buffer.indexOf("\n");
    while (index !== -1) {
      const text = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      if (text.length > 0) this.emitLine(text);
      index = this.buffer.indexOf("\n");
    }
  }

  flush(): void {
    const text = this.buffer.replace(/\r$/, "");
    this.buffer = "";
    if (text.length > 0) this.emitLine(text);
  }

  private emitLine(text: string): void {
    this.emit({
      pluginId: this.pluginId,
      stream: this.stream,
      text,
      at: Date.now(),
    });
  }
}

export class PluginRuntime {
  private sink: PluginRuntimeSink | null = null;
  private readonly entries = new Map<string, RuntimeEntry>();
  private readonly logs = new Map<string, PluginLogLine[]>();
  private readonly capacityLimit: number;
  private protectedId: string | null = null;
  private readonly idleTimer: NodeJS.Timeout;

  constructor(private readonly deps: PluginRuntimeDeps) {
    this.capacityLimit = deps.capacity ?? deviceCapacity();
    this.idleTimer = setInterval(() => {
      void this.hibernateIdle();
    }, IDLE_CHECK_INTERVAL_MS);
    this.idleTimer.unref();
  }

  setSink(sink: PluginRuntimeSink): void {
    this.sink = sink;
  }

  states(): PluginRuntimeState[] {
    return [...this.entries.values()].map((entry) => ({ ...entry.state }));
  }

  stateOf(pluginId: string): PluginRuntimeState | null {
    const entry = this.entries.get(pluginId);
    return entry ? { ...entry.state } : null;
  }

  capacityInfo(): PluginCapacityInfo {
    return { limit: this.capacityLimit, running: this.runningEntries().length };
  }

  getLogs(pluginId: string): PluginLogLine[] {
    return [...(this.logs.get(pluginId) ?? [])];
  }

  clearLogs(pluginId: string): void {
    this.logs.set(pluginId, []);
  }

  listCommands(): PluginCommandEntry[] {
    return this.deps.commands.list();
  }

  async executeCommand(command: string): Promise<unknown> {
    const entry = this.deps.commands.ownerOf(command);
    if (!entry) throw new Error(`没有这个命令：${command}`);
    this.touch(entry.pluginId);
    return await this.deps.rpc.callPlugin(entry.pluginId, "qnote.command.invoke", {
      command,
    });
  }

  notifyPlugin(pluginId: string, level: string, message: string): void {
    this.sink?.onNotify(pluginId, level, message);
  }

  logFromPlugin(pluginId: string, level: string, message: string): void {
    const stream: PluginLogStream = level === "error" ? "stderr" : "stdout";
    this.pushLog({ pluginId, stream, text: message, at: Date.now() });
  }

  setProtected(pluginId: string | null): void {
    this.protectedId = pluginId;
  }

  touch(pluginId: string): void {
    const entry = this.entries.get(pluginId);
    if (entry) entry.lastUsedAt = Date.now();
  }

  async checkStartConfirmation(
    pluginId: string
  ): Promise<StartConfirmation | null> {
    const plugin = await this.deps.catalog.get(pluginId);
    if (!plugin || plugin.origin !== "market") return null;

    const snapshot = await this.deps.catalog.readManifestSnapshot(pluginId);
    if (!snapshot?.manifest || !snapshot.hash) return null;

    if ((plugin.confirmedManifestHash ?? "") === snapshot.hash) return null;
    return this.buildStartConfirmation(plugin, snapshot.manifest, snapshot.hash);
  }

  async confirmStart(pluginId: string, manifestHash: string): Promise<boolean> {
    if (!manifestHash) return false;
    const plugin = await this.deps.catalog.get(pluginId);
    if (!plugin) return false;

    const current = this.deps.catalog.manifestHashOf(plugin.path);
    if (manifestHash !== current) return false;

    await this.deps.catalog.persistConfirmedManifestHash(pluginId, current);
    return true;
  }

  async start(
    pluginId: string,
    confirmedManifestHash?: string
  ): Promise<PluginStartResult> {
    try {
      const existing = this.entries.get(pluginId);
      if (existing?.alive) {
        if (existing.state.state === "ready" || existing.state.state === "starting") {
          return { ok: false, error: "这个插件已经在运行了" };
        }
        await this.stop(pluginId);
        await this.waitForExit(pluginId, EXIT_WAIT_MS);
      }

      const { DB, catalog, rpc, commands } = this.deps;
      const plugin = await catalog.get(pluginId);
      if (!plugin) return { ok: false, error: "插件不存在" };
      if (!plugin.enabled) return { ok: false, error: "这个插件已被禁用" };
      if (plugin.manifestStatus === "incompatible") {
        return { ok: false, error: plugin.error ?? "这个插件与当前 QNote 版本不兼容" };
      }
      if (plugin.manifestStatus !== "ready") {
        return { ok: false, error: plugin.error ?? "这个插件尚未配置好" };
      }

      const snapshot = await catalog.readManifestSnapshot(pluginId);
      if (!snapshot?.manifest) return { ok: false, error: "读取清单失败" };
      const manifest = snapshot.manifest;
      const manifestHash = snapshot.hash;
      if (!manifest.runtime.command) {
        return { ok: false, error: "清单里没有 command，无法启动" };
      }
      if (!satisfiesRange(catalog.getHostVersion(), manifest.engines.qnote)) {
        return { ok: false, error: "这个插件与当前 QNote 版本不兼容" };
      }

      const decision = checkCapability(manifest.capabilities, { kind: "spawn" });
      if (!decision.allowed) {
        return { ok: false, error: decision.reason };
      }

      const spawnGranted = await isGrantActive(
        DB,
        pluginId,
        grantKeyForRequest({ kind: "spawn" })
      );
      if (!spawnGranted) {
        return { ok: false, error: "这个插件的「启动子进程」权限已被撤销" };
      }

      const dependencyCheck = await this.checkDependencies(
        manifest.extensionDependencies
      );
      if (!dependencyCheck.ok) {
        return { ok: false, error: dependencyCheck.error };
      }

      const cwd = resolveWithin(plugin.path, manifest.runtime.cwd || ".");
      if (!cwd) return { ok: false, error: "cwd 指向了插件目录之外" };
      if (!fs.existsSync(cwd)) return { ok: false, error: "工作目录不存在" };

      if (plugin.origin === "market") {
        const confirmedHash = (plugin.confirmedManifestHash ?? "").trim();
        if (confirmedHash !== manifestHash) {
          const userHash = (confirmedManifestHash ?? "").trim();
          if (!userHash || userHash !== manifestHash) {
            return {
              ok: false,
              needsConfirmation: this.buildStartConfirmation(
                plugin,
                manifest,
                manifestHash
              ),
            };
          }
          await catalog.persistConfirmedManifestHash(pluginId, manifestHash);
        }
      }

      const capacity = await this.ensureCapacity(pluginId);
      if (!capacity.ok) return { ok: false, error: capacity.error };

      const spec = parsePluginPreview(manifest.runtime.preview);
      let port: number | null = spec?.type === "port" ? spec.port : null;
      if (spec?.type === "host-port") {
        port = await allocatePort(pluginId, {
          remembered: plugin.assignedPort,
          taken: this.assignedPorts(),
        });
        if (port === null) {
          return { ok: false, error: "宿主找不到空闲端口给这个插件" };
        }
        await catalog.setAssignedPort(pluginId, port);
      }

      const commandLine = buildPluginCommandLine(manifest.runtime);

      await rpc.ensureStarted();
      const session = rpc.createSession(pluginId, manifest);
      commands.registerStatic(pluginId, manifest.contributes?.commands ?? []);

      const declaredEnv = new Set(manifest.capabilities?.process?.env ?? []);
      const envGranted =
        declaredEnv.size > 0 &&
        (await isGrantActive(DB, pluginId, envGrantKey()));
      const manifestEnv: Record<string, string> = {};
      if (envGranted) {
        for (const [key, value] of Object.entries(manifest.runtime.env ?? {})) {
          if (!declaredEnv.has(key)) continue;
          manifestEnv[key] = value;
        }
      }

      const env: Record<string, string> = {
        ...hostEnvForPlugin(),
        ...manifestEnv,
        QNOTE_PLUGIN_RPC: rpc.endpoint,
        QNOTE_PLUGIN_TOKEN: session.token,
        QNOTE_PLUGIN_ID: manifest.id,
        QNOTE_PLUGIN_VERSION: manifest.version,
      };
      if (spec?.type === "host-port" && port !== null) {
        env.QNOTE_PORT = String(port);
        env.QNOTE_HOST = "127.0.0.1";
      }

      // eslint-disable-next-line sonarjs/os-command -- command 取自插件自己的 plugin.json，市场来源另有风险分析与启动确认
      const child = spawn(commandLine, { // NOSONAR
        cwd,
        env,
        shell: true,
        windowsHide: true,
        detached: process.platform !== "win32",
      });

      const entry: RuntimeEntry = {
        child,
        state: {
          pluginId,
          state: "starting",
          pid: child.pid,
          port: port ?? undefined,
          startedAt: Date.now(),
        },
        stopping: false,
        sleeping: false,
        alive: true,
        lastUsedAt: Date.now(),
        probePort: port,
        abort: new AbortController(),
        settleWaiters: [],
        exitWaiters: [],
      };
      this.entries.set(pluginId, entry);

      const stdout = new LineSplitter(pluginId, "stdout", (line) => this.pushLog(line));
      const stderr = new LineSplitter(pluginId, "stderr", (line) => this.pushLog(line));

      child.stdout?.setEncoding("utf-8");
      child.stderr?.setEncoding("utf-8");
      child.stdout?.on("data", (chunk: string) => {
        stdout.push(chunk);
      });
      child.stderr?.on("data", (chunk: string) => {
        stderr.push(chunk);
      });

      child.on("error", (err) => {
        stdout.flush();
        stderr.flush();
        if (this.entries.get(pluginId) !== entry) return;
        this.deps.rpc.destroySession(pluginId);
        this.deps.commands.clearDynamic(pluginId);
        this.markExited(entry);
        this.setState(entry, "failed", {
          error: err.message,
          endedAt: Date.now(),
        });
        this.pushLog({
          pluginId,
          stream: "system",
          text: `启动失败：${err.message}`,
          at: Date.now(),
        });
      });

      child.on("close", (code, signal) => {
        stdout.flush();
        stderr.flush();
        if (this.entries.get(pluginId) !== entry) return;
        const reason = signal ? `被信号 ${signal} 终止` : `退出码 ${code ?? 0}`;
        const abnormal =
          !entry.stopping && (signal !== null || (code ?? 0) !== 0);
        const alreadyFailed = entry.state.state === "failed";
        this.markExited(entry);
        this.setState(
          entry,
          entry.sleeping ? "sleeping" : abnormal || alreadyFailed ? "failed" : "stopped",
          {
            exitCode: code ?? undefined,
            endedAt: Date.now(),
            error:
              entry.state.error ??
              (abnormal ? `进程异常结束（${reason}）` : undefined),
          }
        );
        this.pushLog({
          pluginId,
          stream: "system",
          text: abnormal
            ? `进程异常结束（${reason}）`
            : `进程已结束（${reason}）`,
          at: Date.now(),
        });
      });

      this.pushLog({
        pluginId,
        stream: "system",
        text: `已启动：${commandLine}`,
        at: Date.now(),
      });
      this.sink?.onStateChanged({ ...entry.state });
      void this.activate(pluginId, entry);

      return { ok: true, state: { ...entry.state } };
    } catch (err) {
      log.error("[plugin] 启动插件失败:", err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async ensureReady(
    pluginId: string,
    confirmedManifestHash?: string
  ): Promise<PluginStartResult> {
    const plugin = await this.deps.catalog.get(pluginId);
    if (!plugin) return { ok: false, error: "插件不存在" };
    if (!plugin.command) return { ok: true };

    const existing = this.entries.get(pluginId);
    if (!existing?.alive || existing.state.state === "failed" || existing.state.state === "stopping") {
      const started = await this.start(pluginId, confirmedManifestHash);
      if (!started.ok) return started;
    }

    const entry = this.entries.get(pluginId);
    if (!entry) return { ok: false, error: "插件没有启动成功" };

    const settled = await this.waitForSettle(
      entry,
      READY_TIMEOUT_MS + SDK_HANDSHAKE_MS + SDK_CALL_MS + 2000
    );
    if (settled.state === "ready") return { ok: true, state: settled };
    return {
      ok: false,
      error: settled.error ?? "插件没有启动成功",
      state: settled,
    };
  }

  async stop(pluginId: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const entry = this.entries.get(pluginId);
      if (!entry || !entry.alive) {
        this.deps.rpc.destroySession(pluginId);
        this.deps.commands.clearDynamic(pluginId);
        if (entry && entry.state.state !== "stopped" && entry.state.state !== "sleeping") {
          this.setState(entry, entry.sleeping ? "sleeping" : "stopped", {
            endedAt: entry.state.endedAt ?? Date.now(),
          });
        }
        return { ok: true };
      }

      entry.stopping = true;
      entry.abort.abort();
      this.setState(entry, "stopping");

      if (this.deps.rpc.isConnected(pluginId)) {
        try {
          await this.deps.rpc.callPlugin(pluginId, "plugin.deactivate", {}, SDK_CALL_MS);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          this.pushLog({
            pluginId,
            stream: "system",
            text: `插件没有完成收尾，直接结束进程：${reason}`,
            at: Date.now(),
          });
        }
      }

      await this.kill(entry, "SIGTERM");
      this.deps.rpc.destroySession(pluginId);
      this.deps.commands.clearDynamic(pluginId);

      this.pushLog({
        pluginId,
        stream: "system",
        text: "已请求停止",
        at: Date.now(),
      });
      return { ok: true };
    } catch (err) {
      log.error("[plugin] 停止插件失败:", err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async dispose(): Promise<void> {
    clearInterval(this.idleTimer);
    for (const id of [...this.entries.keys()]) {
      await this.stop(id);
    }
    await this.deps.rpc.dispose();
    this.deps.commands.clear();
  }

  disposeAllSync(): void {
    clearInterval(this.idleTimer);
    for (const entry of this.entries.values()) {
      const pid = entry.child.pid;
      if (!pid || !entry.alive) continue;
      try {
        if (process.platform === "win32") {
          spawnSync(taskkillPath(), ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
        } else {
          try {
            process.kill(-pid, "SIGKILL");
          } catch {
            entry.child.kill("SIGKILL");
          }
        }
      } catch (err) {
        log.warn("[plugin] 退出时结束进程失败:", err);
      }
      entry.alive = false;
      entry.state = { ...entry.state, state: "stopped", endedAt: Date.now() };
    }
  }

  private async activate(pluginId: string, entry: RuntimeEntry): Promise<void> {
    const { rpc, commands } = this.deps;
    const stale = (): boolean =>
      this.entries.get(pluginId) !== entry || entry.stopping || !entry.alive;

    if (entry.probePort !== null) {
      const up = await waitForPort(entry.probePort, { signal: entry.abort.signal });
      if (stale()) return;
      if (!up) {
        const seconds = Math.round(READY_TIMEOUT_MS / 1000);
        this.setState(entry, "failed", {
          error: `页面端口 ${entry.probePort} 在 ${seconds} 秒内没有响应，进程还在运行`,
        });
        this.pushLog({
          pluginId,
          stream: "system",
          text: `页面端口 ${entry.probePort} 在 ${seconds} 秒内没有响应`,
          at: Date.now(),
        });
        return;
      }
    }

    const registered = await rpc.waitForCallback(pluginId, SDK_HANDSHAKE_MS);
    if (stale()) return;

    if (!registered) {
      this.setState(entry, "ready");
      this.pushLog({
        pluginId,
        stream: "system",
        text: "这个插件没有接入 SDK，按普通程序运行",
        at: Date.now(),
      });
      log.info(`[plugin] ${pluginId} 没有接入 SDK，按普通程序运行`);
      return;
    }

    try {
      const result = (await rpc.callPlugin(
        pluginId,
        "plugin.activate",
        {},
        SDK_CALL_MS
      )) as { commands?: string[] } | null;
      if (stale()) return;
      const dynamic = result?.commands ?? [];
      commands.registerDynamic(pluginId, dynamic);
      this.setState(entry, "ready");
      log.info(`[plugin] ${pluginId} 已激活`, { commands: dynamic });
    } catch (err) {
      if (stale()) return;
      const reason = err instanceof Error ? err.message : String(err);
      this.setState(entry, "failed", { error: `SDK 握手失败：${reason}` });
      this.pushLog({
        pluginId,
        stream: "system",
        text: `SDK 握手失败：${reason}`,
        at: Date.now(),
      });
      entry.stopping = true;
      await this.kill(entry, "SIGKILL");
      rpc.destroySession(pluginId);
      commands.clearDynamic(pluginId);
    }
  }

  private async kill(
    entry: RuntimeEntry,
    signal: "SIGTERM" | "SIGKILL"
  ): Promise<void> {
    const pid = entry.child.pid;
    if (!pid || !entry.alive) return;
    if (process.platform === "win32") {
      const killed = await new Promise<boolean>((resolve) => {
        const killer = spawn(taskkillPath(), ["/pid", String(pid), "/T", "/F"], {
          windowsHide: true,
        });
        killer.on("close", (code) => resolve(code === 0));
        killer.on("error", () => resolve(false));
      });
      if (!killed) {
        try {
          entry.child.kill("SIGKILL");
        } catch {
        }
      }
      return;
    }
    try {
      process.kill(-pid, signal);
    } catch {
    }
  }

  private runningEntries(): RuntimeEntry[] {
    return [...this.entries.values()].filter((entry) => entry.alive);
  }

  private assignedPorts(): Set<number> {
    const ports = new Set<number>();
    for (const entry of this.entries.values()) {
      if (entry.alive && entry.state.port !== undefined) ports.add(entry.state.port);
    }
    return ports;
  }

  private async ensureCapacity(
    pluginId: string
  ): Promise<{ ok: boolean; error?: string }> {
    for (;;) {
      const running = this.runningEntries().filter(
        (entry) => entry.state.pluginId !== pluginId
      );
      if (running.length + 1 <= this.capacityLimit) return { ok: true };

      const candidate = pickHibernateCandidate(
        running
          .filter((entry) => entry.state.state === "ready")
          .map((entry) => ({
            pluginId: entry.state.pluginId,
            lastUsedAt: entry.lastUsedAt,
          })),
        new Set(this.protectedId ? [this.protectedId] : [])
      );
      if (!candidate) {
        return {
          ok: false,
          error: `同时运行的应用已达上限（${this.capacityLimit} 个），先停掉一个再打开`,
        };
      }
      await this.hibernate(
        candidate,
        `运行数量已达上限 ${this.capacityLimit} 个`
      );
      await this.waitForExit(candidate, EXIT_WAIT_MS);
    }
  }

  private async hibernate(pluginId: string, reason: string): Promise<void> {
    const entry = this.entries.get(pluginId);
    if (!entry || !entry.alive) return;
    entry.sleeping = true;
    entry.state = { ...entry.state, detail: reason };
    this.pushLog({
      pluginId,
      stream: "system",
      text: `已休眠：${reason}`,
      at: Date.now(),
    });
    await this.stop(pluginId);
  }

  private async hibernateIdle(): Promise<void> {
    const now = Date.now();
    for (const entry of this.runningEntries()) {
      if (entry.state.state !== "ready") continue;
      if (entry.state.pluginId === this.protectedId) continue;
      if (!isIdle(entry.lastUsedAt, now)) continue;
      await this.hibernate(
        entry.state.pluginId,
        `闲置超过 ${Math.round(IDLE_SLEEP_MS / 60000)} 分钟`
      );
    }
  }

  private markExited(entry: RuntimeEntry): void {
    entry.alive = false;
    entry.abort.abort();
    const waiters = entry.exitWaiters.splice(0);
    for (const waiter of waiters) waiter();
  }

  private setState(
    entry: RuntimeEntry,
    state: PluginRunState,
    patch: Partial<PluginRuntimeState> = {}
  ): void {
    entry.state = { ...entry.state, state, ...patch };
    this.sink?.onStateChanged({ ...entry.state });
    if (state !== "starting") {
      const waiters = entry.settleWaiters.splice(0);
      for (const waiter of waiters) waiter({ ...entry.state });
    }
  }

  private waitForSettle(
    entry: RuntimeEntry,
    timeoutMs: number
  ): Promise<PluginRuntimeState> {
    if (entry.state.state !== "starting") {
      return Promise.resolve({ ...entry.state });
    }
    return new Promise((resolve) => {
      const onSettled = (state: PluginRuntimeState): void => {
        clearTimeout(timer);
        resolve(state);
      };
      const timer = setTimeout(() => {
        entry.settleWaiters = entry.settleWaiters.filter(
          (waiter) => waiter !== onSettled
        );
        resolve({ ...entry.state });
      }, timeoutMs);
      entry.settleWaiters.push(onSettled);
    });
  }

  private waitForExit(pluginId: string, timeoutMs: number): Promise<void> {
    const entry = this.entries.get(pluginId);
    if (!entry || !entry.alive) return Promise.resolve();
    return new Promise((resolve) => {
      const onExit = (): void => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        entry.exitWaiters = entry.exitWaiters.filter((waiter) => waiter !== onExit);
        resolve();
      }, timeoutMs);
      entry.exitWaiters.push(onExit);
    });
  }

  private buildStartConfirmation(
    plugin: PluginRecord,
    manifest: PluginManifest,
    manifestHash: string
  ): StartConfirmation {
    return {
      pluginId: plugin.id,
      name: plugin.name,
      commandLine: buildPluginCommandLine(manifest.runtime),
      origin: "market",
      risk: analyzeCommand(
        manifest.runtime.command ?? "",
        manifest.runtime.args ?? []
      ),
      manifestHash,
      sourceLabel: plugin.description,
      capabilities: manifest.capabilities,
    };
  }

  private async checkDependencies(
    dependencies?: string[]
  ): Promise<{ ok: boolean; error?: string }> {
    if (!dependencies || dependencies.length === 0) return { ok: true };
    const installed = await this.deps.catalog.installedVersions();
    const report = checkPluginDependencies(dependencies, installed);
    if (report.ok) return { ok: true };
    return { ok: false, error: formatDependencyIssues(report.issues) };
  }

  private pushLog(line: PluginLogLine): void {
    const list = this.logs.get(line.pluginId) ?? [];
    list.push(line);
    if (list.length > LOG_BUFFER_LIMIT) {
      list.splice(0, list.length - LOG_BUFFER_LIMIT);
    }
    this.logs.set(line.pluginId, list);
    this.sink?.onLog(line);
  }
}
