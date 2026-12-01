import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLatestRequest } from "./useLatestRequest";

describe("useLatestRequest", () => {
  it("只有最后一次请求的令牌算当前", () => {
    const { result } = renderHook(() => useLatestRequest());

    let first = 0;
    let second = 0;
    act(() => {
      first = result.current.begin();
      second = result.current.begin();
    });

    expect(result.current.isCurrent(first)).toBe(false);
    expect(result.current.isCurrent(second)).toBe(true);
  });

  it("invalidate 之后所有在途令牌都失效", () => {
    const { result } = renderHook(() => useLatestRequest());

    let token = 0;
    act(() => {
      token = result.current.begin();
    });
    expect(result.current.isCurrent(token)).toBe(true);

    act(() => {
      result.current.invalidate();
    });
    expect(result.current.isCurrent(token)).toBe(false);
  });

  it("begin 每次都给出新的令牌", () => {
    const { result } = renderHook(() => useLatestRequest());

    const tokens: number[] = [];
    act(() => {
      tokens.push(result.current.begin());
      tokens.push(result.current.begin());
      tokens.push(result.current.begin());
    });

    expect(new Set(tokens).size).toBe(3);
  });
});
