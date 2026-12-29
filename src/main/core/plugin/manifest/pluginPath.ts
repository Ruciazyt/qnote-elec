import * as path from "node:path";

export function resolveWithin(baseDir: string, relative: string): string | null {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, relative);
  if (target === base) return base;
  if (target.startsWith(base + path.sep)) return target;
  return null;
}
