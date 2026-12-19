import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FolderOpen, Loader2, Search, Settings, X } from 'lucide-react';
import { FileTree, Lang, TreeViewFilter } from './components/FileTree';
import { UserSettingsModal } from './components/UserSettingsModal';
import {
  buildNodesFromRawFiles,
  buildTreeFromFileList,
  CachedFileContent,
  collectAllNodeMap,
  collectDefaultSelectedPaths,
  collectFilePathsInSubtree,
  countExcludedEntries,
  ExclusionRule,
  formatBytes,
  generateSnapshotMarkdown,
  GitignoreRule,
  INITIAL_RULES,
  loadProjectFromDirectoryPicker,
  readDirectorySubtree,
  readNodeFileContent,
  RuleId,
  TreeNode,
} from './utils/snapshot';
import {
  DEFAULT_USER_SETTINGS,
  loadUserSettings,
  resolveIsDark,
  saveUserSettings,
  UserSettings,
} from './utils/userSettings';

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description?: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandle>;
  }
}

interface MetricsState {
  selectedFiles: number;
  totalBytes: number;
  totalChars: number;
  measuring: boolean;
}

const EMPTY_METRICS: MetricsState = {
  selectedFiles: 0,
  totalBytes: 0,
  totalChars: 0,
  measuring: false,
};

const COPY_DICTIONARY: Record<
  Lang,
  {
    userSettings: string;
    change: string;
    copy: string;
    copied: string;
    save: string;
    saved: string;
    filterPlaceholder: string;
    viewAll: string;
    viewSelected: string;
    viewExcluded: string;
    actionLabel: string;
    selectAll: string;
    clearAll: string;
    expandAll: string;
    collapseAll: string;
    emptyTitle: string;
    openFolder: string;
    rulesHeading: string;
    settingsHeading: string;
    fileNameLabel: string;
    treeHeaderLabel: string;
    includeTree: string;
    omitTree: string;
    maxSizeLabel: string;
    statsHeading: string;
    statFiles: string;
    statExcluded: string;
    statSize: string;
    statChars: string;
    measuring: string;
    filesUnit: string;
    charsUnit: string;
    noGitignore: string;
    ruleNames: Record<RuleId, { label: string; desc: string }>;
    loadError: string;
    copyError: string;
    saveError: string;
  }
