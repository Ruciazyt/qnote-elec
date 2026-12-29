export type PetEdge = "left" | "right" | "top" | "bottom";

interface Position {
  right: number;
  bottom: number;
}

export function petDock(position: Position, limits: Position, threshold = 0) {
  const right = Math.max(0, Math.min(position.right, limits.right));
  const bottom = Math.max(0, Math.min(position.bottom, limits.bottom));
  const left = limits.right - right;
  const top = limits.bottom - bottom;
  const nearest = Math.min(left, right, top, bottom);
  let edge: PetEdge | undefined;
  if (nearest <= threshold) {
    if (nearest === top) edge = "top";
    else if (nearest === bottom) edge = "bottom";
    else edge = nearest === left ? "left" : "right";
  }
  return {
    edge,
    position: {
      right: edge === "left" ? limits.right : edge === "right" ? 0 : right,
      bottom: edge === "top" ? limits.bottom : edge === "bottom" ? 0 : bottom,
    },
  };
}
