import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Download,
  Eye,
  FolderOpen,
  FolderPlus,
  FolderSync,
  GitBranch,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { FileTree, Lang, TreeViewFilter } from './components/FileTree';
import { UserSettingsModal } from './components/UserSettingsModal';
import {
  collectDefaultSelected,
  collectSubtreeFiles,
  ExclusionRule,
  ExportFormat,
  FileMetrics,
  formatBytes,
  getFormatExtension,
  GitInfo,
  INITIAL_RULES,
  PersistedState,
  PresetConfig,
  PreviewResult,
  RuleId,
  SaveExportResult,
  ScanResponse,
  SortBy,
  TreeNode,
} from './types';
import {
  DEFAULT_USER_SETTINGS,
  loadUserSettings,
  resolveIsDark,
  saveUserSettings,
  UserSettings,
} from './utils/userSettings';

type SidebarTab = 'rules' | 'git' | 'output';

const DICT: Record<
  Lang,
  {
    userSettings: string;
    open: string;
    change: string;
    addFolder: string;
    reload: string;
    copy: string;
    copied: string;
    save: string;
    saved: string;
    preview: string;
    filterPlaceholder: string;
    viewAll: string;
    viewSelected: string;
    viewExcluded: string;
    sortName: string;
    sortSize: string;
    actionLabel: string;
    selectAll: string;
    clearAll: string;
    expandAll: string;
    collapseAll: string;
    gitUncommitted: string;
    gitBranch: string;
    emptyTitle: string;
    openFolder: string;
    tabRules: string;
    tabGit: string;
    tabOutput: string;
    rulesHeading: string;
    customGlobLabel: string;
    presetsHeading: string;
    gitStatusHeading: string;
    gitNotRepo: string;
    gitBranchLabel: string;
    gitUncommittedCount: string;
    gitBranchDiffCount: string;
    gitDiffLabel: string;
    gitSelectUncommitted: string;
    gitSelectBranch: string;
    formatLabel: string;
    lineNumLabel: string;
    maskSecretsLabel: string;
    chunkLabel: string;
    splitByDirLabel: string;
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
    statSecrets: string;
    filesUnit: string;
    charsUnit: string;
    copyChunk: string;
    previewTruncated: string;
    noGitignore: string;
    ruleNames: Record<RuleId, { label: string; desc: string }>;
  }
> = {
  en: {
    userSettings: 'User Settings',
    open: 'Open',
    change: 'Change',
    addFolder: 'Add',
    reload: 'Reload',
    copy: 'Copy',
    copied: 'Copied',
    save: 'Save',
    saved: 'Saved',
    preview: 'Preview',
    filterPlaceholder: 'Filter...',
    viewAll: 'View: All',
    viewSelected: 'View: Selected',
    viewExcluded: 'View: Excluded',
    sortName: 'Sort: Name',
    sortSize: 'Sort: Size',
    actionLabel: 'Actions',
    selectAll: 'Select all',
    clearAll: 'Clear all',
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    gitUncommitted: 'Git: Uncommitted',
    gitBranch: 'Git: vs main',
    emptyTitle: 'Pick or drop a folder to bundle',
    openFolder: 'Open folder',
    tabRules: 'Rules',
    tabGit: 'Git',
    tabOutput: 'Output',
    rulesHeading: 'Rules',
    customGlobLabel: 'Custom Globs',
    presetsHeading: 'Presets',
    gitStatusHeading: 'Repository',
    gitNotRepo: 'Not a Git repository (or no folder loaded).',
    gitBranchLabel: 'Branch',
    gitUncommittedCount: 'Uncommitted',
    gitBranchDiffCount: 'vs main/master',
    gitDiffLabel: 'Include Git Diff in output',
    gitSelectUncommitted: 'Select uncommitted files only',
    gitSelectBranch: 'Select branch diff files only',
    formatLabel: 'Format',
    lineNumLabel: 'Line numbers',
    maskSecretsLabel: 'Mask secrets',
    chunkLabel: 'Split size',
    splitByDirLabel: 'Split by top folder',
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
    statSecrets: 'Secret alerts',
    filesUnit: 'files',
    charsUnit: 'chars',
    copyChunk: 'Copy',
    previewTruncated: 'Truncated at 250k chars (use Save for full export)',
    noGitignore: 'No .gitignore',
    ruleNames: {
      depsBuild: { label: 'Build & Deps', desc: 'node_modules, .git, dist, target' },
      lockFiles: { label: 'Lock files', desc: 'package-lock.json, yarn.lock, Cargo.lock' },
      binaryAssets: { label: 'Images & Bin', desc: 'png, jpg, svg, pdf, wasm' },
      envFiles: { label: '.env & Keys', desc: '.env, .env.*, *.pem, *.key' },
      gitignore: { label: '.gitignore', desc: 'Apply all .gitignore rules' },
    },
  },
  ja: {
    userSettings: 'ユーザー設定',
    open: '開く',
    change: '変更',
    addFolder: '追加',
    reload: '再読込',
    copy: 'コピー',
    copied: 'コピー済',
    save: '保存',
    saved: '保存済',
    preview: 'プレビュー',
    filterPlaceholder: '検索...',
    viewAll: '表示: すべて',
    viewSelected: '表示: 選択中',
    viewExcluded: '表示: 除外',
    sortName: '並替: 名前',
    sortSize: '並替: サイズ',
    actionLabel: '操作',
    selectAll: '全選択',
    clearAll: '全解除',
    expandAll: '全展開',
    collapseAll: '全折畳',
    gitUncommitted: 'Git: 未コミットのみ',
    gitBranch: 'Git: main差分のみ',
    emptyTitle: 'フォルダを選択、またはここにドロップ',
    openFolder: 'フォルダ選択',
    tabRules: '除外ルール',
    tabGit: 'Git',
    tabOutput: '設定・出力',
    rulesHeading: '除外ルール',
    customGlobLabel: 'カスタム除外 (Glob)',
    presetsHeading: 'プリセット',
    gitStatusHeading: 'リポジトリ状態',
    gitNotRepo: 'Git リポジトリではないか、フォルダが未選択です。',
    gitBranchLabel: 'ブランチ',
    gitUncommittedCount: '未コミット',
    gitBranchDiffCount: 'main差分',
    gitDiffLabel: '出力に Git Diff を含める',
    gitSelectUncommitted: '未コミット変更のみ選択',
    gitSelectBranch: 'main/master 差分のみ選択',
    formatLabel: '出力形式',
    lineNumLabel: '行番号を付与',
    maskSecretsLabel: '機密情報をマスク',
    chunkLabel: '容量分割',
    splitByDirLabel: 'フォルダ別に分割',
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
    statSecrets: '機密警告',
    filesUnit: '件',
    charsUnit: '文字',
    copyChunk: 'コピー',
    previewTruncated: '先頭25万文字まで表示（全体は「保存」で出力）',
    noGitignore: '.gitignore なし',
    ruleNames: {
      depsBuild: { label: 'Build & Deps', desc: 'node_modules, .git, dist, target' },
      lockFiles: { label: 'Lock files', desc: 'package-lock.json, yarn.lock, Cargo.lock' },
      binaryAssets: { label: 'Images & Bin', desc: 'png, jpg, svg, pdf, wasm' },
      envFiles: { label: '.env & Keys', desc: '.env, .env.*, *.pem, *.key' },
      gitignore: { label: '.gitignore', desc: '全階層の .gitignore を適用' },
    },
  },
};

