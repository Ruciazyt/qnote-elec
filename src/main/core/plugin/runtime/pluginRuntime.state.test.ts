// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import knexFactory, { type Knex } from "knex";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

vi.mock("electron", () => ({
  app: {
    getPath: () => "C:/tmp",
    getVersion: () => "2.0.0-test",
    isPackaged: false,
  },
}));

import { PluginCatalog } from "../catalog/pluginCatalog";
import { PluginCommandRegistry } from "./commandRegistry";
import { PluginRuntime } from "./pluginRuntime";
import { PluginRpcServer } from "../sdk/rpcServer";

const HOST_VERSION = "2.0.0";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SDK_PATH = path.resolve(
  HERE,
  "../../../../../resources/plugin-sdk/qnote-plugin-sdk.js"
);

async function createSchema(DB: Knex): Promise<void> {
  await DB.schema.createTable("plugin", (table) => {
    table.increments("local_id").primary();
    table.text("id").notNullable().unique();
    table.text("name").notNullable();
    table.text("version").notNullable().defaultTo("0.0.1");
    table.text("publisher").notNullable().defaultTo("");
    table.text("description");
    table.text("path").notNullable().unique();
    table.string("status").notNullable().defaultTo("missing-manifest");
    table.text("manifest_text");
    table.text("command");
    table.text("preview");
    table.text("error");
    table.text("runtime_json");
    table.text("capabilities_json");
    table.text("contributes_json");
    table.string("origin").notNullable().defaultTo("local");
    table.integer("enabled").notNullable().defaultTo(1);
    table.string("confirmed_manifest_hash").notNullable().defaultTo("");
    table.integer("assigned_port");
    table.integer("sort_order").notNullable().defaultTo(0);
    table.timestamp("created_at").defaultTo(DB.fn.now());
    table.timestamp("updated_at").defaultTo(DB.fn.now());
  });
  await DB.schema.createTable("plugin_setting", (table) => {
    table.text("plugin_id").notNullable();
    table.text("key").notNullable();
    table.text("value");
    table.primary(["plugin_id", "key"]);
  });
  await DB.schema.createTable("plugin_grant", (table) => {
    table.text("plugin_id").notNullable();
    table.text("capability").notNullable();
    table.integer("granted").notNullable().defaultTo(0);
    table.timestamp("granted_at");
    table.primary(["plugin_id", "capability"]);
  });
}

function manifestOf(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "demo.my-plugin",
    name: "小工具",
    version: "1.0.0",
    publisher: "demo",
    engines: { qnote: `^${HOST_VERSION}` },
    runtime: { command: "node index.js" },
    capabilities: { process: { spawn: true } },
    ...extra,
  };
}

