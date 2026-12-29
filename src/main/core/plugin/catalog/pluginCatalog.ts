import * as fs from "node:fs";
import * as path from "node:path";
import type { Knex } from "knex";
import { log } from "../../system/log";
import { describeDBError } from "../../../../database/index";
import {
  PLUGIN_MANIFEST_FILENAME,
  readPluginManifestFromDir,
  writePluginManifestToDir,
} from "../manifest/pluginManifest";
import { parsePluginManifest } from "../../../../shared/plugin/manifest/pluginManifest";
import { contentHash } from "../../notes/nativeNotes";
import { unpackProjectBundle } from "../runtime/bundle";
import {
  listPluginGrants,
  setPluginGrant,
  syncPluginGrants,
} from "../permissions/pluginGrants";
import { grantKeysForCapabilities } from "../../../../shared/plugin/permissions/pluginCapabilities";
import { buildMarketManifest, mergeManifest } from "./manifestDraft";
import { parseJson, readPluginRecord, toPluginRecord } from "./pluginRecord";
import type {
  MarketImportPayload,
  PluginCapabilities,
  PluginGrantRecord,
  PluginImportResult,
  PluginManifest,
  PluginManifestDraft,
  PluginOrigin,
  PluginRecord,
} from "../../../../shared/plugin/manifest/pluginTypes";

export interface PluginCatalogSink {
  onPluginsChanged(plugins: PluginRecord[]): void;
}

export class PluginCatalog {
  private sink: PluginCatalogSink | null = null;
  private readonly dirs = new Map<string, string>();
  private readonly localIdDirs = new Map<number, string>();

  constructor(
    private readonly DB: Knex,
    private hostVersion: string
  ) {}

  setHostVersion(version: string): void {
    this.hostVersion = version;
  }

  getHostVersion(): string {
    return this.hostVersion;
  }

  setSink(sink: PluginCatalogSink): void {
    this.sink = sink;
  }

  dirOf(id: string): string | null {
    return this.dirs.get(id) ?? null;
  }

  dirOfLocalId(localId: number): string | null {
    return this.localIdDirs.get(localId) ?? null;
  }

  private remember(row: Record<string, unknown>): void {
    this.dirs.set(String(row.id), String(row.path));
    if (row.local_id !== undefined && row.local_id !== null) {
      this.localIdDirs.set(Number(row.local_id), String(row.path));
    }
  }

  async list(): Promise<PluginRecord[]> {
    try {
      const rows = await this.DB("plugin")
        .select("*")
        .orderBy("sort_order", "asc")
        .orderBy("name", "asc");
      for (const row of rows) this.remember(row);
      return rows.map((row) => toPluginRecord(row));
    } catch (err) {
      log.error("[plugin] 读取插件列表失败:", err);
      return [];
    }
  }

  async get(id: string): Promise<PluginRecord | null> {
    try {
      const row = await this.DB("plugin").where("id", id).first();
      if (!row) return null;
      this.remember(row);
      return toPluginRecord(row);
    } catch (err) {
      log.error("[plugin] 读取插件失败:", err);
      return null;
    }
  }

  async getByLocalId(localId: number): Promise<PluginRecord | null> {
    try {
      const row = await this.DB("plugin").where("local_id", localId).first();
      if (!row) return null;
      this.remember(row);
      return toPluginRecord(row);
    } catch (err) {
      log.error("[plugin] 按本地号读取插件失败:", err);
      return null;
    }
  }

