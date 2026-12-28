import { dialog, ipcMain } from "electron";
import { readFile } from "fs/promises";
import path from "path";
import { log } from "../../core/system/log";
import { getMainWindow } from "../../core/window/mainWindow";
import { normalizeBookmarkEntries, parseBookmarkFile, type ParsedBookmark } from "./bookmarkImport";
import { isBookmarkableUrl, normalizeUrl } from "./bookmarkUtils";

export interface BookmarkRow {
  id: number;
  title: string | null;
  url: string;
  created_at: string;
  updated_at: string;
}

export interface BookmarkImportResult {
  success: boolean;
  error?: string;
  canceled?: boolean;
  imported?: number;
  skipped?: number;
  total?: number;
}

const IMPORT_BATCH_SIZE = 200;

async function importBookmarkEntries(DB: any, parsed: ParsedBookmark[]): Promise<BookmarkImportResult> {
  const existingRows = (await DB("browser_bookmark").pluck("url")) as string[];
  const known = new Set(existingRows.map((url) => normalizeUrl(url)));
  const fresh = parsed.filter((item) => !known.has(item.url));
  for (const item of fresh) known.add(item.url);

  if (fresh.length > 0) {
    const now = new Date();
    await DB.transaction(async (trx: any) => {
      for (let i = 0; i < fresh.length; i += IMPORT_BATCH_SIZE) {
        const chunk = fresh.slice(i, i + IMPORT_BATCH_SIZE).map((item) => ({
          title: item.title,
          url: item.url,
          created_at: now,
          updated_at: now,
        }));
        await trx("browser_bookmark").insert(chunk);
      }
    });
  }

  return {
    success: true,
    total: parsed.length,
    imported: fresh.length,
    skipped: parsed.length - fresh.length,
  };
}

export function registerBookmarkHandlers(DB: any) {
  ipcMain.handle("bookmark:list", async () => {
    try {
      const rows = await DB("browser_bookmark").select("*").orderBy("created_at", "desc");
      return rows as BookmarkRow[];
    } catch (err) {
      log.error("bookmark:list error:", err);
      return [];
    }
  });

  ipcMain.handle("bookmark:is-saved", async (_event, url: string) => {
    try {
      if (!isBookmarkableUrl(url)) return false;
      const row = await DB("browser_bookmark")
        .where("url", normalizeUrl(url))
        .first();
      return !!row;
    } catch (err) {
      log.error("bookmark:is-saved error:", err);
      return false;
    }
  });

  ipcMain.handle(
    "bookmark:add",
    async (_event, url: string, title?: string): Promise<{ success: boolean; error?: string }> => {
      try {
        if (!isBookmarkableUrl(url)) {
          return { success: false, error: "只能收藏 http/https 页面" };
        }
        const normalized = normalizeUrl(url);
        const cleanTitle =
          typeof title === "string" && title.trim() ? title.trim() : normalized;

        const existing = await DB("browser_bookmark")
          .where("url", normalized)
          .first();

        if (existing) {
          await DB("browser_bookmark").where("id", existing.id).update({
            title: cleanTitle,
            updated_at: new Date(),
          });
          return { success: true };
        }

        await DB("browser_bookmark").insert({
          title: cleanTitle,
          url: normalized,
          created_at: new Date(),
          updated_at: new Date(),
        });
        return { success: true };
      } catch (err) {
        log.error("bookmark:add error:", err);
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "bookmark:remove",
    async (_event, url: string): Promise<{ success: boolean; error?: string }> => {
      try {
        if (!isBookmarkableUrl(url)) {
          return { success: false, error: "只能取消收藏 http/https 页面" };
        }
        await DB("browser_bookmark").where("url", normalizeUrl(url)).delete();
        return { success: true };
      } catch (err) {
        log.error("bookmark:remove error:", err);
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle("bookmark:delete", async (_event, id: number): Promise<boolean> => {
    try {
      await DB("browser_bookmark").where("id", id).delete();
      return true;
    } catch (err) {
      log.error("bookmark:delete error:", err);
      return false;
    }
  });

  ipcMain.handle("bookmark:clear", async (): Promise<boolean> => {
    try {
      await DB("browser_bookmark").del();
      return true;
    } catch (err) {
      log.error("bookmark:clear error:", err);
      return false;
    }
  });

  ipcMain.handle("browser:bookmarks-tree", async () => {
    try {
      const rows = (await DB("browser_bookmark")
        .select("*")
        .orderBy("created_at", "desc")) as BookmarkRow[];
      return [
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              parentId: "0",
              title: "收藏夹",
              children: rows.map((row) => ({
                id: `bm-${row.id}`,
                parentId: "1",
                title: row.title || row.url,
                url: row.url,
              })),
            },
          ],
        },
      ];
    } catch (err) {
      log.error("browser:bookmarks-tree error:", err);
      return [{ id: "0", title: "", children: [] }];
    }
  });

  ipcMain.handle("bookmark:import", async (): Promise<BookmarkImportResult> => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? null, {
      title: "选择要导入的书签文件（Bookmarks 文件或 HTML）",
      properties: ["openFile"],
    });
    const filePath = res.canceled ? undefined : res.filePaths[0];
    if (!filePath) {
      return { success: false, canceled: true };
    }

    try {
      const content = await readFile(filePath, "utf8");
      const parsed = parseBookmarkFile(content, path.basename(filePath));
      return await importBookmarkEntries(DB, normalizeBookmarkEntries(parsed));
    } catch (err) {
      log.error("bookmark:import error:", err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  log.info("浏览器收藏 IPC 处理器已注册");
}
