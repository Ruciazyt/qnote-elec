import { describe, expect, it } from "vitest";
import { petDock } from "./petDock";

const limits = { right: 960, bottom: 664 };

describe("petDock", () => {
  it.each([
    [952, 100, "left", 960, 100],
    [4, 100, "right", 0, 100],
    [200, 670, "top", 200, 664],
    [200, -3, "bottom", 200, 0],
    [4, 2, "bottom", 4, 0],
    [0, 664, "top", 0, 664],
  ] as const)("snaps (%i, %i) to %s", (right, bottom, edge, snappedRight, snappedBottom) => {
    const result = petDock({ right, bottom }, limits, 8);
    expect(result).toEqual({ edge, position: { right: snappedRight, bottom: snappedBottom } });
    expect(petDock(result.position, limits).edge).toBe(edge);
  });

  it("releases outside the snap zone", () => {
    const position = { right: 9, bottom: 20 };
    expect(petDock(position, limits, 8)).toEqual({ position, edge: undefined });
  });
});
