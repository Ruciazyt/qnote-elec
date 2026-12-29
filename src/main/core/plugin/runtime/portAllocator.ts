import * as net from "node:net";

export const HOST_PORT_START = 49152;
export const HOST_PORT_END = 65535;
const MAX_ATTEMPTS = 256;

export function preferredPort(pluginId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < pluginId.length; index += 1) {
    hash ^= pluginId.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const span = HOST_PORT_END - HOST_PORT_START + 1;
  return HOST_PORT_START + (hash % span);
}

export function isPortFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

export interface AllocatePortOptions {
  remembered?: number;
  taken?: ReadonlySet<number>;
}

export async function allocatePort(
  pluginId: string,
  options: AllocatePortOptions = {}
): Promise<number | null> {
  const taken = options.taken ?? new Set<number>();
  const start = preferredPort(pluginId);
  const span = HOST_PORT_END - HOST_PORT_START + 1;

  const candidates: number[] = [];
  const remembered = options.remembered;
  if (
    remembered !== undefined &&
    remembered >= HOST_PORT_START &&
    remembered <= HOST_PORT_END
  ) {
    candidates.push(remembered);
  }
  for (let offset = 0; offset < span && candidates.length < MAX_ATTEMPTS; offset += 1) {
    const port = HOST_PORT_START + ((start - HOST_PORT_START + offset) % span);
    if (!candidates.includes(port)) candidates.push(port);
  }

  for (const port of candidates) {
    if (taken.has(port)) continue;
    if (await isPortFree(port)) return port;
  }
  return null;
}
