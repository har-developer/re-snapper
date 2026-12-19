import { Lang } from '../components/FileTree';

export type ThemeMode = 'light' | 'dark' | 'system';
export type TreeDensity = 'compact' | 'comfortable';

export interface UserSettings {
  lang: Lang;
  theme: ThemeMode;
  defaultFileName: string;
  useFolderNameOnLoad: boolean;
  defaultExpandDepth: 0 | 1 | 2;
  treeDensity: TreeDensity;
  showExclusionBadges: boolean;
  includeTreeHeader: boolean;
  maxFileBytes: number;
  includeSummaryLine: boolean;
  includeOmittedNotices: boolean;
  trimTrailingWhitespace: boolean;
}

export const USER_SETTINGS_STORAGE_KEY = 'resnapper_user_settings_v1';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  lang: 'en',
  theme: 'light',
  defaultFileName: 'snapshot',
  useFolderNameOnLoad: true,
  defaultExpandDepth: 1,
  treeDensity: 'compact',
  showExclusionBadges: true,
  includeTreeHeader: true,
  maxFileBytes: 2 * 1024 * 1024,
  includeSummaryLine: false,
  includeOmittedNotices: true,
  trimTrailingWhitespace: false,
};

export function loadUserSettings(): UserSettings {
  if (typeof window === 'undefined') return DEFAULT_USER_SETTINGS;
  try {
    const raw = window.localStorage.getItem(USER_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      lang: parsed.lang === 'ja' ? 'ja' : 'en',
      theme: parsed.theme === 'dark' || parsed.theme === 'system' ? parsed.theme : 'light',
      defaultFileName:
        typeof parsed.defaultFileName === 'string' && parsed.defaultFileName.trim()
          ? parsed.defaultFileName.trim().replace(/\.md$/i, '')
          : DEFAULT_USER_SETTINGS.defaultFileName,
      useFolderNameOnLoad:
        typeof parsed.useFolderNameOnLoad === 'boolean'
          ? parsed.useFolderNameOnLoad
          : DEFAULT_USER_SETTINGS.useFolderNameOnLoad,
      defaultExpandDepth:
        parsed.defaultExpandDepth === 0 || parsed.defaultExpandDepth === 2 ? parsed.defaultExpandDepth : 1,
      treeDensity: parsed.treeDensity === 'comfortable' ? 'comfortable' : 'compact',
      showExclusionBadges:
        typeof parsed.showExclusionBadges === 'boolean'
          ? parsed.showExclusionBadges
          : DEFAULT_USER_SETTINGS.showExclusionBadges,
      includeTreeHeader:
        typeof parsed.includeTreeHeader === 'boolean'
          ? parsed.includeTreeHeader
          : DEFAULT_USER_SETTINGS.includeTreeHeader,
      maxFileBytes:
        typeof parsed.maxFileBytes === 'number' && Number.isFinite(parsed.maxFileBytes) && parsed.maxFileBytes >= 0
          ? parsed.maxFileBytes
          : DEFAULT_USER_SETTINGS.maxFileBytes,
      includeSummaryLine:
        typeof parsed.includeSummaryLine === 'boolean'
          ? parsed.includeSummaryLine
          : DEFAULT_USER_SETTINGS.includeSummaryLine,
      includeOmittedNotices:
        typeof parsed.includeOmittedNotices === 'boolean'
          ? parsed.includeOmittedNotices
          : DEFAULT_USER_SETTINGS.includeOmittedNotices,
      trimTrailingWhitespace:
        typeof parsed.trimTrailingWhitespace === 'boolean'
          ? parsed.trimTrailingWhitespace
          : DEFAULT_USER_SETTINGS.trimTrailingWhitespace,
    };
  } catch {
    return DEFAULT_USER_SETTINGS;
  }
}

export function saveUserSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}
