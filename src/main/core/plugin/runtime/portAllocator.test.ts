// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as net from "node:net";
import {
  allocatePort,
  HOST_PORT_END,
  HOST_PORT_START,
  isPortFree,
  preferredPort,
} from "./portAllocator";

function listenOn(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("宿主端口分配", () => {
  it("同一个插件 id 每次都算出同一个首选端口", () => {
    expect(preferredPort("demo.my-plugin")).toBe(preferredPort("demo.my-plugin"));
    expect(preferredPort("demo.my-plugin")).not.toBe(preferredPort("demo.other"));
  });

  it("首选端口落在动态端口段内", () => {
    for (const id of ["a", "demo.my-plugin", "publisher.name-with-dash"]) {
      const port = preferredPort(id);
      expect(port).toBeGreaterThanOrEqual(HOST_PORT_START);
      expect(port).toBeLessThanOrEqual(HOST_PORT_END);
    }
  });

  it("分到的端口在段内且真的空闲", async () => {
    const port = await allocatePort("demo.my-plugin");
    expect(port).not.toBeNull();
    expect(port!).toBeGreaterThanOrEqual(HOST_PORT_START);
    expect(port!).toBeLessThanOrEqual(HOST_PORT_END);
    expect(await isPortFree(port!)).toBe(true);
  });

  it("记着的端口还空着就接着用", async () => {
    const remembered = await allocatePort("demo.my-plugin");
    const again = await allocatePort("demo.my-plugin", { remembered: remembered! });
    expect(again).toBe(remembered);
  });

  it("记着的端口被占了就换一个", async () => {
    const first = await allocatePort("demo.my-plugin");
    const server = await listenOn(first!);
    try {
      const next = await allocatePort("demo.my-plugin", { remembered: first! });
      expect(next).not.toBeNull();
      expect(next).not.toBe(first);
    } finally {
      await closeServer(server);
    }
  });

  it("已被别的插件占着的端口会被跳过", async () => {
    const taken = await allocatePort("demo.my-plugin");
    const next = await allocatePort("demo.my-plugin", { taken: new Set([taken!]) });
    expect(next).not.toBeNull();
    expect(next).not.toBe(taken);
  });

  it("被占着的端口不算空闲", async () => {
    const port = await allocatePort("demo.my-plugin");
    const server = await listenOn(port!);
    try {
      expect(await isPortFree(port!)).toBe(false);
    } finally {
      await closeServer(server);
    }
  });
});
