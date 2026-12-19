export type RuleId = 'depsBuild' | 'lockFiles' | 'binaryAssets' | 'envFiles' | 'gitignore';
export type ExclusionReason = RuleId | 'system';

export interface ExclusionRule {
  id: RuleId;
  enabled: boolean;
}

export interface GitignoreRule {
  raw: string;
  dirOnly: boolean;
  negated: boolean;
  regex: RegExp;
}

export interface TreeNode {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  children?: TreeNode[];
  excludedReason?: ExclusionReason;
  unexpanded?: boolean;
  size?: number;
  fileHandle?: FileSystemFileHandle;
  dirHandle?: FileSystemDirectoryHandle;
  fileObject?: File;
}

export interface CachedFileContent {
  text: string;
  chars: number;
  size: number;
  isBinary: boolean;
  tooLarge?: boolean;
}

export const INITIAL_RULES: ExclusionRule[] = [
  { id: 'depsBuild', enabled: true },
  { id: 'lockFiles', enabled: true },
  { id: 'binaryAssets', enabled: true },
  { id: 'envFiles', enabled: true },
  { id: 'gitignore', enabled: true },
];

const DEPS_BUILD_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  '.vite',
  '.turbo',
  '.parcel-cache',
  '.cache',
  'coverage',
  'target',
  'vendor',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.venv',
  'venv',
  '.tox',
  '.gradle',
  '.idea',
  '.vscode',
]);

const LOCK_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'cargo.lock',
  'gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'pipfile.lock',
  'flake.lock',
  'uv.lock',
  'podfile.lock',
  'packages.lock.json',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.bmp',
  '.ico',
  '.tiff',
  '.tif',
  '.svg',
  '.psd',
  '.ai',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.bz2',
  '.xz',
  '.7z',
  '.rar',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp3',
  '.mp4',
  '.wav',
  '.ogg',
  '.webm',
  '.mov',
  '.avi',
  '.mkv',
  '.flac',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.dat',
  '.wasm',
  '.pyc',
  '.pyo',
  '.class',
  '.jar',
  '.war',
  '.o',
  '.a',
  '.lib',
  '.sqlite',
  '.sqlite3',
  '.db',
  '.map',
]);

const SYSTEM_JUNK_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB safety cap per file

function escapeRegex(str: string): string {
  return str.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

export function parseGitignore(content: string): GitignoreRule[] {
  const rules: GitignoreRule[] = [];
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    let negated = false;
    let pattern = trimmed;
    if (pattern.startsWith('!')) {
      negated = true;
      pattern = pattern.slice(1).trim();
      if (!pattern) continue;
    }

    let dirOnly = false;
    if (pattern.endsWith('/')) {
      dirOnly = true;
      pattern = pattern.slice(0, -1);
    }

    if (pattern.startsWith('./')) {
      pattern = pattern.slice(2);
    }
    const anchoredToRoot = pattern.startsWith('/');
    if (anchoredToRoot) {
      pattern = pattern.slice(1);
    }
    if (!pattern) continue;

    const hasSlash = pattern.includes('/');
    const globRegex = pattern
      .split('**/')
      .map((part) =>
        part
          .split('**')
          .map((seg) => escapeRegex(seg).replace(/\\\*/g, '[^/]*').replace(/\?/g, '[^/]'))
          .join('.*'),
      )
      .join('(?:.*/)?');

    const regex =
      anchoredToRoot || hasSlash
        ? new RegExp(`^${globRegex}(?:/.*)?$`)
        : new RegExp(`(?:^|/)${globRegex}(?:/.*)?$`);

    rules.push({
      raw: trimmed,
      dirOnly,
      negated,
      regex,
    });
  }

  return rules;
}

export function matchesGitignore(
  relativePath: string,
  kind: 'file' | 'directory',
  gitignoreRules: GitignoreRule[],
): boolean {
  let matched = false;
  for (const rule of gitignoreRules) {
    if (rule.dirOnly && kind !== 'directory') {
      // If a file is inside an ignored directory, check if any parent directory matched
      const parts = relativePath.split('/');
      let ancestorMatched = false;
      for (let i = 1; i < parts.length; i++) {
        const ancestor = parts.slice(0, i).join('/');
        if (rule.regex.test(ancestor)) {
          ancestorMatched = true;
          break;
        }
      }
      if (!ancestorMatched) continue;
    } else if (!rule.regex.test(relativePath)) {
      continue;
    }

    matched = !rule.negated;
  }
  return matched;
}