  async import(
    dirPath: string,
    origin: PluginOrigin = "local"
  ): Promise<PluginImportResult> {
    try {
      const dir = path.resolve(String(dirPath ?? "").trim());
      if (!dir) return { ok: false, error: "目录不能为空", reason: "not-a-directory" };

      if (!fs.existsSync(dir)) {
        return { ok: false, error: "目录不存在", reason: "not-a-directory" };
      }
      let isDir = false;
      try {
        isDir = fs.statSync(dir).isDirectory(); // NOSONAR
      } catch {
        return { ok: false, error: "无法读取该目录", reason: "not-a-directory" };
      }
      if (!isDir) {
        return { ok: false, error: "选中的不是文件夹", reason: "not-a-directory" };
      }

      const existing = await this.DB("plugin").where("path", dir).first();
      if (existing) {
        return { ok: false, error: "这个插件已经导入了", reason: "already-imported" };
      }

      const record = readPluginRecord(dir, this.hostVersion);
      if (record.status !== "ready" && record.status !== "incompatible") {
        return {
          ok: false,
          error: record.error ?? "这个文件夹不符合插件规范",
          reason:
            record.status === "missing-manifest" ? "missing-manifest" : "invalid-manifest",
        };
      }

      const duplicated = await this.DB("plugin").where("id", record.id).first();
      if (duplicated) {
        return {
          ok: false,
          error: `已经有一个 id 相同的插件了（${record.id}）`,
          reason: "duplicate-id",
        };
      }

      await this.DB("plugin").insert({
        ...record,
        path: dir,
        origin,
        enabled: 1,
        confirmed_manifest_hash: "",
        sort_order: 0,
        created_at: new Date(),
        updated_at: new Date(),
      });
      this.dirs.set(record.id, dir);
      await syncPluginGrants(
        this.DB,
        record.id,
        parseJson<PluginCapabilities>(record.capabilities_json)
      );

      const plugin = await this.get(record.id);
      await this.broadcast();
      return { ok: true, plugin: plugin ?? undefined };
    } catch (err) {
      log.error("[plugin] 导入插件失败:", err);
      return { ok: false, error: describeDBError(err) };
    }
  }

  async remove(id: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.DB("plugin").where("id", id).delete();
      await this.DB("plugin_setting").where("plugin_id", id).delete();
      await this.DB("plugin_grant").where("plugin_id", id).delete();
      const dir = this.dirs.get(id);
      this.dirs.delete(id);
      if (dir) {
        for (const [localId, localDir] of this.localIdDirs) {
          if (localDir === dir) this.localIdDirs.delete(localId);
        }
      }
      await this.broadcast();
      return { ok: true };
    } catch (err) {
      log.error("[plugin] 移除插件失败:", err);
      return { ok: false, error: describeDBError(err) };
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    try {
      const plugin = await this.get(id);
      if (!plugin) return { ok: false, error: "插件不存在" };
      await this.DB("plugin")
        .where("id", id)
        .update({ enabled: enabled ? 1 : 0, updated_at: new Date() });
      await this.broadcast();
      return { ok: true };
    } catch (err) {
      log.error("[plugin] 启用/禁用插件失败:", err);
      return { ok: false, error: describeDBError(err) };
    }
  }

  async refresh(): Promise<PluginRecord[]> {
    try {
      const rows = await this.DB("plugin").select("*");
      for (const row of rows) {
        const record = readPluginRecord(String(row.path), this.hostVersion);
        await this.DB("plugin")
          .where("id", row.id)
          .update({ ...record, updated_at: new Date() });
        await syncPluginGrants(
          this.DB,
          String(row.id),
          parseJson<PluginCapabilities>(record.capabilities_json)
        );
      }
      await this.broadcast();
      return await this.list();
    } catch (err) {
      log.error("[plugin] 刷新插件清单失败:", err);
      return [];
    }
  }

