// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as net from "node:net";
import { probePort, waitForPort } from "./readiness";

function listenOnRandomPort(): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({ server, port });
    });
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function freePort(): Promise<number> {
  const { server, port } = await listenOnRandomPort();
  await closeServer(server);
  return port;
}

describe("端口探测", () => {
  it("有人监听的端口探得到", async () => {
    const { server, port } = await listenOnRandomPort();
    try {
      expect(await probePort(port)).toBe(true);
    } finally {
      await closeServer(server);
    }
  });

  it("没人监听的端口探不到", async () => {
    const port = await freePort();
    expect(await probePort(port, "127.0.0.1", 300)).toBe(false);
  });
});

describe("等端口起来", () => {
  it("端口已经起来时立刻返回", async () => {
    const { server, port } = await listenOnRandomPort();
    try {
      expect(await waitForPort(port, { timeoutMs: 2000 })).toBe(true);
    } finally {
      await closeServer(server);
    }
  });

  it("端口一直没人听就超时返回 false", async () => {
    const port = await freePort();
    expect(await waitForPort(port, { timeoutMs: 400, intervalMs: 50 })).toBe(false);
  });

  it("中途被叫停就返回 false", async () => {
    const port = await freePort();
    const controller = new AbortController();
    controller.abort();
    expect(await waitForPort(port, { timeoutMs: 5000, signal: controller.signal })).toBe(
      false
    );
  });

  it("端口起来得晚也能等到", async () => {
    const port = await freePort();
    const server = net.createServer();
    const timer = setTimeout(() => {
      server.listen(port, "127.0.0.1");
    }, 300);
    try {
      expect(await waitForPort(port, { timeoutMs: 5000, intervalMs: 50 })).toBe(true);
    } finally {
      clearTimeout(timer);
      await closeServer(server);
    }
  });
});
