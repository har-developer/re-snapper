export type RuleId = 'depsBuild' | 'lockFiles' | 'binaryAssets' | 'envFiles' | 'gitignore';
export type ExclusionReason = RuleId | 'system' | 'custom';
export type ExportFormat = 'markdown' | 'markdownToc' | 'treeIndex' | 'xml' | 'json' | 'jsonl' | 'text';
export type SortBy = 'name' | 'size';

export interface ExclusionRule {
  id: RuleId;
  enabled: boolean;
}

export interface TreeNode {
  name: string;
  path: string;
  absPath: string;
  kind: 'file' | 'directory';
  children?: TreeNode[];
  excludedReason?: ExclusionReason;
  unexpanded?: boolean;
  size?: number;
}

export interface ScanResponse {
  rootName: string;
  roots: string[];
  nodes: TreeNode[];
  gitignoreCount: number;
  isGitRepo: boolean;
}

export interface FileMetrics {
  path: string;
  size: number;
  chars: number;
  isBinary: boolean;
  tooLarge: boolean;
  secretCount: number;
}

export interface GitInfo {
  isRepo: boolean;
  branch: string;
  uncommittedFiles: string[];
  branchDiffFiles: string[];
}

export interface PreviewResult {
  chunks: string[];
  chunkLabels: string[];
  totalChars: number;
  secretHits: number;
  truncated: boolean;
}

export interface SaveExportResult {
  savedFiles: string[];
  totalChars: number;
  secretHits: number;
}

export interface PresetConfig {
  name: string;
  selectedPaths: string[];
  enabledRules: string[];
  customGlobs: string[];
  format: string;
}

export interface PersistedState {
  recentProjects: string[][];
  presets: Record<string, PresetConfig[]>;
}

export const INITIAL_RULES: ExclusionRule[] = [
  { id: 'depsBuild', enabled: true },
  { id: 'lockFiles', enabled: true },
  { id: 'binaryAssets', enabled: true },
  { id: 'envFiles', enabled: true },
  { id: 'gitignore', enabled: true },
];

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFormatExtension(fmt: ExportFormat): string {
  if (fmt === 'xml') return 'xml';
  if (fmt === 'json') return 'json';
  if (fmt === 'jsonl') return 'jsonl';
  if (fmt === 'text') return 'txt';
  return 'md';
}

export function collectSubtreeFiles(nodes: TreeNode[], includeExcluded = false, acc: string[] = []): string[] {
  for (const n of nodes) {
    if (!includeExcluded && n.excludedReason) continue;
    if (n.kind === 'file') acc.push(n.path);
    else if (n.children) collectSubtreeFiles(n.children, includeExcluded, acc);
  }
  return acc;
}

export function collectDefaultSelected(nodes: TreeNode[], acc = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.excludedReason) continue;
    if (n.kind === 'file') acc.add(n.path);
    else if (n.children) collectDefaultSelected(n.children, acc);
  }
  return acc;
}

export function getDirCheckState(node: TreeNode, selected: Set<string>): 'checked' | 'indeterminate' | 'unchecked' {
  if (!node.children || node.children.length === 0) return 'unchecked';
  const all = collectSubtreeFiles(node.children, true);
  if (all.length === 0) return 'unchecked';
  const selCount = all.filter((p) => selected.has(p)).length;
  if (selCount === 0) return 'unchecked';
  const eligible = collectSubtreeFiles(node.children, false);
  if (eligible.length > 0 && eligible.every((p) => selected.has(p)) && selCount === eligible.length) return 'checked';
  if (selCount === all.length) return 'checked';
  return 'indeterminate';
}
