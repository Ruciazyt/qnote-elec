import { isBookmarkableUrl, normalizeUrl } from "./bookmarkUtils";

export interface ParsedBookmark {
  title: string;
  url: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
};

export function parseBookmarkFile(content: string, fileName: string): ParsedBookmark[] {
  const text = content.replace(/^\uFEFF/, "");
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".json")) return parseChromiumBookmarks(text);
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return parseBookmarkHtml(text);
  return text.trimStart().startsWith("{") ? parseChromiumBookmarks(text) : parseBookmarkHtml(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseChromiumBookmarks(content: string): ParsedBookmark[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error("无法解析书签文件：不是有效的 JSON");
  }

  const out: ParsedBookmark[] = [];
  if (isRecord(data) && isRecord(data.roots)) {
    for (const root of Object.values(data.roots)) {
      collectJsonNode(root, out);
    }
  } else if (Array.isArray(data)) {
    for (const node of data) {
      collectJsonNode(node, out);
    }
  }
  return out;
}

function collectJsonNode(node: unknown, out: ParsedBookmark[]): void {
  if (!isRecord(node)) return;
  if (node.type === "url" && typeof node.url === "string") {
    const title = typeof node.name === "string" ? node.name : "";
    out.push({ title, url: node.url });
  } else if (typeof node.url === "string" && typeof node.title === "string") {
    out.push({ title: node.title, url: node.url });
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectJsonNode(child, out);
    }
  }
}

function parseBookmarkHtml(content: string): ParsedBookmark[] {
  const out: ParsedBookmark[] = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(content)) !== null) {
    const url = extractHref(match[1]);
    if (!url) continue;
    const title = decodeHtmlEntities(match[2]).trim();
    out.push({ title, url });
  }
  return out;
}

function extractHref(attrs: string): string | null {
  const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole: string, body: string) => {
    if (body.startsWith("#")) {
      const isHex = body[1]?.toLowerCase() === "x";
      const code = parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export function normalizeBookmarkEntries(entries: ParsedBookmark[]): ParsedBookmark[] {
  const out: ParsedBookmark[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!isBookmarkableUrl(entry.url)) continue;
    const url = normalizeUrl(entry.url);
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ title: entry.title.trim() || url, url });
  }
  return out;
}