export function getExclusionReason(
  name: string,
  relativePath: string,
  kind: 'file' | 'directory',
  enabledRules: Set<RuleId>,
  gitignoreRules: GitignoreRule[],
): ExclusionReason | undefined {
  const lowerName = name.toLowerCase();

  if (kind === 'directory') {
    if (enabledRules.has('depsBuild') && DEPS_BUILD_DIRS.has(lowerName)) {
      return 'depsBuild';
    }
    if (
      enabledRules.has('gitignore') &&
      gitignoreRules.length > 0 &&
      matchesGitignore(relativePath, 'directory', gitignoreRules)
    ) {
      return 'gitignore';
    }
    return undefined;
  }

  if (enabledRules.has('lockFiles') && LOCK_FILES.has(lowerName)) {
    return 'lockFiles';
  }

  if (enabledRules.has('envFiles')) {
    if (
      lowerName === '.env' ||
      lowerName.startsWith('.env.') ||
      lowerName.endsWith('.pem') ||
      lowerName.endsWith('.key') ||
      lowerName.endsWith('.p12') ||
      lowerName.endsWith('.pfx') ||
      lowerName === 'id_rsa' ||
      lowerName === 'id_ed25519'
    ) {
      return 'envFiles';
    }
  }

  if (enabledRules.has('binaryAssets')) {
    if (SYSTEM_JUNK_FILES.has(lowerName)) {
      return 'system';
    }
    const dotIdx = lowerName.lastIndexOf('.');
    if (dotIdx > 0) {
      const ext = lowerName.slice(dotIdx);
      if (BINARY_EXTENSIONS.has(ext)) {
        return 'binaryAssets';
      }
    }
  }

  if (
    enabledRules.has('gitignore') &&
    gitignoreRules.length > 0 &&
    matchesGitignore(relativePath, 'file', gitignoreRules)
  ) {
    return 'gitignore';
  }

  return undefined;
}

export function sortTreeNodes(nodes: TreeNode[]): TreeNode[] {
  return nodes.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export async function readDirectorySubtree(
  dirHandle: FileSystemDirectoryHandle,
  basePath: string,
  enabledRules: Set<RuleId>,
  gitignoreRules: GitignoreRule[],
): Promise<TreeNode[]> {
  const children: TreeNode[] = [];

  for await (const [name, handle] of dirHandle.entries()) {
    const relativePath = basePath ? `${basePath}/${name}` : name;

    if (handle.kind === 'directory') {
      const reason = getExclusionReason(name, relativePath, 'directory', enabledRules, gitignoreRules);
      if (reason) {
        // Do NOT recurse into excluded directories for speed
        children.push({
          name,
          path: relativePath,
          kind: 'directory',
          excludedReason: reason,
          unexpanded: true,
          dirHandle: handle,
        });
      } else {
        const subChildren = await readDirectorySubtree(handle, relativePath, enabledRules, gitignoreRules);
        children.push({
          name,
          path: relativePath,
          kind: 'directory',
          children: subChildren,
          unexpanded: false,
          dirHandle: handle,
        });
      }
    } else {
      const reason = getExclusionReason(name, relativePath, 'file', enabledRules, gitignoreRules);
      children.push({
        name,
        path: relativePath,
        kind: 'file',
        excludedReason: reason,
        fileHandle: handle,
      });
    }
  }

  return sortTreeNodes(children);
}

export async function loadProjectFromDirectoryPicker(
  rootHandle: FileSystemDirectoryHandle,
  enabledRules: Set<RuleId>,
): Promise<{
  rootName: string;
  nodes: TreeNode[];
  gitignoreRules: GitignoreRule[];
  hasGitignore: boolean;
}> {
  let gitignoreRules: GitignoreRule[] = [];
  let hasGitignore = false;

  try {
    const gitignoreHandle = await rootHandle.getFileHandle('.gitignore');
    const file = await gitignoreHandle.getFile();
    const content = await file.text();
    gitignoreRules = parseGitignore(content);
    hasGitignore = true;
  } catch {
    // No .gitignore at root
  }

  const nodes = await readDirectorySubtree(rootHandle, '', enabledRules, gitignoreRules);

  return {
    rootName: rootHandle.name,
    nodes,
    gitignoreRules,
    hasGitignore,
  };
}

export async function buildTreeFromFileList(
  fileList: FileList | File[],
  enabledRules: Set<RuleId>,
  existingGitignore?: { rules: GitignoreRule[]; found: boolean },
): Promise<{
  rootName: string;
  nodes: TreeNode[];
  gitignoreRules: GitignoreRule[];
  hasGitignore: boolean;
  rawFiles: Map<string, File>;
}> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    return {
      rootName: 'project',
      nodes: [],
      gitignoreRules: [],
      hasGitignore: false,
      rawFiles: new Map(),
    };
  }

  const firstPath = files[0].webkitRelativePath || files[0].name;
  const slashIdx = firstPath.indexOf('/');
  const rootName = slashIdx > 0 ? firstPath.slice(0, slashIdx) : 'project';

  const rawFiles = new Map<string, File>();
  let gitignoreFile: File | undefined;

  for (const file of files) {
    const rel = file.webkitRelativePath || file.name;
    const stripped = slashIdx > 0 && rel.startsWith(`${rootName}/`) ? rel.slice(rootName.length + 1) : rel;
    if (!stripped) continue;
    rawFiles.set(stripped, file);
    if (stripped === '.gitignore') {
      gitignoreFile = file;
    }
  }

  let gitignoreRules = existingGitignore?.rules ?? [];
  let hasGitignore = existingGitignore?.found ?? false;

  if (!existingGitignore && gitignoreFile) {
    try {
      const content = await gitignoreFile.text();
      gitignoreRules = parseGitignore(content);
      hasGitignore = true;
    } catch {
      // Ignore unreadable .gitignore
    }
  }

  const nodes = buildNodesFromRawFiles(rawFiles, '', enabledRules, gitignoreRules, true);

  return {
    rootName,
    nodes,
    gitignoreRules,
    hasGitignore,
    rawFiles,
  };
}

