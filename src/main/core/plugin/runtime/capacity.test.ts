import { describe, it, expect } from "vitest";
import {
  capacityForMemory,
  IDLE_SLEEP_MS,
  isIdle,
  pickHibernateCandidate,
} from "./capacity";

const GIB = 1024 ** 3;

describe("运行容量", () => {
  it("按内存分档：32G 以上 10 个，16G 以上 6 个，其余 3 个", () => {
    expect(capacityForMemory(64 * GIB)).toBe(10);
    expect(capacityForMemory(32 * GIB)).toBe(10);
    expect(capacityForMemory(16 * GIB)).toBe(6);
    expect(capacityForMemory(8 * GIB)).toBe(3);
    expect(capacityForMemory(2 * GIB)).toBe(3);
  });
});

describe("休眠候选", () => {
  it("挑最久没用的那个", () => {
    const picked = pickHibernateCandidate(
      [
        { pluginId: "a", lastUsedAt: 300 },
        { pluginId: "b", lastUsedAt: 100 },
        { pluginId: "c", lastUsedAt: 200 },
      ],
      new Set()
    );
    expect(picked).toBe("b");
  });

  it("当前查看的那个不参与回收", () => {
    const picked = pickHibernateCandidate(
      [
        { pluginId: "a", lastUsedAt: 300 },
        { pluginId: "b", lastUsedAt: 100 },
      ],
      new Set(["b"])
    );
    expect(picked).toBe("a");
  });

  it("全是受保护的就没有候选", () => {
    const picked = pickHibernateCandidate(
      [{ pluginId: "a", lastUsedAt: 100 }],
      new Set(["a"])
    );
    expect(picked).toBeNull();
  });

  it("没有运行中的实例时没有候选", () => {
    expect(pickHibernateCandidate([], new Set())).toBeNull();
  });
});

describe("闲置判定", () => {
  it("超过 30 分钟才算闲置", () => {
    const now = 10 * IDLE_SLEEP_MS;
    expect(isIdle(now - IDLE_SLEEP_MS + 1, now)).toBe(false);
    expect(isIdle(now - IDLE_SLEEP_MS, now)).toBe(true);
    expect(isIdle(now - IDLE_SLEEP_MS - 1, now)).toBe(true);
  });
});
