export function isBookmarkableUrl(url: unknown): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
      return `${parsed.origin}/`;
    }
  } catch {
  }
  return trimmed;
}
