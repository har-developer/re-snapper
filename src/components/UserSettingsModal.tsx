import { useEffect, useState } from 'react';
import {
  FileOutput,
  Filter,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { ExclusionRule, RuleId } from '../utils/snapshot';
import { ThemeMode, TreeDensity, UserSettings } from '../utils/userSettings';
import { Lang } from './FileTree';

export type SettingsSectionId = 'general' | 'appearance' | 'export' | 'rules';

interface UserSettingsModalProps {
  isOpen: boolean;
  settings: UserSettings;
  rules: ExclusionRule[];
  ruleLabels: Record<RuleId, { label: string; desc: string }>;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onChangeMaxFileBytes: (bytes: number) => void;
  onToggleRule: (ruleId: RuleId) => void;
  onResetAll: () => void;
}

const MODAL_COPY: Record<
  Lang,
  {
    title: string;
    resetDefaults: string;
    done: string;
    sections: Record<SettingsSectionId, string>;
    generalHeading: string;
    generalDesc: string;
    languageLabel: string;
    languageDesc: string;
    defaultFileNameLabel: string;
    defaultFileNameDesc: string;
    useFolderNameLabel: string;
    useFolderNameDesc: string;
    expandDepthLabel: string;
    expandDepthDesc: string;
    expandDepth0: string;
    expandDepth1: string;
    expandDepth2: string;
    appearanceHeading: string;
    appearanceDesc: string;
    themeLabel: string;
    themeDesc: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
    densityLabel: string;
    densityDesc: string;
    densityCompact: string;
    densityComfortable: string;
    showBadgesLabel: string;
    showBadgesDesc: string;
    exportHeading: string;
    exportDesc: string;
    treeHeaderLabel: string;
    treeHeaderDesc: string;
    includeOption: string;
    omitOption: string;
    maxSizeLabel: string;
    maxSizeDesc: string;
    summaryLineLabel: string;
    summaryLineDesc: string;
    omittedNoticesLabel: string;
    omittedNoticesDesc: string;
    trimWhitespaceLabel: string;
    trimWhitespaceDesc: string;
    rulesHeading: string;
    rulesDesc: string;
  }
> = {
  en: {
    title: 'User Settings',
    resetDefaults: 'Reset defaults',
    done: 'Done',
    sections: {
      general: 'General',
      appearance: 'Appearance',
      export: 'Output & Export',
      rules: 'Exclusion Rules',
    },
    generalHeading: 'General',
    generalDesc: 'Language, default output naming, and initial folder expansion behavior.',
    languageLabel: 'Interface language',
    languageDesc: 'Switch UI labels between English and Japanese.',
    defaultFileNameLabel: 'Fallback file name',
    defaultFileNameDesc: 'Used when no folder name is applied.',
    useFolderNameLabel: 'Use folder name automatically',
    useFolderNameDesc: 'Set the output filename to match the opened folder.',
    expandDepthLabel: 'Initial tree expansion',
    expandDepthDesc: 'Folder depth expanded immediately after loading a project.',
    expandDepth0: 'Collapsed (0)',
    expandDepth1: 'Top level (1)',
    expandDepth2: '2 levels (2)',
    appearanceHeading: 'Appearance',
    appearanceDesc: 'Color theme, tree row spacing, and visual indicator preferences.',
    themeLabel: 'Theme',
    themeDesc: 'Choose light, dark, or follow your system preference.',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    densityLabel: 'Tree row density',
    densityDesc: 'Adjust vertical spacing of rows in the file tree.',
    densityCompact: 'Compact',
    densityComfortable: 'Comfortable',
    showBadgesLabel: 'Exclusion reason labels',
    showBadgesDesc: 'Show inline Build, Lock, Binary, and .gitignore labels on tree rows.',
    exportHeading: 'Output & Export',
    exportDesc: 'Control Markdown structure, file size limits, and text formatting.',
    treeHeaderLabel: 'Tree header',
    treeHeaderDesc: 'Include an ASCII directory overview at the top of the Markdown file.',
    includeOption: 'Include',
    omitOption: 'Omit',
    maxSizeLabel: 'Max file size',
    maxSizeDesc: 'Skip contents of single files larger than this threshold (Full removes limit).',
    summaryLineLabel: 'Summary line',
    summaryLineDesc: 'Add a file count, byte size, and character count line below the title.',
    omittedNoticesLabel: 'Omitted file placeholders',
    omittedNoticesDesc: 'Keep a brief notice block for binary or oversized files instead of hiding them.',
    trimWhitespaceLabel: 'Trim trailing spaces',
    trimWhitespaceDesc: 'Strip trailing spaces and tabs from every line in exported code blocks.',
    rulesHeading: 'Exclusion Rules',
    rulesDesc: 'Default filters applied automatically when scanning a project folder.',
  },
  ja: {
    title: 'ユーザー設定',
    resetDefaults: '初期設定に戻す',
    done: '完了',
    sections: {
      general: '一般',
      appearance: '外観',
      export: '出力・エクスポート',
      rules: '除外ルール',
    },
    generalHeading: '一般',
    generalDesc: '表示言語、デフォルトの出力ファイル名、フォルダ読込時の展開動作を設定します。',
    languageLabel: '表示言語',
    languageDesc: '画面の言語を English / 日本語 で切り替えます。',
    defaultFileNameLabel: '基本ファイル名',
    defaultFileNameDesc: 'フォルダ名が使われないときの既定名です。',
    useFolderNameLabel: 'フォルダ名を自動適用',
    useFolderNameDesc: 'フォルダを開いた際、出力ファイル名にフォルダ名を反映します。',
    expandDepthLabel: '初期展開レベル',
    expandDepthDesc: 'プロジェクト読込直後に展開するディレクトリの深さです。',
    expandDepth0: 'すべて折りたたむ',
    expandDepth1: '1階層目まで',
    expandDepth2: '2階層目まで',
    appearanceHeading: '外観',
    appearanceDesc: 'カラーテーマ、ファイルツリーの行間、ラベル表示を設定します。',
    themeLabel: 'テーマ',
    themeDesc: 'ライト、ダーク、またはシステム設定に追従します。',
    themeLight: 'ライト',
    themeDark: 'ダーク',
    themeSystem: 'システム',
    densityLabel: 'ツリーの行間',
    densityDesc: 'ファイルツリーの各行の縦幅を切り替えます。',
    densityCompact: 'コンパクト',
    densityComfortable: 'ゆったり',
    showBadgesLabel: '除外理由ラベルを表示',
    showBadgesDesc: 'ツリー行の右側に Build / Lock / .gitignore などの理由を表示します。',
    exportHeading: '出力・エクスポート',
    exportDesc: '生成される Markdown の構成、上限サイズ、整形オプションを設定します。',
    treeHeaderLabel: '構成ツリー',
    treeHeaderDesc: 'Markdown の先頭にディレクトリ構成ツリーを出力します。',
    includeOption: 'あり',
    omitOption: 'なし',
    maxSizeLabel: '上限サイズ',
    maxSizeDesc: '1ファイルあたりの読込上限です（Full で無制限になります）。',
    summaryLineLabel: 'サマリー行を追加',
    summaryLineDesc: 'タイトル直下にファイル数・サイズ・文字数の要約行を挿入します。',
    omittedNoticesLabel: '除外ファイルの注記を残す',
    omittedNoticesDesc: 'バイナリやサイズ超過ファイルに対し [Binary omitted] 等の注記を出力します。',
    trimWhitespaceLabel: '行末の空白を削除',
    trimWhitespaceDesc: 'コードブロック内の各行末にある不要なスペース・タブを取り除きます。',
    rulesHeading: '除外ルール',
    rulesDesc: 'フォルダ読込時に自動で除外対象として扱うルールを切り替えます。',
  },
};

export function UserSettingsModal({
  isOpen,
  settings,
  rules,
  ruleLabels,
  onClose,
  onUpdateSettings,
  onChangeMaxFileBytes,
  onToggleRule,
  onResetAll,
}: UserSettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
  const copy = MODAL_COPY[settings.lang];

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const navItems: Array<{ id: SettingsSectionId; label: string; icon: typeof SlidersHorizontal }> = [
    { id: 'general', label: copy.sections.general, icon: SlidersHorizontal },
    { id: 'appearance', label: copy.sections.appearance, icon: Palette },
    { id: 'export', label: copy.sections.export, icon: FileOutput },
    { id: 'rules', label: copy.sections.rules, icon: Filter },
  ];

  const sanitizeBase = (raw: string) => raw.trim().replace(/\.md$/i, '') || 'snapshot';

  return (
    <div
      className="theme-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-settings-title"
      onClick={onClose}
    >
      <div
        className="theme-modal-surface flex h-[560px] max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex h-13 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <h2
              id="user-settings-title"
              className="text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              {copy.title}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetAll}
              className="theme-btn inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              <span>{copy.resetDefaults}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body: Left Hierarchy Nav + Right Content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Category Rail */}
          <nav
            aria-label={copy.title}
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/80 p-2 sm:w-52 sm:flex-col sm:border-r sm:border-b-0 sm:p-3 dark:border-slate-800 dark:bg-[#0d1526]"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white shadow-xs dark:bg-blue-600'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Detail Panel */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
            {activeSection === 'general' && (
              <div className="space-y-5">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {copy.generalHeading}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {copy.generalDesc}
                  </p>
                </div>

                {/* Language */}
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.languageLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.languageDesc}
                    </div>
                  </div>
                  <div className="inline-flex shrink-0 rounded-md border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    {(['en', 'ja'] as Lang[]).map((code) => {
                      const active = settings.lang === code;
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => onUpdateSettings({ lang: code })}
                          className={`rounded px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {code === 'en' ? 'English' : '日本語'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Default File Name */}
                <div className="flex flex-col justify-between gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.defaultFileNameLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.defaultFileNameDesc}
                    </div>
                  </div>
                  <div className="theme-input-group flex h-8 w-full items-center overflow-hidden rounded-md sm:w-48">
                    <input
                      type="text"
                      value={settings.defaultFileName}
                      onChange={(e) =>
                        onUpdateSettings({
                          defaultFileName: e.target.value.replace(/\.md$/i, ''),
                        })
                      }
                      onBlur={() =>
                        onUpdateSettings({
                          defaultFileName: sanitizeBase(settings.defaultFileName),
                        })
                      }
                      placeholder="snapshot"
                      className="h-full min-w-0 flex-1 bg-transparent px-2.5 font-mono text-xs font-bold text-slate-900 focus:outline-none dark:text-slate-100"
                    />
                    <span className="theme-ext-badge flex h-full items-center px-2 font-mono text-xs font-bold select-none">
                      .md
                    </span>
                  </div>
                </div>

                {/* Use folder name automatically */}
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.useFolderNameLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.useFolderNameDesc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.useFolderNameOnLoad}
                    onChange={(e) =>
                      onUpdateSettings({ useFolderNameOnLoad: e.target.checked })
                    }
                    aria-label={copy.useFolderNameLabel}
                    className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded"
                  />
                </div>

                {/* Initial tree expansion */}
                <div className="flex flex-col justify-between gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.expandDepthLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.expandDepthDesc}
                    </div>
                  </div>
                  <select
                    value={String(settings.defaultExpandDepth)}
                    onChange={(e) =>
                      onUpdateSettings({
                        defaultExpandDepth: Number(e.target.value) as 0 | 1 | 2,
                      })
                    }
                    className="theme-select h-8 w-full rounded-md px-2.5 text-xs font-bold cursor-pointer sm:w-48"
                  >
                    <option value="0">{copy.expandDepth0}</option>
                    <option value="1">{copy.expandDepth1}</option>
                    <option value="2">{copy.expandDepth2}</option>
                  </select>
                </div>
              </div>
            )}

            {activeSection === 'appearance' && (
              <div className="space-y-5">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {copy.appearanceHeading}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {copy.appearanceDesc}
                  </p>
                </div>

                {/* Theme */}
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.themeLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.themeDesc}
                    </div>
                  </div>
                  <div className="inline-flex shrink-0 rounded-md border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    {(
                      [
                        { id: 'light', label: copy.themeLight, Icon: Sun },
                        { id: 'dark', label: copy.themeDark, Icon: Moon },
                        { id: 'system', label: copy.themeSystem, Icon: Monitor },
                      ] as Array<{ id: ThemeMode; label: string; Icon: typeof Sun }>
                    ).map(({ id, label, Icon }) => {
                      const active = settings.theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdateSettings({ theme: id })}
                          className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Density */}
                <div className="flex flex-col justify-between gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.densityLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.densityDesc}
                    </div>
                  </div>
                  <div className="inline-flex shrink-0 rounded-md border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    {(
                      [
                        { id: 'compact', label: copy.densityCompact },
                        { id: 'comfortable', label: copy.densityComfortable },
                      ] as Array<{ id: TreeDensity; label: string }>
                    ).map(({ id, label }) => {
                      const active = settings.treeDensity === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdateSettings({ treeDensity: id })}
                          className={`rounded px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Show exclusion badges */}
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.showBadgesLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.showBadgesDesc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.showExclusionBadges}
                    onChange={(e) =>
                      onUpdateSettings({ showExclusionBadges: e.target.checked })
                    }
                    aria-label={copy.showBadgesLabel}
                    className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded"
                  />
                </div>
              </div>
            )}

            {activeSection === 'export' && (
              <div className="space-y-5">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {copy.exportHeading}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {copy.exportDesc}
                  </p>
                </div>

                {/* Tree header */}
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.treeHeaderLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.treeHeaderDesc}
                    </div>
                  </div>
                  <select
                    value={settings.includeTreeHeader ? 'include' : 'omit'}
                    onChange={(e) =>
                      onUpdateSettings({ includeTreeHeader: e.target.value === 'include' })
                    }
                    className="theme-select h-8 w-full rounded-md px-2.5 text-xs font-bold cursor-pointer sm:w-44"
                  >
                    <option value="include">{copy.includeOption}</option>
                    <option value="omit">{copy.omitOption}</option>
                  </select>
                </div>

                {/* Max file size */}
                <div className="flex flex-col justify-between gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.maxSizeLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.maxSizeDesc}
                    </div>
                  </div>
                  <select
                    value={String(settings.maxFileBytes)}
                    onChange={(e) => onChangeMaxFileBytes(Number(e.target.value))}
                    className="theme-select h-8 w-full rounded-md px-2.5 font-mono text-xs font-bold cursor-pointer sm:w-44"
                  >
                    <option value={String(100 * 1024)}>100 KB</option>
                    <option value={String(250 * 1024)}>250 KB</option>
                    <option value={String(512 * 1024)}>512 KB</option>
                    <option value={String(1024 * 1024)}>1 MB</option>
                    <option value={String(2 * 1024 * 1024)}>2 MB</option>
                    <option value={String(5 * 1024 * 1024)}>5 MB</option>
                    <option value={String(10 * 1024 * 1024)}>10 MB</option>
                    <option value={String(25 * 1024 * 1024)}>25 MB</option>
                    <option value={String(50 * 1024 * 1024)}>50 MB</option>
                    <option value="0">Full</option>
                  </select>
                </div>

                {/* Summary line */}
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.summaryLineLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.summaryLineDesc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.includeSummaryLine}
                    onChange={(e) =>
                      onUpdateSettings({ includeSummaryLine: e.target.checked })
                    }
                    aria-label={copy.summaryLineLabel}
                    className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded"
                  />
                </div>

                {/* Omitted notices */}
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.omittedNoticesLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.omittedNoticesDesc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.includeOmittedNotices}
                    onChange={(e) =>
                      onUpdateSettings({ includeOmittedNotices: e.target.checked })
                    }
                    aria-label={copy.omittedNoticesLabel}
                    className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded"
                  />
                </div>

                {/* Trim whitespace */}
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {copy.trimWhitespaceLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {copy.trimWhitespaceDesc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.trimTrailingWhitespace}
                    onChange={(e) =>
                      onUpdateSettings({ trimTrailingWhitespace: e.target.checked })
                    }
                    aria-label={copy.trimWhitespaceLabel}
                    className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded"
                  />
                </div>
              </div>
            )}

            {activeSection === 'rules' && (
              <div className="space-y-4">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {copy.rulesHeading}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {copy.rulesDesc}
                  </p>
                </div>

                <div className="theme-panel-static theme-panel-divider overflow-hidden rounded-lg">
                  {rules.map((rule) => {
                    const info = ruleLabels[rule.id];
                    return (
                      <div
                        key={rule.id}
                        className="theme-rule-row flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {info.label}
                          </div>
                          <div
                            className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400"
                            title={info.desc}
                          >
                            {info.desc}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          aria-label={info.label}
                          onChange={() => onToggleRule(rule.id)}
                          className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 dark:border-slate-600 dark:focus-visible:outline-blue-400"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex h-13 shrink-0 items-center justify-end border-t border-slate-200 bg-slate-50/70 px-5 dark:border-slate-800 dark:bg-[#0d1526]">
          <button
            type="button"
            onClick={onClose}
            className="theme-btn-primary inline-flex h-8 items-center rounded-md px-4 text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            {copy.done}
          </button>
        </div>
      </div>
    </div>
  );
}
