import * as os from "node:os";

export const IDLE_SLEEP_MS = 30 * 60 * 1000;
export const IDLE_CHECK_INTERVAL_MS = 60 * 1000;

const GIB = 1024 ** 3;

export function capacityForMemory(totalBytes: number): number {
  if (totalBytes >= 32 * GIB) return 10;
  if (totalBytes >= 16 * GIB) return 6;
  return 3;
}

export function deviceCapacity(): number {
  return capacityForMemory(os.totalmem());
}

export interface CapacityEntry {
  pluginId: string;
  lastUsedAt: number;
}

export function pickHibernateCandidate(
  entries: readonly CapacityEntry[],
  protectedIds: ReadonlySet<string>
): string | null {
  let picked: CapacityEntry | null = null;
  for (const entry of entries) {
    if (protectedIds.has(entry.pluginId)) continue;
    if (!picked || entry.lastUsedAt < picked.lastUsedAt) picked = entry;
  }
  return picked?.pluginId ?? null;
}

export function isIdle(lastUsedAt: number, now: number): boolean {
  return now - lastUsedAt >= IDLE_SLEEP_MS;
}
