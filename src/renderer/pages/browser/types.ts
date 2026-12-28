
export interface BrowserTabState {
  id: string;
  webContentsId: number;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface BrowserState {
  tabs: BrowserTabState[];
  activeTabId: string | null;
}

export interface BrowserLoadError {
  tabId: string;
  url: string;
  errorCode: number;
  errorDescription: string;
}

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

export interface BrowserExtensionItem {
  path: string;
  enabled: boolean;
  loaded: boolean;
  id: string | null;
  name: string;
  version: string;
  error: string | null;
}

export interface BrowserExtensionActionResult {
  success: boolean;
  canceled?: boolean;
  error?: string;
  extension?: BrowserExtensionItem;
}

export interface BrowserExtensionActionInfo {
  id: string;
  title: string;
  iconUrl: string;
  badgeText: string;
  badgeColor: string;
}

export interface BrowserExtensionActionActivatePayload {
  extensionId: string;
  tabId: number;
  anchorRect: { x: number; y: number; width: number; height: number };
}
