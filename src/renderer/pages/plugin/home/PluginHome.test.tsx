import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PluginHome } from "./PluginHome";
import type { PluginRecord, PluginRuntimeState } from "@shared/plugin/manifest/pluginTypes";

function plugin(overrides: Partial<PluginRecord> = {}): PluginRecord {
  return {
    localId: 1,
    id: "local.web",
    name: "编排台",
    version: "1.0.0",
    publisher: "local",
    path: "D:\\plugins\\web",
    manifestStatus: "ready",
    origin: "local",
    enabled: true,
    ...overrides,
  };
}

function renderHome(
  props: {
    plugins?: PluginRecord[];
    runtime?: Record<string, PluginRuntimeState>;
    capacity?: { limit: number; running: number } | null;
  } = {}
) {
  const onOpen = vi.fn();
  const onImport = vi.fn();
  const utils = render(
    <PluginHome
      plugins={props.plugins ?? [plugin()]}
      runtime={props.runtime ?? {}}
      capacity={props.capacity === undefined ? { limit: 3, running: 1 } : props.capacity}
      busy={false}
      marketOpen={false}
      cloudBackend="local"
      onOpen={onOpen}
      onImport={onImport}
      onRefresh={vi.fn()}
      onShowSpec={vi.fn()}
      onToggleMarket={vi.fn()}
      onMarketImported={vi.fn()}
    />
  );
  return { ...utils, onOpen, onImport };
}

describe("插件首页卡片", () => {
  it("点卡片把插件 id 交给上层打开", async () => {
    const { onOpen } = renderHome();

    await userEvent.click(screen.getByRole("button", { name: "打开 编排台" }));

    expect(onOpen).toHaveBeenCalledWith("local.web");
  });

  it("卡片上显示运行状态与清单问题", () => {
    renderHome({
      plugins: [plugin({ manifestStatus: "missing-manifest" })],
      runtime: { "local.web": { pluginId: "local.web", state: "ready" } },
    });

    expect(screen.getByText("运行中")).toBeInTheDocument();
    expect(screen.getByText("缺少清单")).toBeInTheDocument();
  });

  it("显示运行容量", () => {
    renderHome({ capacity: { limit: 6, running: 2 } });

    expect(screen.getByText("运行 2 / 6")).toBeInTheDocument();
  });

  it("搜索按名称过滤", async () => {
    renderHome({ plugins: [plugin(), plugin({ localId: 2, id: "local.other", name: "番茄钟" })] });

    await userEvent.type(screen.getByLabelText("搜索插件"), "番茄");

    expect(screen.getByRole("button", { name: "打开 番茄钟" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开 编排台" })).toBeNull();
  });

  it("搜不到时给出提示", async () => {
    renderHome();

    await userEvent.type(screen.getByLabelText("搜索插件"), "不存在的插件");

    expect(screen.getByText("没有匹配的插件")).toBeInTheDocument();
  });

  it("一个插件都没有时引导导入", async () => {
    const { onImport } = renderHome({ plugins: [] });

    expect(screen.getByText("还没有导入任何插件")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /导入文件夹/ });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[1]);

    expect(onImport).toHaveBeenCalled();
  });
});
