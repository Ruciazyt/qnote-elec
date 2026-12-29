import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { createElectronStub } from "@/test/electron-stub";
import { PluginSurfaceStage } from "./PluginSurfaceStage";
import type {
  PluginRecord,
  PluginRuntimeState,
  StartConfirmation,
} from "@shared/plugin/manifest/pluginTypes";

const PLUGIN: PluginRecord = {
  localId: 7,
  id: "local.travel-map",
  name: "行程地图",
  version: "1.0.0",
  publisher: "local",
  path: "D:\\plugins\\travel-map",
  manifestStatus: "ready",
  origin: "local",
  enabled: true,
  command: "node server.mjs",
  runtime: { command: "node server.mjs", preview: { type: "port", port: 7800 } },
};

const CONFIRMATION: StartConfirmation = {
  pluginId: "market.travel-map",
  name: "行程地图",
  commandLine: "node server.mjs",
  origin: "market",
  risk: { level: "low", reasons: [] },
  manifestHash: "hash-1",
};

type LoadedPayload = { localId: number; url: string; display: string };
type ErrorPayload = { localId: number; url: string; message: string };

let loadedCb: ((payload: LoadedPayload) => void) | null = null;
let errorCb: ((payload: ErrorPayload) => void) | null = null;
let pluginSurfaceOpen: ReturnType<typeof vi.fn>;
let pluginSurfaceVisible: ReturnType<typeof vi.fn>;
let pluginSurfaceClose: ReturnType<typeof vi.fn>;
let pluginSurfaceReload: ReturnType<typeof vi.fn>;

function setup(openResult: unknown = { ok: true, display: "http://127.0.0.1:7800/" }) {
  loadedCb = null;
  errorCb = null;
  pluginSurfaceOpen = vi.fn(async () => openResult);
  pluginSurfaceVisible = vi.fn(async () => undefined);
  pluginSurfaceClose = vi.fn(async () => undefined);
  pluginSurfaceReload = vi.fn(async () => ({ ok: true }));

  window.electron = createElectronStub({
    pluginSurfaceOpen,
    pluginSurfaceVisible,
    pluginSurfaceClose,
    pluginSurfaceReload,
    pluginSurfaceBounds: vi.fn(async () => undefined),
    onPluginSurfaceLoaded: vi.fn((cb: (payload: LoadedPayload) => void) => {
      loadedCb = cb;
      return () => {};
    }),
    onPluginSurfaceError: vi.fn((cb: (payload: ErrorPayload) => void) => {
      errorCb = cb;
      return () => {};
    }),
  });
}

function renderStage(
  props: {
    plugin?: PluginRecord;
    runtime?: PluginRuntimeState;
    openToken?: number;
    reloadToken?: number;
    confirmedHash?: string;
  } = {}
) {
  const onNeedsConfirmation = vi.fn();
  const utils = render(
    <PluginSurfaceStage
      plugin={props.plugin ?? PLUGIN}
      runtime={props.runtime}
      active
      openToken={props.openToken ?? 0}
      reloadToken={props.reloadToken ?? 0}
      confirmedHash={props.confirmedHash}
      onNeedsConfirmation={onNeedsConfirmation}
    />
  );
  return { ...utils, onNeedsConfirmation };
}

describe("插件页面舞台", () => {
  beforeEach(() => {
    setup();
  });

  it("打开页面用本地号，不是业务 id", async () => {
    renderStage();

    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalledWith(7, undefined));
  });

  it("插件启动中先等着，主进程加载完成后页面自动显示", async () => {
    setup({ ok: true, pending: true });
    renderStage({
      runtime: { pluginId: PLUGIN.id, state: "starting" },
    });

    expect(await screen.findByText("正在启动这个应用")).toBeInTheDocument();
    expect(pluginSurfaceVisible).not.toHaveBeenCalledWith(true);

    await act(async () => {
      loadedCb?.({ localId: 7, url: "http://127.0.0.1:7800/", display: "http://127.0.0.1:7800/" });
    });

    await waitFor(() => expect(pluginSurfaceVisible).toHaveBeenCalledWith(true));
    expect(screen.queryByText("正在启动这个应用")).toBeNull();
  });

  it("市场来源的插件要确认时回调给上层", async () => {
    setup({ ok: false, needsConfirmation: CONFIRMATION });
    const { onNeedsConfirmation } = renderStage();

    await waitFor(() => expect(onNeedsConfirmation).toHaveBeenCalledWith(CONFIRMATION));
    expect(screen.getByText("这个插件来自市场，要先确认它要执行的命令")).toBeInTheDocument();
  });

  it("确认之后带着清单指纹重新打开", async () => {
    const { rerender } = renderStage({ openToken: 0 });
    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalledTimes(1));

    rerender(
      <PluginSurfaceStage
        plugin={PLUGIN}
        active
        openToken={1}
        reloadToken={0}
        confirmedHash="hash-1"
        onNeedsConfirmation={vi.fn()}
      />
    );

    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalledWith(7, "hash-1"));
  });

  it("页面加载失败时把原因显示出来", async () => {
    renderStage();
    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalled());

    await act(async () => {
      errorCb?.({
        localId: 7,
        url: "http://127.0.0.1:7800/",
        message: "连接被拒绝 —— 服务可能还没启动",
      });
    });

    expect(screen.getByText("页面没有打开")).toBeInTheDocument();
    expect(screen.getByText(/连接被拒绝/)).toBeInTheDocument();
    expect(pluginSurfaceVisible).toHaveBeenCalledWith(false);
  });

  it("别的插件的页面事件不影响当前插件", async () => {
    renderStage();

    await act(async () => {
      errorCb?.({ localId: 99, url: "http://127.0.0.1:9999/", message: "别的插件出错了" });
    });

    expect(screen.queryByText("页面没有打开")).toBeNull();
  });

  it("点刷新页面走 surface-reload", async () => {
    const { rerender } = renderStage();
    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalled());

    rerender(
      <PluginSurfaceStage
        plugin={PLUGIN}
        active
        openToken={0}
        reloadToken={1}
        onNeedsConfirmation={vi.fn()}
      />
    );

    await waitFor(() => expect(pluginSurfaceReload).toHaveBeenCalled());
  });

  it("没有配置预览时给提示，不去打开页面", () => {
    renderStage({ plugin: { ...PLUGIN, runtime: { command: "node server.mjs" } } });

    expect(screen.getByText("这个插件没有配置预览页面")).toBeInTheDocument();
    expect(pluginSurfaceOpen).not.toHaveBeenCalled();
  });

  it("卸载时收起并关掉页面", async () => {
    const { unmount } = renderStage();
    await waitFor(() => expect(pluginSurfaceOpen).toHaveBeenCalled());

    unmount();

    expect(pluginSurfaceVisible).toHaveBeenCalledWith(false);
    expect(pluginSurfaceClose).toHaveBeenCalled();
  });
});