export function buildNodesFromRawFiles(
  rawFiles: Map<string, File>,
  targetDirPath: string,
  enabledRules: Set<RuleId>,
  gitignoreRules: GitignoreRule[],
  skipExcludedDirs: boolean,
): TreeNode[] {
  const prefix = targetDirPath ? `${targetDirPath}/` : '';
  const dirMap = new Map<string, Map<string, File>>();
  const directFiles: TreeNode[] = [];

  for (const [fullPath, file] of rawFiles.entries()) {
    if (prefix && !fullPath.startsWith(prefix)) continue;
    const rest = prefix ? fullPath.slice(prefix.length) : fullPath;
    if (!rest) continue;

    const idx = rest.indexOf('/');
    if (idx === -1) {
      const reason = getExclusionReason(rest, fullPath, 'file', enabledRules, gitignoreRules);
      directFiles.push({
        name: rest,
        path: fullPath,
        kind: 'file',
        excludedReason: reason,
        size: file.size,
        fileObject: file,
      });
    } else {
      const dirName = rest.slice(0, idx);
      let bucket = dirMap.get(dirName);
      if (!bucket) {
        bucket = new Map<string, File>();
        dirMap.set(dirName, bucket);
      }
      bucket.set(fullPath, file);
    }
  }

  const dirNodes: TreeNode[] = [];
  for (const [dirName, bucket] of dirMap.entries()) {
    const dirPath = prefix ? `${prefix}${dirName}` : dirName;
    const reason = getExclusionReason(dirName, dirPath, 'directory', enabledRules, gitignoreRules);

    if (reason && skipExcludedDirs) {
      dirNodes.push({
        name: dirName,
        path: dirPath,
        kind: 'directory',
        excludedReason: reason,
        unexpanded: true,
      });
    } else {
      const children = buildNodesFromRawFiles(bucket, dirPath, enabledRules, gitignoreRules, skipExcludedDirs);
      dirNodes.push({
        name: dirName,
        path: dirPath,
        kind: 'directory',
        excludedReason: reason,
        unexpanded: false,
        children,
      });
    }
  }

  return sortTreeNodes([...dirNodes, ...directFiles]);
}