  async writeManifest(
    pluginPath: string,
    payload: PluginManifestDraft
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const dir = path.resolve(pluginPath);
      if (!fs.existsSync(dir)) return { ok: false, error: "插件目录不存在" };
      if (!fs.statSync(dir).isDirectory()) return { ok: false, error: "插件路径不是文件夹" }; // NOSONAR 目录是用户挑的插件目录，拼接段是常量

      const existing = readPluginManifestFromDir(dir).manifest;
      const manifest = mergeManifest(existing, payload, this.hostVersion);
      if (!manifest) {
        return { ok: false, error: "清单里缺少必填项（id、name、version、publisher、engines）" };
      }

      const written = writePluginManifestToDir(dir, manifest);
      if (!written.ok) return written;

      const row = await this.DB("plugin").where("path", dir).first();
      if (row) {
        const fresh = readPluginManifestFromDir(dir).manifest;
        await syncPluginGrants(
          this.DB,
          String(row.id),
          fresh
            ? fresh.capabilities
            : parseJson<PluginCapabilities>(row.capabilities_json)
        );
      }
      return { ok: true };
    } catch (err) {
      log.error("[plugin] 写入清单失败:", err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async importFromMarket(
    dirPath: string,
    payload: MarketImportPayload
  ): Promise<PluginImportResult> {
    try {
      const dir = path.resolve(String(dirPath ?? "").trim());
      if (!dir) return { ok: false, error: "目录不能为空", reason: "not-a-directory" };
      if (!fs.existsSync(dir)) {
        return { ok: false, error: "目录不存在", reason: "not-a-directory" };
      }
      if (!fs.statSync(dir).isDirectory()) { // NOSONAR 目录是用户在系统对话框里挑的插件目录，污点分析认不出这层约束
        return { ok: false, error: "选中的不是文件夹", reason: "not-a-directory" };
      }

      const manifestPath = path.join(dir, PLUGIN_MANIFEST_FILENAME);
      if (fs.existsSync(manifestPath)) {
        return {
          ok: false,
          error: `这个文件夹里已经有 ${PLUGIN_MANIFEST_FILENAME} 了，没有覆盖它。请换一个空文件夹`,
          reason: "already-imported",
        };
      }

      const existing = await this.DB("plugin").where("path", dir).first();
      if (existing) {
        return { ok: false, error: "这个插件已经导入了", reason: "already-imported" };
      }

      const built = buildMarketManifest(payload, this.hostVersion);
      if (!built.manifest) {
        return { ok: false, error: built.error, reason: "invalid-manifest" };
      }
      const written = writePluginManifestToDir(dir, built.manifest);
      if (!written.ok) {
        return { ok: false, error: written.error, reason: "invalid-manifest" };
      }

      const imported = await this.import(dir, "market");
      if (!imported.ok) {
        try {
          fs.unlinkSync(manifestPath); // NOSONAR 删的是本次刚写进去的清单，写之前已确认目标不存在
        } catch {
        }
        return imported;
      }

      if (payload.bundle) {
        try {
          unpackProjectBundle(dir, payload.bundle);
        } catch (err) {
          log.error("[plugin] 解开资源包失败:", err);
          return {
            ok: false,
            error: `清单已经装好，但资源包解开失败：${err instanceof Error ? err.message : String(err)}`,
            reason: "invalid-manifest",
          };
        }
      }

      return imported;
    } catch (err) {
      log.error("[plugin] 从市场导入插件失败:", err);
      return { ok: false, error: describeDBError(err) };
    }
  }

  async upgradeFromMarket(
    pluginId: string,
    payload: MarketImportPayload
  ): Promise<PluginImportResult> {
    try {
      const plugin = await this.get(pluginId);
      if (!plugin) {
        return { ok: false, error: "这个插件没装在本机", reason: "missing-manifest" };
      }
      if (plugin.origin !== "market") {
        return { ok: false, error: "只有从市场装来的插件才能升级" };
      }

      const publishedId = payload.id?.trim();
      if (publishedId && publishedId !== plugin.id) {
        return { ok: false, error: "发布记录的 id 和本机装的不是同一个插件" };
      }

      const dir = plugin.path;
      if (!fs.existsSync(dir)) {
        return { ok: false, error: "插件目录不在了", reason: "missing-manifest" };
      }

      const built = buildMarketManifest(payload, this.hostVersion);
      if (!built.manifest) {
        return { ok: false, error: built.error, reason: "invalid-manifest" };
      }
      const written = writePluginManifestToDir(dir, built.manifest);
      if (!written.ok) {
        return { ok: false, error: written.error, reason: "invalid-manifest" };
      }

      if (payload.bundle) {
        try {
          unpackProjectBundle(dir, payload.bundle);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          log.error("[plugin] 升级时解开资源包失败:", err);
          return { ok: false, error: `清单已经更新，但资源包解开失败：${reason}` };
        }
      }

      const fresh = readPluginRecord(dir, this.hostVersion);
      if (fresh.status !== "ready" && fresh.status !== "incompatible") {
        return {
          ok: false,
          error: fresh.error ?? "升级后的清单不合法",
          reason: "invalid-manifest",
        };
      }

      await this.DB("plugin")
        .where("id", plugin.id)
        .update({ ...fresh, confirmed_manifest_hash: "", updated_at: new Date() });
      await syncPluginGrants(
        this.DB,
        plugin.id,
        parseJson<PluginCapabilities>(fresh.capabilities_json)
      );

      const updated = await this.get(plugin.id);
      await this.broadcast();
      return { ok: true, plugin: updated ?? undefined };
    } catch (err) {
      log.error("[plugin] 升级市场插件失败:", err);
      return { ok: false, error: describeDBError(err) };
    }
  }

  async readManifestSnapshot(
    pluginId: string
  ): Promise<{ manifest: PluginManifest; hash: string } | null> {
    const row = await this.DB("plugin").where("id", pluginId).first();
    const dir = row?.path ? String(row.path) : "";
    if (!dir) return null;

    let raw: string;
    try {
      raw = fs.readFileSync(path.join(dir, PLUGIN_MANIFEST_FILENAME), "utf-8");
    } catch {
      return null;
    }

    const parsed = parsePluginManifest(raw);
    if (!parsed.manifest) return null;
    return { manifest: parsed.manifest, hash: contentHash(raw) };
  }

  manifestHashOf(pluginPath: string): string {
    try {
      const file = path.join(pluginPath, PLUGIN_MANIFEST_FILENAME);
      return contentHash(fs.readFileSync(file, "utf-8"));
    } catch {
      return "";
    }
  }

  async currentCapabilities(
    pluginId: string
  ): Promise<PluginCapabilities | undefined> {
    const row = await this.DB("plugin").where("id", pluginId).first();
    if (row?.path) {
      const manifest = readPluginManifestFromDir(String(row.path)).manifest;
      if (manifest) return manifest.capabilities;
    }
    const plugin = await this.get(pluginId);
    return plugin?.capabilities;
  }

  async listGrants(pluginId: string): Promise<PluginGrantRecord[]> {
    const plugin = await this.get(pluginId);
    if (!plugin) return [];
    const capabilities =
      (await this.currentCapabilities(pluginId)) ?? plugin.capabilities;
    return await listPluginGrants(this.DB, pluginId, capabilities);
  }

  async setGrant(
    pluginId: string,
    capability: string,
    granted: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    const plugin = await this.get(pluginId);
    if (!plugin) return { ok: false, error: "插件不存在" };
    const capabilities =
      (await this.currentCapabilities(pluginId)) ?? plugin.capabilities;
    if (!grantKeysForCapabilities(capabilities).includes(capability)) {
      return { ok: false, error: "这个插件没有声明这项权限" };
    }
    return await setPluginGrant(this.DB, pluginId, capability, granted);
  }

  async installedVersions(): Promise<Map<string, string>> {
    const rows = await this.DB("plugin").select("id", "version");
    return new Map(
      rows.map(
        (row) =>
          [String(row.id), String(row.version ?? "0.0.0")] as [string, string]
      )
    );
  }

  async setAssignedPort(id: string, port: number | null): Promise<void> {
    await this.DB("plugin")
      .where("id", id)
      .update({ assigned_port: port, updated_at: new Date() });
  }

  async persistConfirmedManifestHash(
    pluginId: string,
    manifestHash: string
  ): Promise<void> {
    await this.DB("plugin")
      .where("id", pluginId)
      .update({ confirmed_manifest_hash: manifestHash, updated_at: new Date() });
  }

  private async broadcast(): Promise<void> {
    this.sink?.onPluginsChanged(await this.list());
  }
}