function sanitizeBaseName(raw: string, fallback = 'snapshot'): string {
  const stripped = raw.trim().replace(/\.(md|txt|json|jsonl|xml)$/i, '');
  return stripped || fallback;
}

function updateChildren(nodes: TreeNode[], targetPath: string, children: TreeNode[]): TreeNode[] {
  return nodes.map((n) => {
    if (n.path === targetPath) return { ...n, children, unexpanded: false };
    if (n.kind === 'directory' && n.children && targetPath.startsWith(`${n.path}/`)) {
      return { ...n, children: updateChildren(n.children, targetPath, children) };
    }
    return n;
  });
}

function collectNodeMaps(nodes: TreeNode[], map = new Map<string, TreeNode>()): Map<string, TreeNode> {
  for (const n of nodes) {
    map.set(n.path, n);
    if (n.children) collectNodeMaps(n.children, map);
  }
  return map;
}

function collectDefaultExpanded(nodes: TreeNode[], maxDepth = 1, depth = 0, acc = new Set<string>()): Set<string> {
  if (depth >= maxDepth) return acc;
  for (const n of nodes) {
    if (n.kind === 'directory' && !n.excludedReason && !n.unexpanded) {
      acc.add(n.path);
      if (n.children) collectDefaultExpanded(n.children, maxDepth, depth + 1, acc);
    }
  }
  return acc;
}

function collectAllDirs(nodes: TreeNode[], acc = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === 'directory' && !n.unexpanded) {
      acc.add(n.path);
      if (n.children) collectAllDirs(n.children, acc);
    }
  }
  return acc;
}

function countExcluded(nodes: TreeNode[]): number {
  return nodes.reduce((acc, n) => acc + (n.excludedReason ? 1 : n.children ? countExcluded(n.children) : 0), 0);
}