export function collectDefaultSelectedPaths(nodes: TreeNode[], acc = new Set<string>()): Set<string> {
  for (const node of nodes) {
    if (node.excludedReason) continue;
    if (node.kind === 'file') {
      acc.add(node.path);
    } else if (node.children) {
      collectDefaultSelectedPaths(node.children, acc);
    }
  }
  return acc;
}

export function collectFilePathsInSubtree(
  nodes: TreeNode[],
  options?: { includeExcluded?: boolean },
  acc: string[] = [],
): string[] {
  const includeExcluded = options?.includeExcluded ?? false;
  for (const node of nodes) {
    if (!includeExcluded && node.excludedReason) continue;
    if (node.kind === 'file') {
      acc.push(node.path);
    } else if (node.children) {
      collectFilePathsInSubtree(node.children, options, acc);
    }
  }
  return acc;
}

export function collectAllNodeMap(nodes: TreeNode[], map = new Map<string, TreeNode>()): Map<string, TreeNode> {
  for (const node of nodes) {
    map.set(node.path, node);
    if (node.children) {
      collectAllNodeMap(node.children, map);
    }
  }
  return map;
}

export function countExcludedEntries(nodes: TreeNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.excludedReason) {
      count += 1;
    } else if (node.children) {
      count += countExcludedEntries(node.children);
    }
  }
  return count;
}

export function getDirectoryCheckState(
  node: TreeNode,
  selectedPaths: Set<string>,
): 'checked' | 'indeterminate' | 'unchecked' {
  if (!node.children || node.children.length === 0) {
    return 'unchecked';
  }

  const allFiles = collectFilePathsInSubtree(node.children, { includeExcluded: true });
  if (allFiles.length === 0) {
    return 'unchecked';
  }

  let selectedCount = 0;
  let eligibleCount = 0;
  for (const filePath of allFiles) {
    if (selectedPaths.has(filePath)) {
      selectedCount++;
    }
  }

  const nonExcludedFiles = collectFilePathsInSubtree(node.children, { includeExcluded: false });
  eligibleCount = nonExcludedFiles.length;

  if (selectedCount === 0) return 'unchecked';
  if (eligibleCount > 0 && selectedCount >= eligibleCount) {
    // Check if every non-excluded file is selected
    const allEligibleSelected = nonExcludedFiles.every((p) => selectedPaths.has(p));
    if (allEligibleSelected && selectedCount === allFiles.length) return 'checked';
    if (allEligibleSelected && nonExcludedFiles.length === selectedCount) return 'checked';
  }
  if (selectedCount === allFiles.length) return 'checked';
  return 'indeterminate';
}