> = {
  en: {
    userSettings: 'User Settings',
    change: 'Change',
    copy: 'Copy',
    copied: 'Copied',
    save: 'Save',
    saved: 'Saved',
    filterPlaceholder: 'Filter...',
    viewAll: 'View: All',
    viewSelected: 'View: Selected',
    viewExcluded: 'View: Excluded',
    actionLabel: 'Actions',
    selectAll: 'Select all',
    clearAll: 'Clear all',
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    emptyTitle: 'Pick a folder to bundle into .md',
    openFolder: 'Open folder',
    rulesHeading: 'Rules',
    settingsHeading: 'Settings',
    fileNameLabel: 'File name',
    treeHeaderLabel: 'Tree header',
    includeTree: 'Include',
    omitTree: 'Omit',
    maxSizeLabel: 'Max size',
    statsHeading: 'Output',
    statFiles: 'Files',
    statExcluded: 'Excluded',
    statSize: 'Size',
    statChars: 'Chars',
    measuring: 'Reading...',
    filesUnit: 'files',
    charsUnit: 'chars',
    noGitignore: 'No .gitignore',
    ruleNames: {
      depsBuild: { label: 'Build & Deps', desc: 'node_modules, .git, dist, build' },
      lockFiles: { label: 'Lock files', desc: 'package-lock.json, yarn.lock' },
      binaryAssets: { label: 'Images & Bin', desc: 'png, jpg, svg, pdf, wasm' },
      envFiles: { label: '.env & Keys', desc: '.env, .env.*, *.pem, *.key' },
      gitignore: { label: '.gitignore', desc: 'Apply root .gitignore rules' },
    },
    loadError: 'Failed to load folder.',
    copyError: 'Failed to copy.',
    saveError: 'Failed to save.',
  },
  ja: {
    userSettings: 'User Settings',
    change: '変更',
    copy: 'コピー',
    copied: 'コピー済',
    save: '保存',
    saved: '保存済',
    filterPlaceholder: '検索...',
    viewAll: '表示: すべて',
    viewSelected: '表示: 選択中',
    viewExcluded: '表示: 除外',
    actionLabel: '操作',
    selectAll: '全選択',
    clearAll: '全解除',
    expandAll: '全展開',
    collapseAll: '全折畳',
    emptyTitle: 'フォルダを選択して .md にまとめる',
    openFolder: 'フォルダ選択',
    rulesHeading: '除外ルール',
    settingsHeading: '設定',
    fileNameLabel: '保存名',
    treeHeaderLabel: '構成ツリー',
    includeTree: 'あり',
    omitTree: 'なし',
    maxSizeLabel: '上限サイズ',
    statsHeading: '出力',
    statFiles: '選択',
    statExcluded: '除外',
    statSize: 'サイズ',
    statChars: '文字数',
    measuring: '計算中...',
    filesUnit: '件',
    charsUnit: '文字',
    noGitignore: '.gitignore なし',
    ruleNames: {
      depsBuild: { label: 'Build & Deps', desc: 'node_modules, .git, dist, build' },
      lockFiles: { label: 'Lock files', desc: 'package-lock.json, yarn.lock' },
      binaryAssets: { label: 'Images & Bin', desc: 'png, jpg, svg, pdf, wasm' },
      envFiles: { label: '.env & Keys', desc: '.env, .env.*, *.pem, *.key' },
      gitignore: { label: '.gitignore', desc: 'Apply root .gitignore rules' },
    },
    loadError: '読込に失敗しました。',
    copyError: 'コピーに失敗しました。',
    saveError: '保存に失敗しました。',
  },
};

function sanitizeBaseName(raw: string, fallback = 'snapshot'): string {
  const stripped = raw.trim().replace(/\.md$/i, '');
  return stripped || fallback;
}

function updateNodeChildrenInTree(
  nodes: TreeNode[],
  targetPath: string,
  children: TreeNode[],
): TreeNode[] {
  return nodes.map((node) => {
    if (node.path === targetPath) {
      return {
        ...node,
        children,
        unexpanded: false,
      };
    }
    if (node.kind === 'directory' && node.children && targetPath.startsWith(`${node.path}/`)) {
      return {
        ...node,
        children: updateNodeChildrenInTree(node.children, targetPath, children),
      };
    }
    return node;
  });
}

function collectDefaultExpandedPaths(
  nodes: TreeNode[],
  maxDepth = 1,
  depth = 0,
  acc = new Set<string>(),
): Set<string> {
  if (depth >= maxDepth) return acc;
  for (const node of nodes) {
    if (node.kind === 'directory' && !node.excludedReason && !node.unexpanded) {
      acc.add(node.path);
      if (node.children) {
        collectDefaultExpandedPaths(node.children, maxDepth, depth + 1, acc);
      }
    }
  }
  return acc;
}

function collectAllDirectoryPaths(nodes: TreeNode[], acc = new Set<string>()): Set<string> {
  for (const node of nodes) {
    if (node.kind === 'directory' && !node.unexpanded) {
      acc.add(node.path);
      if (node.children) {
        collectAllDirectoryPaths(node.children, acc);
      }
    }
  }
  return acc;
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('copy failed');
  }
}

