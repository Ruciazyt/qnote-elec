import path from "path";
import { readFile } from "fs/promises";
import { session, type Extension, type Extensions } from "electron";
import type { Knex } from "knex";
import { log } from "../../system/log";
import { BROWSER_SESSION_PARTITION } from "./browserViewManager";

const SETTINGS_KEY = "browser_extensions";

interface StoredBrowserExtension {
  path: string;
  enabled: boolean;
}

export interface BrowserExtensionItem {
  path: string;
  enabled: boolean;
  loaded: boolean;
  id: string | null;
  name: string;
  version: string;
  error: string | null;
}

let db: Knex | null = null;
let entries: StoredBrowserExtension[] = [];
const loadErrors = new Map<string, string>();

function normalizePath(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function getExtensionsApi(): Extensions {
  return session.fromPartition(BROWSER_SESSION_PARTITION).extensions;
}

async function readManifest(dirPath: string): Promise<Record<string, unknown>> {
  const manifestPath = path.join(dirPath, "manifest.json");
  let raw: string;
  try {
    raw = await readFile(manifestPath, "utf8");
  } catch {
    throw new Error("所选目录下缺少可读取的 manifest.json");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("manifest.json 不是有效的 JSON");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("manifest.json 格式不正确");
  }
  const manifest = parsed as Record<string, unknown>;
  if (manifest.manifest_version !== 2 && manifest.manifest_version !== 3) {
    throw new Error("manifest.json 缺少有效的 manifest_version");
  }
  return manifest;
}

async function readManifestSummary(dirPath: string): Promise<{ name: string; version: string }> {
  try {
    const manifest = await readManifest(dirPath);
    return {
      name:
        typeof manifest.name === "string" && manifest.name.trim()
          ? manifest.name
          : path.basename(dirPath),
      version: typeof manifest.version === "string" ? manifest.version : "",
    };
  } catch {
    return { name: path.basename(dirPath), version: "" };
  }
}

function findLoadedByPath(dirPath: string): Extension | null {
  const key = normalizePath(dirPath);
  return (
    getExtensionsApi()
      .getAllExtensions()
      .find((ext) => normalizePath(ext.path) === key) ?? null
  );
}

function findEntry(dirPath: string): StoredBrowserExtension | undefined {
  const key = normalizePath(dirPath);
  return entries.find((entry) => normalizePath(entry.path) === key);
}

async function toItem(entry: StoredBrowserExtension): Promise<BrowserExtensionItem> {
  const loaded = findLoadedByPath(entry.path);
  const info = loaded
    ? { name: loaded.name, version: loaded.version }
    : await readManifestSummary(entry.path);
  const failed = entry.enabled && !loaded;
  return {
    path: entry.path,
    enabled: entry.enabled,
    loaded: !!loaded,
    id: loaded?.id ?? null,
    name: info.name,
    version: info.version,
    error: failed ? loadErrors.get(normalizePath(entry.path)) ?? "扩展未加载" : null,
  };
}

function loadIntoSession(dirPath: string): Promise<Extension> {
  return getExtensionsApi().loadExtension(dirPath, { allowFileAccess: false });
}

async function tryLoadEntry(entry: StoredBrowserExtension): Promise<void> {
  const key = normalizePath(entry.path);
  try {
    const ext = await loadIntoSession(entry.path);
    loadErrors.delete(key);
    log.info("[browser-ext] 已加载扩展", {
      name: ext.name,
      version: ext.version,
      id: ext.id,
    });
  } catch (err) {
    const message = errorMessage(err);
    loadErrors.set(key, message);
    log.error("[browser-ext] 加载扩展失败", { path: entry.path, error: message });
  }
}

async function persistEntries(): Promise<void> {
  if (!db) throw new Error("扩展配置存储未初始化");
  const now = new Date();
  const value = JSON.stringify(entries);
  const exist = await db("settings").where("configName", SETTINGS_KEY).first();
  if (exist) {
    await db("settings")
      .where("configName", SETTINGS_KEY)
      .update({ configValue: value, updated_at: now });
  } else {
    await db("settings").insert({
      configName: SETTINGS_KEY,
      configValue: value,
      created_at: now,
      updated_at: now,
    });
  }
}

async function readStoredEntries(): Promise<StoredBrowserExtension[]> {
  if (!db) return [];
  const row = await db("settings").where("configName", SETTINGS_KEY).first();
  if (!row?.configValue) return [];

  try {
    const parsed: unknown = JSON.parse(String(row.configValue));
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: StoredBrowserExtension[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as { path?: unknown; enabled?: unknown };
      if (typeof record.path !== "string" || !record.path.trim()) continue;
      const resolved = path.resolve(record.path);
      const key = normalizePath(resolved);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ path: resolved, enabled: record.enabled !== false });
    }
    return result;
  } catch (err) {
    log.error("[browser-ext] 解析扩展配置失败", err);
    return [];
  }
}

