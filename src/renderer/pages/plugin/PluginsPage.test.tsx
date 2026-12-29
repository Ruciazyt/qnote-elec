import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { createElectronStub } from "@/test/electron-stub";
import PluginsPage from "./PluginsPage";
import type { PluginRecord } from "@shared/plugin/manifest/pluginTypes";

const MANIFEST = JSON.stringify({
  id: "local.web",
  name: "编排台",
  version: "1.2.0",
  publisher: "local",
  engines: { qnote: "^2.0.0" },
  runtime: { command: "node server.mjs", preview: { type: "port", port: 7788 } },
});

const WEB: PluginRecord = {
  localId: 1,
  id: "local.web",
  name: "编排台",
  version: "1.2.0",
  publisher: "local",
  path: "D:\\plugins\\web",
  manifestStatus: "ready",
  manifestText: MANIFEST,
  command: "node server.mjs",
  origin: "local",
  enabled: true,
  runtime: { command: "node server.mjs", preview: { type: "port", port: 7788 } },
};

const MARKET_APP = {
  id: "app_1",
  name: "行程地图",
  description: "别人做的插件",
  author: "someone",
  manifest: JSON.stringify({
    id: "market.travel-map",
    name: "行程地图",
    version: "1.3.0",
    publisher: "someone",
    engines: { qnote: "^2.0.0" },
    runtime: { command: "node server.mjs", preview: { type: "port", port: 7800 } },
  }),
  repoUrl: "",
  tags: "",
  pulls: 0,
  createdAt: 0,
  updatedAt: 0,
};

const IMPORTED: PluginRecord = {
  localId: 9,
  id: "market.travel-map",
  name: "行程地图",
  version: "1.3.0",
  publisher: "someone",
  path: "D:\\plugins\\travel-map",
  manifestStatus: "ready",
  manifestText: MARKET_APP.manifest,
  command: "node server.mjs",
  origin: "market",
  enabled: true,
  runtime: { command: "node server.mjs", preview: { type: "port", port: 7800 } },
};

function renderPage(initialEntries: string[] = ["/plugins"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <PluginsPage />
    </MemoryRouter>
  );
}

function setup(plugins: PluginRecord[] = []) {
  let imported = false;
  const pluginList = vi.fn(async () => (imported ? [...plugins, IMPORTED] : plugins));
  const pluginRuntimeStates = vi.fn(async () => []);
  const pluginCapacity = vi.fn(async () => ({ limit: 3, running: 0 }));
  const pluginSurfaceOpen = vi.fn(async () => ({
    ok: true,
    url: "http://127.0.0.1:7788/",
    display: "http://127.0.0.1:7788/",
  }));
  const pluginSurfaceClose = vi.fn(async () => undefined);
  const dialogOpen = vi.fn(async () => ({ ok: true }));
  const pluginImportFromMarket = vi.fn(async () => {
    imported = true;
    return { ok: true, plugin: IMPORTED };
  });

  window.electron = createElectronStub({
    pluginList,
    pluginRuntimeStates,
    pluginCapacity,
    pluginSurfaceOpen,
    pluginSurfaceClose,
    pluginSurfaceVisible: vi.fn(async () => undefined),
    pluginSurfaceBounds: vi.fn(async () => undefined),
    pluginLogs: vi.fn(async () => []),
    dialogOpen,
    pluginImportFromMarket,
    pluginPickDir: vi.fn(async () => "D:\\plugins\\travel-map"),
    cloudGetConfig: vi.fn(async () => ({ backend: "local", catalog: null, lastCheck: null })),
    cloudListApps: vi.fn(async () => ({ ok: true, data: { apps: [MARKET_APP], total: 1 } })),
    cloudGetApp: vi.fn(async () => ({
      ok: true,
      data: { id: "app_1", name: "行程地图", bundle: "" },
    })),
    cloudMarkPulled: vi.fn(async () => true),
    onPluginPluginsChanged: vi.fn(() => () => {}),
    onPluginRuntimeChanged: vi.fn(() => () => {}),
    onPluginLog: vi.fn(() => () => {}),
    onPluginSurfaceLoaded: vi.fn(() => () => {}),
    onPluginSurfaceError: vi.fn(() => () => {}),
    onDialogMessage: vi.fn(() => () => {}),
  });

  return { pluginList, pluginSurfaceOpen, pluginSurfaceClose, dialogOpen, pluginImportFromMarket };
}

describe("插件页入口", () => {
  it("进来不选中任何插件，首页直接是卡片", async () => {
    const stub = setup([WEB]);
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "打开 编排台" })).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: "返回插件列表" })).toBeNull();
    expect(stub.pluginSurfaceOpen).not.toHaveBeenCalled();
  });

  it("点卡片进应用视图，并按本地号打开页面", async () => {
    const stub = setup([WEB]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "打开 编排台" }));

    await waitFor(() => expect(stub.pluginSurfaceOpen).toHaveBeenCalledWith(1, undefined));
    expect(screen.getByRole("button", { name: "返回插件列表" })).toBeInTheDocument();
  });

  it("带 plugin 参数进来直接进应用视图", async () => {
    const stub = setup([WEB]);
    renderPage(["/plugins?plugin=local.web"]);

    await waitFor(() => expect(stub.pluginSurfaceOpen).toHaveBeenCalledWith(1, undefined));
    expect(screen.queryByRole("button", { name: "打开 编排台" })).toBeNull();
  });

  it("返回首页后页面视图被关掉", async () => {
    const stub = setup([WEB]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "打开 编排台" }));
    await waitFor(() => expect(stub.pluginSurfaceOpen).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "返回插件列表" }));

    await waitFor(() => expect(stub.pluginSurfaceClose).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "打开 编排台" })).toBeInTheDocument();
  });
});

describe("插件市场", () => {
  it("获取到的插件落到首页卡片上，不自动打开", async () => {
    const stub = setup();
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /插件市场/ }));
    await userEvent.click(await screen.findByRole("button", { name: "获取" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "打开 行程地图" })).toBeInTheDocument()
    );
    expect(screen.queryByRole("button", { name: "返回插件列表" })).toBeNull();
    expect(stub.pluginSurfaceOpen).not.toHaveBeenCalled();
  });
});

describe("发布走独立弹框窗口", () => {
  it("点发布把清单交给弹框窗口", async () => {
    const stub = setup([WEB]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "打开 编排台" }));
    await userEvent.click(screen.getByRole("button", { name: "发布到插件市场" }));

    await waitFor(() => expect(stub.dialogOpen).toHaveBeenCalled());
    const context = stub.dialogOpen.mock.calls[0][0];
    expect(context.type).toBe("publish");
    expect(context.payload.pluginId).toBe("local.web");
    expect(JSON.parse(context.payload.manifest).runtime.preview).toEqual({
      type: "port",
      port: 7788,
    });
  });
});