export async function readNodeFileContent(
  node: TreeNode,
  maxBytes = MAX_TEXT_FILE_BYTES,
): Promise<CachedFileContent> {
  let file: File | undefined = node.fileObject;
  if (!file && node.fileHandle) {
    file = await node.fileHandle.getFile();
  }
  if (!file) {
    return { text: '', chars: 0, size: 0, isBinary: false };
  }

  if (maxBytes > 0 && file.size > maxBytes) {
    return {
      text: `[Omitted: exceeds ${formatBytes(maxBytes)} (${formatBytes(file.size)})]`,
      chars: 0,
      size: file.size,
      isBinary: false,
      tooLarge: true,
    };
  }

  // Quick binary check on first 4 KB
  const headSlice = file.slice(0, 4096);
  const headBuf = new Uint8Array(await headSlice.arrayBuffer());
  for (let i = 0; i < headBuf.length; i++) {
    if (headBuf[i] === 0) {
      return {
        text: '',
        chars: 0,
        size: file.size,
        isBinary: true,
      };
    }
  }

  const text = await file.text();
  return {
    text,
    chars: text.length,
    size: file.size,
    isBinary: false,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const EXT_TO_LANG: Record<string, string> = {
  ts: 'ts',
  tsx: 'tsx',
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  jsx: 'jsx',
  py: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  rb: 'ruby',
  php: 'php',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  html: 'html',
  htm: 'html',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  json: 'json',
  jsonc: 'jsonc',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'zsh',
  ps1: 'powershell',
  md: 'markdown',
  mdx: 'mdx',
  graphql: 'graphql',
  gql: 'graphql',
  prisma: 'prisma',
  proto: 'protobuf',
  r: 'r',
  dart: 'dart',
  lua: 'lua',
  zig: 'zig',
  ini: 'ini',
  conf: 'ini',
  txt: 'text',
};

function getFenceLang(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower === 'dockerfile') return 'dockerfile';
  if (lower === 'makefile') return 'makefile';
  if (lower.startsWith('.env')) return 'dotenv';
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return '';
  const ext = lower.slice(dot + 1);
  return EXT_TO_LANG[ext] ?? ext;
}

function getSafeFence(content: string): string {
  let maxRun = 2;
  const matches = content.match(/`{3,}/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > maxRun) maxRun = m.length;
    }
  }
  return '`'.repeat(maxRun + 1);
}

function buildAsciiTreeLines(
  nodes: TreeNode[],
  selectedPaths: Set<string>,
  prefix = '',
): string[] {
  // Filter to branches that contain at least one selected file
  const visibleNodes = nodes.filter((node) => {
    if (node.kind === 'file') return selectedPaths.has(node.path);
    if (!node.children) return false;
    const files = collectFilePathsInSubtree(node.children, { includeExcluded: true });
    return files.some((f) => selectedPaths.has(f));
  });

  const lines: string[] = [];
  visibleNodes.forEach((node, idx) => {
    const isLast = idx === visibleNodes.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    const childPrefix = prefix + (isLast ? '    ' : '│   ');

    if (node.kind === 'directory') {
      lines.push(`${prefix}${connector}${node.name}/`);
      if (node.children) {
        lines.push(...buildAsciiTreeLines(node.children, selectedPaths, childPrefix));
      }
    } else {
      lines.push(`${prefix}${connector}${node.name}`);
    }
  });

  return lines;
}

export function generateSnapshotMarkdown(
  rootName: string,
  nodes: TreeNode[],
  selectedPaths: Set<string>,
  contentCache: Map<string, CachedFileContent>,
  options?: {
    includeTreeHeader?: boolean;
    includeSummaryLine?: boolean;
    includeOmittedNotices?: boolean;
    trimTrailingWhitespace?: boolean;
  },
): string {
  const includeTreeHeader = options?.includeTreeHeader ?? true;
  const includeSummaryLine = options?.includeSummaryLine ?? false;
  const includeOmittedNotices = options?.includeOmittedNotices ?? true;
  const trimTrailingWhitespace = options?.trimTrailingWhitespace ?? false;

  const orderedFiles = collectFilePathsInSubtree(nodes, { includeExcluded: true }).filter((p) =>
    selectedPaths.has(p),
  );

  const sections: string[] = [`# ${rootName}`];

  if (includeSummaryLine) {
    let totalBytes = 0;
    let totalChars = 0;
    for (const p of orderedFiles) {
      const cached = contentCache.get(p);
      if (cached) {
        totalBytes += cached.size;
        totalChars += cached.chars;
      }
    }
    sections.push(
      '',
      `Files: ${orderedFiles.length.toLocaleString()} · Size: ${formatBytes(totalBytes)} · Chars: ${totalChars.toLocaleString()}`,
    );
  }

  if (includeTreeHeader) {
    const treeLines = [`${rootName}/`, ...buildAsciiTreeLines(nodes, selectedPaths)];
    sections.push('', '## Tree', '', '```text', ...treeLines, '```');
  }

  sections.push('', '## Files');

  for (const path of orderedFiles) {
    const cached = contentCache.get(path);
    const filename = path.split('/').pop() || path;
    const lang = getFenceLang(filename);

    if (cached && (cached.isBinary || cached.tooLarge) && !includeOmittedNotices) {
      continue;
    }

    sections.push('', `### \`${path}\``, '');

    if (!cached) {
      sections.push('```text', '[Not loaded]', '```');
    } else if (cached.isBinary) {
      sections.push('```text', `[Binary omitted: ${formatBytes(cached.size)}]`, '```');
    } else {
      let rawText = cached.text;
      if (trimTrailingWhitespace && !cached.tooLarge) {
        rawText = rawText
          .split(/\r?\n/)
          .map((line) => line.replace(/[ \t]+$/g, ''))
          .join('\n');
      }
      const fence = getSafeFence(rawText);
      const body = rawText.endsWith('\n') ? rawText.slice(0, -1) : rawText;
      sections.push(`${fence}${lang}`, body, fence);
    }
  }

  sections.push('');
  return sections.join('\n');
}