export default function App() {
  const [userSettings, setUserSettings] = useState<UserSettings>(() => loadUserSettings());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const lang = userSettings.lang;
  const t = DICT[lang];

  const [roots, setRoots] = useState<string[]>([]);
  const [rootName, setRootName] = useState('');
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [gitignoreCount, setGitignoreCount] = useState(0);
  const [gitInfo, setGitInfo] = useState<GitInfo>({
    isRepo: false,
    branch: '',
    uncommittedFiles: [],
    branchDiffFiles: [],
  });

  const [rules, setRules] = useState<ExclusionRule[]>(INITIAL_RULES);
  const [customGlobs, setCustomGlobs] = useState<string[]>([]);
  const [globInput, setGlobInput] = useState('');

  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<TreeViewFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('rules');

  const [outputBaseName, setOutputBaseName] = useState(() => sanitizeBaseName(loadUserSettings().defaultFileName));
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [lineNumbers, setLineNumbers] = useState(false);
  const [maskSecrets, setMaskSecrets] = useState(true);
  const [includeGitDiff, setIncludeGitDiff] = useState(false);
  const [chunkMaxChars, setChunkMaxChars] = useState(0);
  const [splitByDir, setSplitByDir] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [metricsMap, setMetricsMap] = useState<Map<string, FileMetrics>>(new Map());
  const [persisted, setPersisted] = useState<PersistedState>({ recentProjects: [], presets: {} });
  const [presetNameInput, setPresetNameInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const [previewChunkIdx, setPreviewChunkIdx] = useState(0);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    saveUserSettings(userSettings);
  }, [userSettings]);

  useEffect(() => {
    const applyTheme = () => {
      document.documentElement.classList.toggle('dark', resolveIsDark(userSettings.theme));
    };
    applyTheme();
    if (userSettings.theme !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [userSettings.theme]);

  const updateUserSettings = useCallback((patch: Partial<UserSettings>) => {
    setUserSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const nodeMap = useMemo(() => collectNodeMaps(tree), [tree]);
  const excludedCount = useMemo(() => countExcluded(tree), [tree]);
  const enabledRuleIds = useMemo(() => rules.filter((r) => r.enabled).map((r) => r.id), [rules]);
  const projectKey = roots.join('|');
  const projectPresets = persisted.presets[projectKey] ?? [];

  const latestRef = useRef({ roots, enabledRuleIds, customGlobs, selectedPaths, userSettings });
  latestRef.current = { roots, enabledRuleIds, customGlobs, selectedPaths, userSettings };

  const saveState = useCallback((next: PersistedState) => {
    setPersisted(next);
    void invoke('save_app_state', { state: next });
  }, []);

  const refreshGitInfo = useCallback(async (targetRoots: string[]) => {
    if (targetRoots.length === 0) return;
    const info = await invoke<GitInfo>('get_git_info', { roots: targetRoots });
    setGitInfo(info);
  }, []);

  const loadScan = useCallback(
    async (
      targetRoots: string[],
      ruleIds: string[],
      globs: string[],
      preserveSelection?: Set<string>,
    ) => {
      if (targetRoots.length === 0) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await invoke<ScanResponse>('scan_projects', {
          roots: targetRoots,
          enabledRules: ruleIds,
          customGlobs: globs,
        });
        const curSettings = latestRef.current.userSettings;
        setRoots(res.roots);
        setRootName(res.rootName);
        setTree(res.nodes);
        setGitignoreCount(res.gitignoreCount);
        setOutputBaseName((prev) =>
          curSettings.useFolderNameOnLoad
            ? res.rootName || sanitizeBaseName(curSettings.defaultFileName)
            : sanitizeBaseName(prev, sanitizeBaseName(curSettings.defaultFileName)),
        );

        if (preserveSelection) {
          const allMap = collectNodeMaps(res.nodes);
          setSelectedPaths(new Set(Array.from(preserveSelection).filter((p) => allMap.has(p))));
        } else {
          setSelectedPaths(collectDefaultSelected(res.nodes));
          setExpandedPaths(collectDefaultExpanded(res.nodes, curSettings.defaultExpandDepth));
        }
        setMetricsMap(new Map());
        void refreshGitInfo(res.roots);

        setPersisted((prev) => {
          const filtered = prev.recentProjects.filter((r) => r.join('|') !== res.roots.join('|'));
          const next = { ...prev, recentProjects: [res.roots, ...filtered].slice(0, 10) };
          void invoke('save_app_state', { state: next });
          return next;
        });
      } catch (e) {
        setErrorMsg(String(e));
      } finally {
        setIsLoading(false);
      }
    },
    [refreshGitInfo],
  );

  useEffect(() => {
    void invoke<PersistedState>('load_app_state').then(setPersisted);
    void invoke<string | null>('get_cli_target').then((cli) => {
      if (cli) void loadScan([cli], latestRef.current.enabledRuleIds, latestRef.current.customGlobs);
    });

    let unlistenDrop: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((ev) => {
        if (ev.payload.type === 'drop' && ev.payload.paths.length > 0) {
          void loadScan(ev.payload.paths, latestRef.current.enabledRuleIds, latestRef.current.customGlobs);
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      });

    return () => {
      if (unlistenDrop) unlistenDrop();
    };
  }, [loadScan]);

  useEffect(() => {
    const missing: [string, string][] = [];
    for (const p of selectedPaths) {
      if (!metricsMap.has(p)) {
        const node = nodeMap.get(p);
        if (node && node.kind === 'file') missing.push([node.path, node.absPath]);
      }
    }
    if (missing.length === 0) return;

    let cancelled = false;
    const batch = missing.slice(0, 300);
    void invoke<FileMetrics[]>('measure_files', { items: batch, maxBytes: userSettings.maxFileBytes }).then((list) => {
      if (cancelled) return;
      setMetricsMap((prev) => {
        const next = new Map(prev);
        for (const m of list) next.set(m.path, m);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedPaths, nodeMap, userSettings.maxFileBytes, metricsMap]);

  const summary = useMemo(() => {
    let bytes = 0;
    let chars = 0;
    let secrets = 0;
    for (const p of selectedPaths) {
      const m = metricsMap.get(p);
      if (m) {
        bytes += m.size;
        chars += m.chars;
        secrets += m.secretCount;
      } else {
        const node = nodeMap.get(p);
        if (node?.size) bytes += node.size;
      }
    }
    return { files: selectedPaths.size, bytes, chars, secrets };
  }, [selectedPaths, metricsMap, nodeMap]);

  const resolveRootPath = (absPath: string) =>
    roots.find((r) => absPath === r || absPath.startsWith(`${r}/`) || absPath.startsWith(`${r}\\`)) ?? roots[0];

  const handleOpenFolder = async (append: boolean) => {
    const picked = await open({ directory: true, multiple: true });
    if (!picked) return;
    const arr = Array.isArray(picked) ? picked : [picked];
    const nextRoots = append ? Array.from(new Set([...roots, ...arr])) : arr;
    await loadScan(nextRoots, enabledRuleIds, customGlobs);
  };

  const handleToggleExpand = async (node: TreeNode) => {
    if (node.kind !== 'directory') return;
    if (node.unexpanded) {
      setLoadingPaths((p) => new Set(p).add(node.path));
      try {
        const children = await invoke<TreeNode[]>('expand_excluded_dir', {
          absPath: node.absPath,
          relPath: node.path,
          rootPath: resolveRootPath(node.absPath),
          enabledRules: enabledRuleIds,
          customGlobs,
        });
        setTree((prev) => updateChildren(prev, node.path, children));
        setExpandedPaths((p) => new Set(p).add(node.path));
      } finally {
        setLoadingPaths((p) => {
          const n = new Set(p);
          n.delete(node.path);
          return n;
        });
      }
      return;
    }
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) next.delete(node.path);
      else next.add(node.path);
      return next;
    });
  };

  const handleToggleFile = (node: TreeNode) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) next.delete(node.path);
      else next.add(node.path);
      return next;
    });
  };

  const handleToggleDir = async (node: TreeNode, cur: 'checked' | 'indeterminate' | 'unchecked') => {
    let children = node.children;
    if (node.unexpanded) {
      children = await invoke<TreeNode[]>('expand_excluded_dir', {
        absPath: node.absPath,
        relPath: node.path,
        rootPath: resolveRootPath(node.absPath),
        enabledRules: enabledRuleIds,
        customGlobs,
      });
      setTree((prev) => updateChildren(prev, node.path, children!));
      setExpandedPaths((p) => new Set(p).add(node.path));
    }
    if (!children) return;
    if (cur !== 'unchecked') {
      const targets = collectSubtreeFiles(children, true);
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (const p of targets) next.delete(p);
        return next;
      });
    } else {
      const eligible = collectSubtreeFiles(children, false);
      const targets = eligible.length > 0 ? eligible : collectSubtreeFiles(children, true);
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (const p of targets) next.add(p);
        return next;
      });
    }
  };

  const selectGitFiles = (list: string[]) => {
    const valid = list.filter((f) => nodeMap.has(f));
    setSelectedPaths(new Set(valid));
  };

  const handleTreeAction = (action: string) => {
    if (action === 'selectAll') setSelectedPaths(collectDefaultSelected(tree));
    else if (action === 'clearAll') setSelectedPaths(new Set());
    else if (action === 'expandAll') setExpandedPaths(collectAllDirs(tree));
    else if (action === 'collapseAll') setExpandedPaths(new Set());
    else if (action === 'gitUncommitted') selectGitFiles(gitInfo.uncommittedFiles);
    else if (action === 'gitBranch') selectGitFiles(gitInfo.branchDiffFiles);
  };

  const handleToggleRule = async (ruleId: RuleId) => {
    const next = rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r));
    setRules(next);
    const ids = next.filter((r) => r.enabled).map((r) => r.id);
    if (roots.length > 0) await loadScan(roots, ids, customGlobs);
  };

  const handleMaxSizeChange = (bytes: number) => {
    updateUserSettings({ maxFileBytes: bytes });
    setMetricsMap(new Map());
  };

  const handleResetAllSettings = async () => {
    setUserSettings(DEFAULT_USER_SETTINGS);
    setMetricsMap(new Map());
    if (roots.length === 0) setOutputBaseName(DEFAULT_USER_SETTINGS.defaultFileName);
    setRules(INITIAL_RULES);
    if (roots.length > 0) {
      await loadScan(roots, INITIAL_RULES.map((r) => r.id), customGlobs);
    }
  };

  const buildExportOptions = () => {
    const ordered = collectSubtreeFiles(tree, true).filter((p) => selectedPaths.has(p));
    const pathMap: Record<string, string> = {};
    for (const p of ordered) {
      const n = nodeMap.get(p);
      if (n) pathMap[p] = n.absPath;
    }
    return {
      roots,
      rootName,
      selectedPaths: ordered,
      pathMap,
      format,
      lineNumbers,
      maskSecrets,
      includeTree: userSettings.includeTreeHeader,
      includeSummaryLine: userSettings.includeSummaryLine,
      includeOmittedNotices: userSettings.includeOmittedNotices,
      trimTrailingWhitespace: userSettings.trimTrailingWhitespace,
      includeGitDiff,
      maxFileBytes: userSettings.maxFileBytes,
      chunkMaxChars,
      splitByDir,
    };
  };

  const handleCopy = async () => {
    if (selectedPaths.size === 0 || isExporting) return;
    setErrorMsg(null);
    setIsExporting(true);
    try {
      const text = await invoke<string>('generate_clipboard_text', { opts: buildExportOptions() });
      await writeText(text);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 1800);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setIsExporting(false);
    }
  };

  const handleSave = async () => {
    if (selectedPaths.size === 0 || isExporting) return;
    setErrorMsg(null);
    const ext = getFormatExtension(format);
    const cleanBase = sanitizeBaseName(outputBaseName, sanitizeBaseName(userSettings.defaultFileName));
    const dest = await save({ defaultPath: `${cleanBase}.${ext}` });
    if (!dest) return;
    setIsExporting(true);
    try {
      const res = await invoke<SaveExportResult>('export_to_files', {
        basePath: dest,
        opts: buildExportOptions(),
      });
      setSaveFeedback(res.savedFiles.length > 1 ? `${t.saved} (${res.savedFiles.length})` : t.saved);
      setTimeout(() => setSaveFeedback(null), 2200);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setIsExporting(false);
    }
  };

  const handlePreview = async () => {
    if (selectedPaths.size === 0 || isExporting) return;
    setErrorMsg(null);
    setIsExporting(true);
    try {
      const res = await invoke<PreviewResult>('generate_preview', { opts: buildExportOptions() });
      setPreviewChunkIdx(0);
      setPreviewResult(res);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setIsExporting(false);
    }
  };

  const handleSavePreset = () => {
    const name = presetNameInput.trim();
    if (!name || !projectKey) return;
    const preset: PresetConfig = {
      name,
      selectedPaths: Array.from(selectedPaths),
      enabledRules: enabledRuleIds,
      customGlobs,
      format,
    };
    const nextList = [preset, ...projectPresets.filter((p) => p.name !== name)];
    saveState({ ...persisted, presets: { ...persisted.presets, [projectKey]: nextList } });
    setPresetNameInput('');
  };

  const handleApplyPreset = async (p: PresetConfig) => {
    const nextRules = INITIAL_RULES.map((r) => ({ ...r, enabled: p.enabledRules.includes(r.id) }));
    setRules(nextRules);
    setCustomGlobs(p.customGlobs);
    setFormat((p.format as ExportFormat) || 'markdown');
    await loadScan(roots, p.enabledRules, p.customGlobs, new Set(p.selectedPaths));
  };

  const hasProject = roots.length > 0;
  const activeExt = `.${getFormatExtension(format)}`;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white font-medium text-slate-900 dark:bg-[#0b1120] dark:text-slate-100">
      <header className="theme-header flex h-12 shrink-0 items-center justify-between gap-3 px-4">
        <div className="relative flex min-w-0 items-center gap-2">
          <h1 className="theme-brand shrink-0 text-[16px] leading-none">ReSnapper</h1>
          {rootName && (
            <>
              <span className="font-bold text-slate-300 dark:text-slate-600">/</span>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="truncate rounded px-1.5 py-0.5 font-mono text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer dark:text-slate-200 dark:hover:bg-slate-800"
                title={roots.join('\n')}
              >
                {rootName} ▾
              </button>
            </>
          )}
          {showHistory && persisted.recentProjects.length > 0 && (
            <div className="theme-panel-static absolute top-9 left-0 z-30 w-80 rounded-lg p-1.5">
              <div className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Recent Projects</div>
              {persisted.recentProjects.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setShowHistory(false);
                    void loadScan(r, enabledRuleIds, customGlobs);
                  }}
                  className="block w-full truncate rounded px-2 py-1.5 text-left font-mono text-xs hover:bg-blue-50 cursor-pointer dark:hover:bg-blue-900/30"
                  title={r.join(' + ')}
                >
                  {r.map((x) => x.split(/[\\/]/).pop()).join(' + ')}
                </button>
              ))}
            </div>
          )}
        </div>

        {hasProject && (
          <div className="theme-metrics-pill hidden items-center gap-2 font-mono text-xs font-bold tabular-nums md:flex">
            <span>{summary.files.toLocaleString()} {t.filesUnit}</span>
            <span className="text-slate-300 dark:text-blue-400/50">·</span>
            <span>{formatBytes(summary.bytes)}</span>
            {summary.chars > 0 && (
              <>
                <span className="text-slate-300 dark:text-blue-400/50">·</span>
                <span>{summary.chars.toLocaleString()} {t.charsUnit}</span>
              </>
            )}
            {summary.secrets > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" /> {summary.secrets}
              </span>
            )}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title={t.userSettings}
            aria-label={t.userSettings}
            className="theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0"
          >
            <Settings className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          </button>

          {hasProject && (
            <button
              type="button"
              onClick={() => void loadScan(roots, enabledRuleIds, customGlobs, selectedPaths)}
              disabled={isLoading}
              title={t.reload}
              aria-label={t.reload}
              className="theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 text-blue-700 dark:text-blue-400 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleOpenFolder(false)}
            disabled={isLoading}
            title={hasProject ? t.change : t.open}
            aria-label={hasProject ? t.change : t.open}
            className="theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-700 dark:text-blue-400" />
            ) : hasProject ? (
              <FolderSync className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            ) : (
              <FolderOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            )}
          </button>

          {hasProject && (
            <button
              type="button"
              onClick={() => void handleOpenFolder(true)}
              title={t.addFolder}
              aria-label={t.addFolder}
              className="theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0"
            >
              <FolderPlus className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handlePreview()}
            disabled={!hasProject || summary.files === 0 || isExporting}
            title={t.preview}
            aria-label={t.preview}
            className="theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0 disabled:opacity-40"
          >
            <Eye className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!hasProject || summary.files === 0 || isExporting}
            title={copyFeedback ? t.copied : t.copy}
            aria-label={t.copy}
            className={`theme-btn inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0 disabled:opacity-40 ${
              copyFeedback ? '!border-emerald-400 !bg-emerald-50 dark:!bg-emerald-950/60' : ''
            }`}
          >
            {copyFeedback ? (
              <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!hasProject || summary.files === 0 || isExporting}
            title={saveFeedback ?? t.save}
            aria-label={t.save}
            className={`theme-btn-primary inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md shrink-0 disabled:opacity-40 ${
              saveFeedback ? '!border-emerald-600 !bg-emerald-600' : ''
            }`}
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : saveFeedback ? (
              <Check className="h-4 w-4" />
            ) : (
              <Download className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="flex items-center justify-between border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs font-bold text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        <section className="flex min-h-0 flex-col border-b border-slate-300 bg-white lg:col-span-7 lg:border-r lg:border-b-0 xl:col-span-8 dark:border-slate-800 dark:bg-[#11192c]">
          <div className="theme-toolbar flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div className="relative min-w-[140px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.filterPlaceholder}
                disabled={!hasProject}
                className="theme-input h-7 w-full rounded-md pr-7 pl-8 text-xs font-medium"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {hasProject && (
              <div className="flex shrink-0 items-center gap-1.5">
                <select value={viewFilter} onChange={(e) => setViewFilter(e.target.value as TreeViewFilter)} className="theme-select h-7 cursor-pointer rounded-md px-2 text-xs font-bold">
                  <option value="all">{t.viewAll}</option>
                  <option value="selected">{t.viewSelected}</option>
                  <option value="excluded">{t.viewExcluded}</option>
                </select>
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} className="theme-select h-7 cursor-pointer rounded-md px-2 text-xs font-bold">
                  <option value="name">{t.sortName}</option>
                  <option value="size">{t.sortSize}</option>
                </select>
                <select
                  value=""
                  onChange={(e) => { if (e.target.value) handleTreeAction(e.target.value); }}
                  className="theme-select h-7 cursor-pointer rounded-md px-2 text-xs font-bold"
                >
                  <option value="" disabled>{t.actionLabel}</option>
                  <option value="selectAll">{t.selectAll}</option>
                  <option value="clearAll">{t.clearAll}</option>
                  <option value="expandAll">{t.expandAll}</option>
                  <option value="collapseAll">{t.collapseAll}</option>
                  {gitInfo.isRepo && <option value="gitUncommitted">{t.gitUncommitted}</option>}
                  {gitInfo.isRepo && <option value="gitBranch">{t.gitBranch}</option>}
                </select>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {!hasProject ? (
              <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-4 px-6 text-center">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{t.emptyTitle}</p>
                <button
                  type="button"
                  onClick={() => void handleOpenFolder(false)}
                  className="theme-btn-primary theme-btn-lift inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-4 text-xs font-bold"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t.openFolder}</span>
                </button>
                {persisted.recentProjects.length > 0 && (
                  <div className="mt-2 w-full max-w-sm space-y-1 text-left">
                    {persisted.recentProjects.slice(0, 4).map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => void loadScan(r, enabledRuleIds, customGlobs)}
                        className="theme-panel-static block w-full truncate rounded-md px-3 py-1.5 font-mono text-xs text-slate-700 hover:bg-blue-50 cursor-pointer dark:text-slate-200 dark:hover:bg-blue-900/30"
                      >
                        {r.join(' + ')}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <FileTree
                nodes={tree}
                selectedPaths={selectedPaths}
                expandedPaths={expandedPaths}
                loadingPaths={loadingPaths}
                metricsMap={metricsMap}
                searchQuery={searchQuery}
                viewFilter={viewFilter}
                sortBy={sortBy}
                lang={lang}
                density={userSettings.treeDensity}
                showExclusionBadges={userSettings.showExclusionBadges}
                onToggleExpand={(n) => void handleToggleExpand(n)}
                onToggleFile={handleToggleFile}
                onToggleDirectory={(n, s) => void handleToggleDir(n, s)}
              />
            )}
          </div>
        </section>

        <aside className="theme-sidebar flex min-h-0 flex-col overflow-y-auto p-4 lg:col-span-5 xl:col-span-4">
          <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900">
            {(['rules', 'git', 'output'] as SidebarTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSidebarTab(tab)}
                className={`cursor-pointer rounded-md py-1.5 text-xs font-bold transition-colors ${
                  sidebarTab === tab
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab === 'rules' ? t.tabRules : tab === 'git' ? t.tabGit : t.tabOutput}
              </button>
            ))}
          </div>

          {sidebarTab === 'rules' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.rulesHeading}</h2>
                  {hasProject && (
                    <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-blue-400">
                      {gitignoreCount > 0 ? `.gitignore (${gitignoreCount})` : t.noGitignore}
                    </span>
                  )}
                </div>
                <div className="theme-panel-static theme-panel-divider overflow-hidden rounded-lg">
                  {rules.map((rule) => (
                    <label key={rule.id} className="theme-rule-row flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{t.ruleNames[rule.id].label}</div>
                        <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{t.ruleNames[rule.id].desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() => void handleToggleRule(rule.id)}
                        className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <h2 className="mb-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">{t.customGlobLabel}</h2>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={globInput}
                    onChange={(e) => setGlobInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && globInput.trim()) {
                        const next = Array.from(new Set([...customGlobs, globInput.trim()]));
                        setCustomGlobs(next);
                        setGlobInput('');
                        if (roots.length > 0) void loadScan(roots, enabledRuleIds, next);
                      }
                    }}
                    placeholder="**/*.test.ts, docs/**"
                    className="theme-input h-7 flex-1 rounded-md px-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!globInput.trim()) return;
                      const next = Array.from(new Set([...customGlobs, globInput.trim()]));
                      setCustomGlobs(next);
                      setGlobInput('');
                      if (roots.length > 0) void loadScan(roots, enabledRuleIds, next);
                    }}
                    className="theme-btn inline-flex h-7 cursor-pointer items-center rounded-md px-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                {customGlobs.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {customGlobs.map((g) => (
                      <span key={g} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900">
                        {g}
                        <button
                          type="button"
                          onClick={() => {
                            const next = customGlobs.filter((x) => x !== g);
                            setCustomGlobs(next);
                            if (roots.length > 0) void loadScan(roots, enabledRuleIds, next);
                          }}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {hasProject && (
                <div>
                  <h2 className="mb-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">{t.presetsHeading}</h2>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={presetNameInput}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      placeholder="Preset name..."
                      className="theme-input h-7 flex-1 rounded-md px-2 text-xs"
                    />
                    <button type="button" onClick={handleSavePreset} className="theme-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-bold">
                      <Bookmark className="h-3 w-3" /> Save
                    </button>
                  </div>
                  <div className="mt-2 space-y-1">
                    {projectPresets.map((p) => (
                      <div key={p.name} className="theme-panel-static flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs">
                        <button type="button" onClick={() => void handleApplyPreset(p)} className="flex-1 text-left font-bold text-blue-700 hover:underline cursor-pointer dark:text-blue-400">
                          {p.name} ({p.selectedPaths.length} files)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextList = projectPresets.filter((x) => x.name !== p.name);
                            saveState({ ...persisted, presets: { ...persisted.presets, [projectKey]: nextList } });
                          }}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {sidebarTab === 'git' && (
            <div className="space-y-4">
              {!gitInfo.isRepo ? (
                <div className="theme-panel-static rounded-lg p-4 text-xs text-slate-500 dark:text-slate-400">
                  {t.gitNotRepo}
                </div>
              ) : (
                <>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.gitStatusHeading}</h2>
                      <button
                        type="button"
                        onClick={() => void refreshGitInfo(roots)}
                        className="theme-btn inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-bold"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="theme-panel-static overflow-hidden rounded-lg">
                      <table className="theme-table w-full border-collapse text-xs">
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          <tr>
                            <th className="w-32 px-3 py-2 text-left font-bold">{t.gitBranchLabel}</th>
                            <td className="px-3 py-2 text-right font-mono font-bold text-blue-700 dark:text-blue-400">
                              <span className="inline-flex items-center gap-1">
                                <GitBranch className="h-3.5 w-3.5" />
                                {gitInfo.branch || 'HEAD'}
                              </span>
                            </td>
                          </tr>
                          <tr>
                            <th className="px-3 py-2 text-left font-bold">{t.gitUncommittedCount}</th>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              {gitInfo.uncommittedFiles.length} {t.filesUnit}
                            </td>
                          </tr>
                          <tr>
                            <th className="px-3 py-2 text-left font-bold">{t.gitBranchDiffCount}</th>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              {gitInfo.branchDiffFiles.length} {t.filesUnit}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={gitInfo.uncommittedFiles.length === 0}
                      onClick={() => selectGitFiles(gitInfo.uncommittedFiles)}
                      className="theme-btn flex h-8 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-xs font-bold disabled:opacity-40"
                    >
                      {t.gitSelectUncommitted} ({gitInfo.uncommittedFiles.length})
                    </button>
                    <button
                      type="button"
                      disabled={gitInfo.branchDiffFiles.length === 0}
                      onClick={() => selectGitFiles(gitInfo.branchDiffFiles)}
                      className="theme-btn flex h-8 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-xs font-bold disabled:opacity-40"
                    >
                      {t.gitSelectBranch} ({gitInfo.branchDiffFiles.length})
                    </button>
                  </div>

                  <label className="theme-panel-static theme-rule-row flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{t.gitDiffLabel}</span>
                    <input
                      type="checkbox"
                      checked={includeGitDiff}
                      onChange={(e) => setIncludeGitDiff(e.target.checked)}
                      className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer"
                    />
                  </label>
                </>
              )}
            </div>
          )}

          {sidebarTab === 'output' && (
            <div className="space-y-4">
              <div className="theme-panel-static overflow-hidden rounded-lg">
                <table className="theme-table w-full border-collapse text-xs">
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    <tr>
                      <th className="w-28 px-3 py-2 text-left font-bold">{t.fileNameLabel}</th>
                      <td className="px-3 py-1.5">
                        <div className="theme-input-group flex h-7 items-center overflow-hidden rounded-md">
                          <input
                            type="text"
                            value={outputBaseName}
                            onChange={(e) => setOutputBaseName(e.target.value.replace(/\.(md|txt|json|jsonl|xml)$/i, ''))}
                            onBlur={() => setOutputBaseName((prev) => sanitizeBaseName(prev, sanitizeBaseName(userSettings.defaultFileName)))}
                            className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-xs font-bold text-slate-900 focus:outline-none dark:text-slate-100"
                          />
                          <span className="theme-ext-badge flex h-full items-center px-2 font-mono text-xs font-bold select-none">
                            {activeExt}
                          </span>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.formatLabel}</th>
                      <td className="px-3 py-1.5">
                        <select value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)} className="theme-select h-7 w-full rounded-md px-2 text-xs font-bold">
                          <option value="markdown">Markdown (.md)</option>
                          <option value="markdownToc">Markdown + TOC (.md)</option>
                          <option value="treeIndex">Tree &amp; Index Only (.md)</option>
                          <option value="xml">Structured XML (.xml)</option>
                          <option value="json">JSON (.json)</option>
                          <option value="jsonl">JSON Lines (.jsonl)</option>
                          <option value="text">Plain Text (.txt)</option>
                        </select>
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.treeHeaderLabel}</th>
                      <td className="px-3 py-1.5">
                        <select
                          value={userSettings.includeTreeHeader ? 'include' : 'omit'}
                          onChange={(e) => updateUserSettings({ includeTreeHeader: e.target.value === 'include' })}
                          className="theme-select h-7 w-full rounded-md px-2 text-xs font-bold"
                        >
                          <option value="include">{t.includeTree}</option>
                          <option value="omit">{t.omitTree}</option>
                        </select>
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.maxSizeLabel}</th>
                      <td className="px-3 py-1.5">
                        <select
                          value={String(userSettings.maxFileBytes)}
                          onChange={(e) => handleMaxSizeChange(Number(e.target.value))}
                          className="theme-select h-7 w-full rounded-md px-2 font-mono text-xs font-bold"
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
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.chunkLabel}</th>
                      <td className="px-3 py-1.5">
                        <select value={chunkMaxChars} onChange={(e) => setChunkMaxChars(Number(e.target.value))} className="theme-select h-7 w-full rounded-md px-2 font-mono text-xs font-bold">
                          <option value={0}>No Split</option>
                          <option value={100000}>100k chars</option>
                          <option value={300000}>300k chars</option>
                          <option value={500000}>500k chars</option>
                          <option value={1000000}>1M chars</option>
                          <option value={5000000}>5M chars</option>
                          <option value={10000000}>10M chars</option>
                        </select>
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.splitByDirLabel}</th>
                      <td className="px-3 py-2 text-right">
                        <input type="checkbox" checked={splitByDir} onChange={(e) => setSplitByDir(e.target.checked)} className="theme-checkbox h-4 w-4 cursor-pointer" />
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.lineNumLabel}</th>
                      <td className="px-3 py-2 text-right">
                        <input type="checkbox" checked={lineNumbers} onChange={(e) => setLineNumbers(e.target.checked)} className="theme-checkbox h-4 w-4 cursor-pointer" />
                      </td>
                    </tr>
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">{t.maskSecretsLabel}</th>
                      <td className="px-3 py-2 text-right">
                        <input type="checkbox" checked={maskSecrets} onChange={(e) => setMaskSecrets(e.target.checked)} className="theme-checkbox h-4 w-4 cursor-pointer" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between">
                  <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.statsHeading}</h2>
                  <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                    {`${sanitizeBaseName(outputBaseName, sanitizeBaseName(userSettings.defaultFileName))}${activeExt}`}
                  </span>
                </div>
                <div className="theme-panel-static overflow-hidden rounded-lg">
                  <table className="theme-table w-full border-collapse text-xs">
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      <tr><th className="w-28 px-3 py-2 text-left font-bold">{t.statFiles}</th><td className="px-3 py-2 text-right font-mono font-bold">{summary.files.toLocaleString()} {t.filesUnit}</td></tr>
                      <tr><th className="px-3 py-2 text-left font-bold">{t.statExcluded}</th><td className="px-3 py-2 text-right font-mono font-bold text-slate-500 dark:text-slate-400">{excludedCount.toLocaleString()} {t.filesUnit}</td></tr>
                      <tr><th className="px-3 py-2 text-left font-bold">{t.statSize}</th><td className="px-3 py-2 text-right font-mono font-bold">{formatBytes(summary.bytes)}</td></tr>
                      <tr><th className="px-3 py-2 text-left font-bold">{t.statChars}</th><td className="px-3 py-2 text-right font-mono font-bold text-blue-800 dark:text-blue-300">{summary.chars.toLocaleString()} {t.charsUnit}</td></tr>
                      <tr>
                        <th className="px-3 py-2 text-left font-bold">{t.statSecrets}</th>
                        <td className={`px-3 py-2 text-right font-mono font-bold ${summary.secrets > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                          {summary.secrets}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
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
        onToggleRule={(id) => void handleToggleRule(id)}
        onResetAll={() => void handleResetAllSettings()}
      />

      {previewResult && (
        <div className="theme-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-6" onClick={() => setPreviewResult(null)}>
          <div className="theme-modal-surface flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl" onClick={(e) => e.stopPropagation()}>
            <div className="theme-toolbar flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-bold">
                <span>Preview ({previewResult.chunks.length})</span>
                <span className="text-blue-700 dark:text-blue-400">{previewResult.totalChars.toLocaleString()} {t.charsUnit}</span>
                {previewResult.truncated && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 font-sans text-[11px] text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                    {t.previewTruncated}
                  </span>
                )}
                {previewResult.chunks.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {previewResult.chunks.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setPreviewChunkIdx(i)}
                        className={`cursor-pointer rounded px-2 py-0.5 ${previewChunkIdx === i ? 'bg-blue-700 text-white' : 'border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'}`}
                      >
                        {previewResult.chunkLabels[i] ?? `Part ${i + 1}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void writeText(previewResult.chunks[previewChunkIdx] ?? '')}
                  className="theme-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2.5 text-xs font-bold"
                >
                  <Copy className="h-3.5 w-3.5" /> {t.copyChunk} {previewResult.chunkLabels[previewChunkIdx] ?? previewChunkIdx + 1}
                </button>
                <button type="button" onClick={() => setPreviewResult(null)} className="cursor-pointer rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {previewResult.chunks[previewChunkIdx] ?? ''}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