export async function initBrowserExtensions(database: Knex): Promise<void> {
  db = database;
  try {
    entries = await readStoredEntries();
  } catch (err) {
    log.error("[browser-ext] 读取扩展配置失败", err);
    entries = [];
  }

  for (const entry of entries) {
    if (entry.enabled) {
      await tryLoadEntry(entry);
    }
  }
  log.info("[browser-ext] 扩展初始化完成", { total: entries.length });
}

export async function listBrowserExtensions(): Promise<BrowserExtensionItem[]> {
  return Promise.all(entries.map((entry) => toItem(entry)));
}

export async function addBrowserExtension(dirPath: string): Promise<BrowserExtensionItem> {
  const resolved = path.resolve(dirPath);
  const key = normalizePath(resolved);
  if (entries.some((entry) => normalizePath(entry.path) === key)) {
    throw new Error("该扩展目录已添加");
  }

  await readManifest(resolved);
  let ext: Extension;
  try {
    ext = await loadIntoSession(resolved);
  } catch (err) {
    throw new Error(`扩展加载失败：${errorMessage(err)}`);
  }

  const entry: StoredBrowserExtension = { path: resolved, enabled: true };
  entries.push(entry);
  loadErrors.delete(key);
  try {
    await persistEntries();
  } catch (err) {
    getExtensionsApi().removeExtension(ext.id);
    entries.pop();
    throw err;
  }
  log.info("[browser-ext] 已添加扩展", { name: ext.name, version: ext.version, id: ext.id });
  return toItem(entry);
}

export async function removeBrowserExtension(dirPath: string): Promise<void> {
  const key = normalizePath(dirPath);
  const index = entries.findIndex((entry) => normalizePath(entry.path) === key);
  if (index === -1) return;

  const entry = entries[index];
  const loaded = findLoadedByPath(entry.path);
  if (loaded) {
    try {
      getExtensionsApi().removeExtension(loaded.id);
    } catch (err) {
      log.warn("[browser-ext] 卸载扩展失败", err);
    }
  }
  entries.splice(index, 1);
  loadErrors.delete(key);
  await persistEntries();
}

export async function setBrowserExtensionEnabled(
  dirPath: string,
  enabled: boolean
): Promise<BrowserExtensionItem> {
  const entry = findEntry(dirPath);
  if (!entry) throw new Error("扩展不存在");

  const key = normalizePath(entry.path);
  if (enabled) {
    if (!findLoadedByPath(entry.path)) {
      try {
        const ext = await loadIntoSession(entry.path);
        log.info("[browser-ext] 已启用扩展", { name: ext.name, id: ext.id });
      } catch (err) {
        throw new Error(`扩展加载失败：${errorMessage(err)}`);
      }
    }
    entry.enabled = true;
    loadErrors.delete(key);
  } else {
    const loaded = findLoadedByPath(entry.path);
    if (loaded) getExtensionsApi().removeExtension(loaded.id);
    entry.enabled = false;
    loadErrors.delete(key);
  }

  await persistEntries();
  return toItem(entry);
}

export async function reloadBrowserExtension(dirPath: string): Promise<BrowserExtensionItem> {
  const entry = findEntry(dirPath);
  if (!entry) throw new Error("扩展不存在");
  if (!entry.enabled) throw new Error("扩展未启用");

  const key = normalizePath(entry.path);
  const loaded = findLoadedByPath(entry.path);
  if (loaded) getExtensionsApi().removeExtension(loaded.id);
  try {
    const ext = await loadIntoSession(entry.path);
    loadErrors.delete(key);
    log.info("[browser-ext] 已重新加载扩展", { name: ext.name, id: ext.id });
  } catch (err) {
    const message = errorMessage(err);
    loadErrors.set(key, message);
    throw new Error(`扩展加载失败：${message}`);
  }
  return toItem(entry);
}