function pathToFileUrl(filePath: string): string {
  return `file:///${filePath.replace(/\\/g, "/")}`;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function sdkScript(body: string): string {
  return `import { createPlugin } from "${pathToFileUrl(SDK_PATH)}";

createPlugin({
${body}
});
`;
}

describe("插件运行状态机", () => {
  let DB: Knex;
  let catalog: PluginCatalog;
  let runtime: PluginRuntime;
  let rpc: PluginRpcServer;
  let dirs: string[];

  beforeEach(async () => {
    DB = knexFactory({
      client: "sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });
    await createSchema(DB);
    catalog = new PluginCatalog(DB, HOST_VERSION);
    rpc = new PluginRpcServer({
      handlePluginCall: async () => null,
      onPluginEvent: () => {},
    });
    runtime = new PluginRuntime({
      DB,
      catalog,
      commands: new PluginCommandRegistry(),
      rpc,
      capacity: 1,
    });
    dirs = [];
  });

  afterEach(async () => {
    await runtime.dispose();
    await DB.destroy();
    for (const dir of dirs) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  async function waitForState(
    pluginId: string,
    expected: string,
    timeoutMs = 15000
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    let last = "";
    while (Date.now() < deadline) {
      last = runtime.stateOf(pluginId)?.state ?? "";
      if (last === expected) return last;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return last;
  }

  async function importScript(
    script: string,
    options: { id?: string; preview?: unknown } = {}
  ): Promise<string> {
    const id = options.id ?? "demo.my-plugin";
    const pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), "qnote-plugin-state-"));
    dirs.push(pluginDir);

    const scriptPath = path.join(pluginDir, "plugin.mjs");
    fs.writeFileSync(scriptPath, script, "utf-8");

    const runtimeConfig: Record<string, unknown> = {
      command: `node "${scriptPath}"`,
    };
    if (options.preview) runtimeConfig.preview = options.preview;

    fs.writeFileSync(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify(manifestOf({ id, runtime: runtimeConfig }), null, 2),
      "utf-8"
    );

    const imported = await catalog.import(pluginDir, "local");
    if (!imported.ok) throw new Error(`导入失败：${imported.error}`);
    return imported.plugin!.id;
  }

  it("进程起来是 starting，握手完成后才是 ready，停完回到 stopped", async () => {
    const id = await importScript(
      sdkScript(`  async activate(ctx) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    ctx.commands.register("demo.ping", async () => "pong");
  },
  async deactivate() {}`)
    );

    const started = await runtime.start(id);
    expect(started.ok).toBe(true);
    expect(runtime.stateOf(id)?.state).toBe("starting");

    expect(await waitForState(id, "ready")).toBe("ready");

    const result = await runtime.executeCommand("demo.ping");
    expect(result).toBe("pong");

    await runtime.stop(id);
    expect(await waitForState(id, "stopped")).toBe("stopped");
  }, 30000);

  it("停插件时先让插件自己收尾，再结束进程", async () => {
    const markerDir = fs.mkdtempSync(path.join(os.tmpdir(), "qnote-plugin-marker-"));
    dirs.push(markerDir);
    const markerPath = path.join(markerDir, "deactivated.txt");

    const id = await importScript(
      `import { writeFileSync } from "node:fs";
${sdkScript(`  async activate(ctx) {
    ctx.commands.register("demo.ping", async () => "pong");
  },
  async deactivate() {
    writeFileSync(${JSON.stringify(markerPath)}, "bye");
  }`)}`
    );

    await runtime.start(id);
    expect(await waitForState(id, "ready")).toBe("ready");

    await runtime.stop(id);
    expect(await waitForState(id, "stopped")).toBe("stopped");
    expect(fs.existsSync(markerPath)).toBe(true);
  }, 30000);

  it("宿主分配端口：注入 QNOTE_PORT，端口起来后才算 ready", async () => {
    const id = await importScript(
      `import http from "node:http";

const port = Number(process.env.QNOTE_PORT);
http
  .createServer((_req, res) => {
    res.end("ok");
  })
  .listen(port, "127.0.0.1");
`,
      { preview: { type: "host-port" } }
    );

    const started = await runtime.start(id);
    expect(started.ok).toBe(true);
    expect(runtime.stateOf(id)?.state).toBe("starting");

    expect(await waitForState(id, "ready")).toBe("ready");

    const state = runtime.stateOf(id);
    expect(state?.port).toBeGreaterThanOrEqual(49152);
    expect(state?.port).toBeLessThanOrEqual(65535);

    const row = await DB("plugin").where("id", id).first();
    expect(Number(row.assigned_port)).toBe(state?.port);

    const response = await fetch(`http://127.0.0.1:${state?.port}/`);
    expect(await response.text()).toBe("ok");

    await runtime.stop(id);
    expect(await waitForState(id, "stopped")).toBe("stopped");
  }, 40000);

  it("运行数量到上限且没有可回收的实例时拒绝启动", async () => {
    const idlePort = await freePort();
    const first = await importScript("setTimeout(() => {}, 60000);", {
      id: "demo.first",
      preview: { type: "port", port: idlePort },
    });

    const startedFirst = await runtime.start(first);
    expect(startedFirst.ok).toBe(true);
    expect(runtime.stateOf(first)?.state).toBe("starting");

    const second = await importScript("setTimeout(() => {}, 60000);", {
      id: "demo.second",
    });
    const startedSecond = await runtime.start(second);
    expect(startedSecond.ok).toBe(false);
    expect(startedSecond.error).toContain("上限");
  }, 30000);

  it("运行数量到上限时把最久没用的实例休眠掉", async () => {
    const script = sdkScript(`  async activate(ctx) {
    ctx.commands.register("demo.ping", async () => "pong");
  },
  async deactivate() {}`);

    const first = await importScript(script, { id: "demo.first" });
    const second = await importScript(script, { id: "demo.second" });

    expect((await runtime.start(first)).ok).toBe(true);
    expect(await waitForState(first, "ready")).toBe("ready");

    expect((await runtime.start(second)).ok).toBe(true);
    expect(await waitForState(first, "sleeping")).toBe("sleeping");
    expect(await waitForState(second, "ready")).toBe("ready");
  }, 40000);
});