export default function App() {
  const [userSettings, setUserSettings] = useState<UserSettings>(() => loadUserSettings());
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  const lang = userSettings.lang;
  const t = COPY_DICTIONARY[lang];

  const [rootName, setRootName] = useState<string>('');
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [rules, setRules] = useState<ExclusionRule[]>(INITIAL_RULES);
  const [gitignoreRules, setGitignoreRules] = useState<GitignoreRule[]>([]);
  const [hasGitignore, setHasGitignore] = useState<boolean>(false);

  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewFilter, setViewFilter] = useState<TreeViewFilter>('all');

  // Active project output filename (initialized from User Settings fallback)
  const [outputBaseName, setOutputBaseName] = useState<string>(() =>
    sanitizeBaseName(loadUserSettings().defaultFileName),
  );

  const [isLoadingProject, setIsLoadingProject] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<MetricsState>(EMPTY_METRICS);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied'>('idle');
  const [downloadFeedback, setDownloadFeedback] = useState<'idle' | 'saved'>('idle');

  const rootHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const rawFilesRef = useRef<Map<string, File> | null>(null);
  const contentCacheRef = useRef<Map<string, CachedFileContent>>(new Map());
  const folderInputRef = useRef<HTMLInputElement>(null);
  const measureSeqRef = useRef<number>(0);

  // Persist user settings and sync light/dark theme class on <html>
  useEffect(() => {
    saveUserSettings(userSettings);
  }, [userSettings]);

  useEffect(() => {
    const applyTheme = () => {
      const dark = resolveIsDark(userSettings.theme);
      document.documentElement.classList.toggle('dark', dark);
    };

    applyTheme();

    if (userSettings.theme !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [userSettings.theme]);

  const updateUserSettings = useCallback((patch: Partial<UserSettings>) => {
    setUserSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const enabledRuleIds = useMemo(
    () => new Set<RuleId>(rules.filter((r) => r.enabled).map((r) => r.id)),
    [rules],
  );

  const nodeMap = useMemo(() => collectAllNodeMap(tree), [tree]);
  const excludedCount = useMemo(() => countExcludedEntries(tree), [tree]);

  const ensureFilesRead = useCallback(
    async (paths: string[]): Promise<void> => {
      const missing = paths.filter((p) => !contentCacheRef.current.has(p));
      if (missing.length === 0) return;

      const BATCH_SIZE = 24;
      for (let i = 0; i < missing.length; i += BATCH_SIZE) {
        const batch = missing.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (path) => {
            const node = nodeMap.get(path);
            if (!node || node.kind !== 'file') return;
            try {
              const content = await readNodeFileContent(node, userSettings.maxFileBytes);
              contentCacheRef.current.set(path, content);
            } catch {
              contentCacheRef.current.set(path, {
                text: '[Read error]',
                chars: 0,
                size: 0,
                isBinary: false,
              });
            }
          }),
        );
      }
    },
    [nodeMap, userSettings.maxFileBytes],
  );

  useEffect(() => {
    if (tree.length === 0) {
      setMetrics(EMPTY_METRICS);
      return;
    }

    const seq = ++measureSeqRef.current;
    const paths = Array.from(selectedPaths);

    if (paths.length === 0) {
      setMetrics(EMPTY_METRICS);
      return;
    }

    const computeAggregates = () => {
      let totalBytes = 0;
      let totalChars = 0;
      for (const p of paths) {
        const cached = contentCacheRef.current.get(p);
        if (cached) {
          totalBytes += cached.size;
          totalChars += cached.chars;
        }
      }
      return {
        selectedFiles: paths.length,
        totalBytes,
        totalChars,
      };
    };

    const hasUncached = paths.some((p) => !contentCacheRef.current.has(p));
    if (!hasUncached) {
      setMetrics({ ...computeAggregates(), measuring: false });
      return;
    }

    setMetrics((prev) => ({
      ...prev,
      selectedFiles: paths.length,
      measuring: true,
    }));

    void ensureFilesRead(paths).then(() => {
      if (measureSeqRef.current !== seq) return;
      setMetrics({ ...computeAggregates(), measuring: false });
    });
  }, [tree, selectedPaths, ensureFilesRead]);

  const applyLoadedProject = useCallback(
    (
      nextRootName: string,
      nextNodes: TreeNode[],
      nextGitignoreRules: GitignoreRule[],
      nextHasGitignore: boolean,
    ) => {
      contentCacheRef.current.clear();
      setRootName(nextRootName);
      setOutputBaseName((prev) => {
        if (userSettings.useFolderNameOnLoad) {
          return nextRootName || sanitizeBaseName(userSettings.defaultFileName);
        }
        return sanitizeBaseName(prev, sanitizeBaseName(userSettings.defaultFileName));
      });
      setTree(nextNodes);
      setGitignoreRules(nextGitignoreRules);
      setHasGitignore(nextHasGitignore);
      setSelectedPaths(collectDefaultSelectedPaths(nextNodes));
      setExpandedPaths(collectDefaultExpandedPaths(nextNodes, userSettings.defaultExpandDepth));
      setSearchQuery('');
      setViewFilter('all');
      setErrorMessage(null);
    },
    [
      userSettings.useFolderNameOnLoad,
      userSettings.defaultFileName,
      userSettings.defaultExpandDepth,
    ],
  );

  const handleOpenFolder = useCallback(async () => {
    setErrorMessage(null);
    const hasPicker = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
    const isIframe = typeof window !== 'undefined' && window.self !== window.top;

    if (!hasPicker || isIframe) {
      folderInputRef.current?.click();
      return;
    }

    try {
      const picker = window.showDirectoryPicker;
      if (!picker) {
        folderInputRef.current?.click();
        return;
      }
      const dirHandle = await picker({ mode: 'read' });
      setIsLoadingProject(true);
      rootHandleRef.current = dirHandle;
      rawFilesRef.current = null;

      const loaded = await loadProjectFromDirectoryPicker(dirHandle, enabledRuleIds);
      applyLoadedProject(loaded.rootName, loaded.nodes, loaded.gitignoreRules, loaded.hasGitignore);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof DOMException && err.name === 'SecurityError') {
        folderInputRef.current?.click();
        return;
      }
      setErrorMessage(t.loadError);
    } finally {
      setIsLoadingProject(false);
    }
  }, [enabledRuleIds, applyLoadedProject, t.loadError]);

  const handleFallbackFolderChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;

      setIsLoadingProject(true);
      setErrorMessage(null);
      try {
        rootHandleRef.current = null;
        const loaded = await buildTreeFromFileList(files, enabledRuleIds);
        rawFilesRef.current = loaded.rawFiles;
        applyLoadedProject(loaded.rootName, loaded.nodes, loaded.gitignoreRules, loaded.hasGitignore);
      } catch {
        setErrorMessage(t.loadError);
      } finally {
        setIsLoadingProject(false);
        e.target.value = '';
      }
    },
    [enabledRuleIds, applyLoadedProject, t.loadError],
  );

  const loadUnexpandedDirectory = useCallback(
    async (node: TreeNode): Promise<TreeNode[]> => {
      if (!node.unexpanded) return node.children ?? [];

      setLoadingPaths((prev) => new Set(prev).add(node.path));
      try {
        let children: TreeNode[] = [];
        if (node.dirHandle) {
          children = await readDirectorySubtree(node.dirHandle, node.path, enabledRuleIds, gitignoreRules);
        } else if (rawFilesRef.current) {
          children = buildNodesFromRawFiles(
            rawFilesRef.current,
            node.path,
            enabledRuleIds,
            gitignoreRules,
            false,
          );
        }
        setTree((prev) => updateNodeChildrenInTree(prev, node.path, children));
        return children;
      } finally {
        setLoadingPaths((prev) => {
          const next = new Set(prev);
          next.delete(node.path);
          return next;
        });
      }
    },
    [enabledRuleIds, gitignoreRules],
  );

  const handleToggleExpand = useCallback(
    async (node: TreeNode) => {
      if (node.kind !== 'directory') return;

      if (node.unexpanded) {
        await loadUnexpandedDirectory(node);
        setExpandedPaths((prev) => new Set(prev).add(node.path));
        return;
      }

      setExpandedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(node.path)) {
          next.delete(node.path);
        } else {
          next.add(node.path);
        }
        return next;
      });
    },
    [loadUnexpandedDirectory],
  );

  const handleToggleFile = useCallback((node: TreeNode) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) {
        next.delete(node.path);
      } else {
        next.add(node.path);
      }
      return next;
    });
  }, []);

  const handleToggleDirectory = useCallback(
    async (node: TreeNode, currentState: 'checked' | 'indeterminate' | 'unchecked') => {
      let children = node.children;
      if (node.unexpanded) {
        children = await loadUnexpandedDirectory(node);
        setExpandedPaths((prev) => new Set(prev).add(node.path));
      }
      if (!children || children.length === 0) return;

      const shouldSelect = currentState === 'unchecked';

      if (!shouldSelect) {
        const allDescendants = collectFilePathsInSubtree(children, { includeExcluded: true });
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          for (const p of allDescendants) next.delete(p);
          return next;
        });
      } else {
        const eligible = collectFilePathsInSubtree(children, { includeExcluded: false });
        const targets =
          eligible.length > 0
            ? eligible
            : collectFilePathsInSubtree(children, { includeExcluded: true });
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          for (const p of targets) next.add(p);
          return next;
        });
      }
    },
    [loadUnexpandedDirectory],
  );

  const applyRuleSet = useCallback(
    async (nextRules: ExclusionRule[]) => {
      setRules(nextRules);
      if (!rootName) return;

      const nextEnabled = new Set<RuleId>(nextRules.filter((r) => r.enabled).map((r) => r.id));
      setIsLoadingProject(true);
      try {
        let nextNodes: TreeNode[] = [];
        if (rootHandleRef.current) {
          nextNodes = await readDirectorySubtree(
            rootHandleRef.current,
            '',
            nextEnabled,
            gitignoreRules,
          );
        } else if (rawFilesRef.current) {
          nextNodes = buildNodesFromRawFiles(
            rawFilesRef.current,
            '',
            nextEnabled,
            gitignoreRules,
            true,
          );
        }
        setTree(nextNodes);
        setSelectedPaths(collectDefaultSelectedPaths(nextNodes));
        setExpandedPaths((prev) => {
          const defaults = collectDefaultExpandedPaths(nextNodes, userSettings.defaultExpandDepth);
          const merged = new Set(defaults);
          for (const p of prev) merged.add(p);
          return merged;
        });
      } finally {
        setIsLoadingProject(false);
      }
    },
    [rootName, gitignoreRules, userSettings.defaultExpandDepth],
  );

  const handleToggleRule = useCallback(
    async (ruleId: RuleId) => {
      const nextRules = rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r));
      await applyRuleSet(nextRules);
    },
    [rules, applyRuleSet],
  );

  const handleTreeAction = useCallback(
    (action: string) => {
      if (action === 'selectAll') {
        setSelectedPaths(collectDefaultSelectedPaths(tree));
      } else if (action === 'clearAll') {
        setSelectedPaths(new Set());
      } else if (action === 'expandAll') {
        setExpandedPaths(collectAllDirectoryPaths(tree));
      } else if (action === 'collapseAll') {
        setExpandedPaths(new Set());
      }
    },
    [tree],
  );

  const handleMaxSizeChange = useCallback(
    (bytes: number) => {
      updateUserSettings({ maxFileBytes: bytes });
      contentCacheRef.current.clear();
    },
    [updateUserSettings],
  );

  const handleResetAllSettings = useCallback(async () => {
    setUserSettings(DEFAULT_USER_SETTINGS);
    contentCacheRef.current.clear();
    if (!rootName) {
      setOutputBaseName(DEFAULT_USER_SETTINGS.defaultFileName);
    }
    await applyRuleSet(INITIAL_RULES);
  }, [rootName, applyRuleSet]);

  const buildMarkdown = useCallback(async (): Promise<string> => {
    const paths = Array.from(selectedPaths);
    await ensureFilesRead(paths);
    return generateSnapshotMarkdown(rootName, tree, selectedPaths, contentCacheRef.current, {
      includeTreeHeader: userSettings.includeTreeHeader,
      includeSummaryLine: userSettings.includeSummaryLine,
      includeOmittedNotices: userSettings.includeOmittedNotices,
      trimTrailingWhitespace: userSettings.trimTrailingWhitespace,
    });
  }, [
    selectedPaths,
    ensureFilesRead,
    rootName,
    tree,
    userSettings.includeTreeHeader,
    userSettings.includeSummaryLine,
    userSettings.includeOmittedNotices,
    userSettings.trimTrailingWhitespace,
  ]);

  const handleCopyMarkdown = useCallback(async () => {
    if (selectedPaths.size === 0) return;
    setErrorMessage(null);
    try {
      const md = await buildMarkdown();
      await copyTextToClipboard(md);
      setCopyFeedback('copied');
      window.setTimeout(() => setCopyFeedback('idle'), 1800);
    } catch {
      setErrorMessage(t.copyError);
    }
  }, [selectedPaths.size, buildMarkdown, t.copyError]);

  const handleDownloadMarkdown = useCallback(async () => {
    if (selectedPaths.size === 0) return;
    setErrorMessage(null);
    const cleanBase = sanitizeBaseName(outputBaseName, sanitizeBaseName(userSettings.defaultFileName));
    const targetName = `${cleanBase}.md`;
    setOutputBaseName(cleanBase);

    try {
      const md = await buildMarkdown();
      const savePicker = window.showSaveFilePicker;
      const isIframe = window.self !== window.top;

      if (savePicker && !isIframe) {
        try {
          const handle = await savePicker({
            suggestedName: targetName,
            types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(md);
          await writable.close();
          setOutputBaseName(sanitizeBaseName(handle.name));
          setDownloadFeedback('saved');
          window.setTimeout(() => setDownloadFeedback('idle'), 1800);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          // Fall through to standard anchor download if SecurityError
        }
      }

      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = targetName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setDownloadFeedback('saved');
      window.setTimeout(() => setDownloadFeedback('idle'), 1800);
    } catch {
      setErrorMessage(t.saveError);
    }
  }, [
    selectedPaths.size,
    outputBaseName,
    userSettings.defaultFileName,
    buildMarkdown,
    t.saveError,
  ]);

  const hasProject = tree.length > 0 || Boolean(rootName);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white font-medium text-slate-900 dark:bg-[#0b1120] dark:text-slate-100">
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={handleFallbackFolderChange}
      />

      {/* Top Bar */}
      <header className="theme-header flex h-12 shrink-0 items-center justify-between gap-4 px-4">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="theme-brand text-[16px] leading-none whitespace-nowrap shrink-0">
            ReSnapper
          </h1>
          {rootName && (
            <>
              <span className="font-bold text-slate-300 dark:text-slate-600" aria-hidden="true">
                /
              </span>
              <span
                className="truncate font-mono text-xs font-bold text-slate-700 dark:text-slate-200"
                title={rootName}
              >
                {rootName}
              </span>
            </>
          )}
        </div>

        {hasProject && (
          <div className="theme-metrics-pill hidden md:flex items-center gap-2 font-mono text-xs font-bold tabular-nums whitespace-nowrap">
            <span>
              {metrics.selectedFiles.toLocaleString()} {t.filesUnit}
            </span>
            <span className="text-slate-300 dark:text-blue-400/50" aria-hidden="true">
              ·
            </span>
            <span>{formatBytes(metrics.totalBytes)}</span>
            <span className="text-slate-300 dark:text-blue-400/50" aria-hidden="true">
              ·
            </span>
            <span>
              {metrics.measuring
                ? t.measuring
                : `${metrics.totalChars.toLocaleString()} ${t.charsUnit}`}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="theme-btn inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
            <span>{t.userSettings}</span>
          </button>

          {hasProject && (
            <button
              type="button"
              onClick={handleOpenFolder}
              disabled={isLoadingProject}
              className="theme-btn inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isLoadingProject ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              )}
              <span>{t.change}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyMarkdown}
            disabled={!hasProject || metrics.selectedFiles === 0}
            className="theme-btn inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copyFeedback === 'copied' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                <span className="text-emerald-800 dark:text-emerald-300">{t.copied}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                <span>{t.copy}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            disabled={!hasProject || metrics.selectedFiles === 0}
            className="theme-btn-primary inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {downloadFeedback === 'saved' ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>{t.saved}</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>{t.save}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {errorMessage && (
        <div className="flex items-center justify-between border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs font-bold text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="rounded p-0.5 hover:bg-red-100 cursor-pointer dark:hover:bg-red-900/50"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 2-Column Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* Left: Tree */}
        <section className="flex min-h-0 flex-col border-b border-slate-300 bg-white lg:col-span-7 lg:border-r lg:border-b-0 xl:col-span-8 dark:border-slate-800 dark:bg-[#11192c]">
          <div className="theme-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div className="relative min-w-[160px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.filterPlaceholder}
                disabled={!hasProject}
                className="theme-input h-7 w-full rounded-md pr-7 pl-8 text-xs font-medium placeholder:text-slate-400 disabled:bg-slate-50 disabled:opacity-50 dark:placeholder:text-slate-500 dark:disabled:bg-slate-900/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-blue-700 cursor-pointer dark:text-slate-500 dark:hover:text-blue-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {hasProject && (
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={viewFilter}
                  onChange={(e) => setViewFilter(e.target.value as TreeViewFilter)}
                  aria-label="View filter"
                  className="theme-select h-7 rounded-md px-2 text-xs font-bold cursor-pointer"
                >
                  <option value="all">{t.viewAll}</option>
                  <option value="selected">{t.viewSelected}</option>
                  <option value="excluded">{t.viewExcluded}</option>
                </select>

                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleTreeAction(e.target.value);
                  }}
                  aria-label={t.actionLabel}
                  className="theme-select h-7 rounded-md px-2 text-xs font-bold cursor-pointer"
                >
                  <option value="" disabled>
                    {t.actionLabel}
                  </option>
                  <option value="selectAll">{t.selectAll}</option>
                  <option value="clearAll">{t.clearAll}</option>
                  <option value="expandAll">{t.expandAll}</option>
                  <option value="collapseAll">{t.collapseAll}</option>
                </select>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {!hasProject ? (
              <div className="flex h-full min-h-[280px] flex-col items-center justify-center px-6 text-center">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t.emptyTitle}
                </p>
                <div className="mt-4 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={handleOpenFolder}
                    className="theme-btn-primary theme-btn-lift inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-xs font-bold cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>{t.openFolder}</span>
                  </button>
                </div>
              </div>
            ) : (
              <FileTree
                nodes={tree}
                selectedPaths={selectedPaths}
                expandedPaths={expandedPaths}
                loadingPaths={loadingPaths}
                searchQuery={searchQuery}
                viewFilter={viewFilter}
                lang={lang}
                density={userSettings.treeDensity}
                showExclusionBadges={userSettings.showExclusionBadges}
                onToggleExpand={handleToggleExpand}
                onToggleFile={handleToggleFile}
                onToggleDirectory={handleToggleDirectory}
              />
            )}
          </div>
        </section>

        {/* Right: Rules + Settings + Output */}
        <aside className="theme-sidebar flex min-h-0 flex-col gap-5 overflow-y-auto p-4 lg:col-span-5 xl:col-span-4">
          {/* Exclusion Rules */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t.rulesHeading}
              </h2>
              {hasProject && (
                <span className="font-mono text-[11px] font-bold tabular-nums text-blue-700 dark:text-blue-400">
                  {hasGitignore ? `.gitignore (${gitignoreRules.length})` : t.noGitignore}
                </span>
              )}
            </div>

            <div className="theme-panel-static theme-panel-divider overflow-hidden rounded-lg">
              {rules.map((rule) => {
                const info = t.ruleNames[rule.id];
                return (
                  <div
                    key={rule.id}
                    className="theme-rule-row flex items-center justify-between gap-3 px-3 py-2"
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
                      onChange={() => handleToggleRule(rule.id)}
                      className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 dark:border-slate-600 dark:focus-visible:outline-blue-400"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Settings */}
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t.settingsHeading}
              </h2>
            </div>

            <div className="theme-panel-static overflow-hidden rounded-lg">
              <table className="theme-table w-full border-collapse text-xs">
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">
                      {t.fileNameLabel}
                    </th>
                    <td className="px-3 py-1.5">
                      <div className="theme-input-group flex h-7 items-center overflow-hidden rounded-md">
                        <input
                          type="text"
                          value={outputBaseName}
                          onChange={(e) => setOutputBaseName(e.target.value.replace(/\.md$/i, ''))}
                          onBlur={() =>
                            setOutputBaseName((prev) =>
                              sanitizeBaseName(prev, sanitizeBaseName(userSettings.defaultFileName)),
                            )
                          }
                          placeholder={sanitizeBaseName(userSettings.defaultFileName)}
                          className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-xs font-bold text-slate-900 focus:outline-none dark:text-slate-100"
                        />
                        <span className="theme-ext-badge flex h-full items-center px-2 font-mono text-xs font-bold select-none">
                          .md
                        </span>
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">
                      {t.treeHeaderLabel}
                    </th>
                    <td className="px-3 py-1.5">
                      <select
                        value={userSettings.includeTreeHeader ? 'include' : 'omit'}
                        onChange={(e) =>
                          updateUserSettings({ includeTreeHeader: e.target.value === 'include' })
                        }
                        className="theme-select h-7 w-full rounded-md px-2 text-xs font-bold cursor-pointer"
                      >
                        <option value="include">{t.includeTree}</option>
                        <option value="omit">{t.omitTree}</option>
                      </select>
                    </td>
                  </tr>
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">
                      {t.maxSizeLabel}
                    </th>
                    <td className="px-3 py-1.5">
                      <select
                        value={String(userSettings.maxFileBytes)}
                        onChange={(e) => handleMaxSizeChange(Number(e.target.value))}
                        className="theme-select h-7 w-full rounded-md px-2 font-mono text-xs font-bold cursor-pointer"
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
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Output Status */}
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t.statsHeading}
              </h2>
              <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                {`${sanitizeBaseName(outputBaseName, sanitizeBaseName(userSettings.defaultFileName))}.md`}
              </span>
            </div>

            <div className="theme-panel-static overflow-hidden rounded-lg">
              <table className="theme-table w-full border-collapse text-xs">
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">{t.statFiles}</th>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {metrics.selectedFiles.toLocaleString()} {t.filesUnit}
                    </td>
                  </tr>
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">{t.statExcluded}</th>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-slate-500 dark:text-slate-400">
                      {excludedCount.toLocaleString()} {t.filesUnit}
                    </td>
                  </tr>
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">{t.statSize}</th>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatBytes(metrics.totalBytes)}
                    </td>
                  </tr>
                  <tr>
                    <th className="w-28 px-3 py-2 text-left font-bold">{t.statChars}</th>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-blue-800 dark:text-blue-300">
                      {metrics.measuring
                        ? t.measuring
                        : `${metrics.totalChars.toLocaleString()} ${t.charsUnit}`}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </aside>
      </main>

      <UserSettingsModal
        isOpen={isSettingsOpen}
        settings={userSettings}
        rules={rules}
        ruleLabels={t.ruleNames}
        onClose={() => setIsSettingsOpen(false)}
        onUpdateSettings={updateUserSettings}
        onChangeMaxFileBytes={handleMaxSizeChange}
        onToggleRule={handleToggleRule}
        onResetAll={handleResetAllSettings}
      />
    </div>
  );
}
