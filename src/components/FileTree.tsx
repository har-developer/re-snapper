import { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Loader2 } from 'lucide-react';
import {
  ExclusionReason,
  FileMetrics,
  formatBytes,
  getDirCheckState,
  SortBy,
  TreeNode,
} from '../types';
import type { TreeDensity } from '../utils/userSettings';

export type Lang = 'en' | 'ja';
export type TreeViewFilter = 'all' | 'selected' | 'excluded';

const REASON_LABELS: Record<ExclusionReason, string> = {
  depsBuild: 'Build',
  lockFiles: 'Lock',
  binaryAssets: 'Binary',
  envFiles: '.env',
  gitignore: '.gitignore',
  system: 'System',
  custom: 'Glob',
};

function TriStateCheckbox({
  state,
  disabled,
  onChange,
  ariaLabel,
}: {
  state: 'checked' | 'indeterminate' | 'unchecked';
  disabled?: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'indeterminate';
  }, [state]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'checked'}
      disabled={disabled}
      onChange={onChange}
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:focus-visible:outline-blue-400"
    />
  );
}

function sortAndFilterNodes(
  nodes: TreeNode[],
  query: string,
  viewFilter: TreeViewFilter,
  selectedPaths: Set<string>,
  sortBy: SortBy,
): TreeNode[] {
  const q = query.toLowerCase();

  const sortItems = (items: TreeNode[]) => {
    if (sortBy === 'name') return items;
    return [...items].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      if (a.kind === 'file') return (b.size ?? 0) - (a.size ?? 0);
      return a.name.localeCompare(b.name);
    });
  };

  const walk = (items: TreeNode[]): TreeNode[] => {
    const res: TreeNode[] = [];
    for (const item of items) {
      const matches = !q || item.path.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
      if (item.kind === 'file') {
        if (!matches) continue;
        if (viewFilter === 'selected' && !selectedPaths.has(item.path)) continue;
        if (viewFilter === 'excluded' && !item.excludedReason && selectedPaths.has(item.path)) continue;
        res.push(item);
      } else {
        const kids = item.children ? walk(item.children) : [];
        if (viewFilter === 'all') {
          if (matches || kids.length > 0) res.push({ ...item, children: kids.length > 0 ? kids : item.children });
        } else if (viewFilter === 'selected') {
          if (kids.length > 0) res.push({ ...item, children: kids });
        } else {
          const selfEx = Boolean(item.excludedReason) && matches;
          if (selfEx || kids.length > 0) res.push({ ...item, children: kids.length > 0 ? kids : item.children });
        }
      }
    }
    return sortItems(res);
  };

  return walk(nodes);
}

interface TreeRowProps {
  node: TreeNode;
  depth: number;
  selectedPaths: Set<string>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  metricsMap: Map<string, FileMetrics>;
  forceExpand: boolean;
  lang: Lang;
  density: TreeDensity;
  showExclusionBadges: boolean;
  onToggleExpand: (node: TreeNode) => void;
  onToggleFile: (node: TreeNode) => void;
  onToggleDirectory: (node: TreeNode, currentState: 'checked' | 'indeterminate' | 'unchecked') => void;
}

function TreeRow({
  node,
  depth,
  selectedPaths,
  expandedPaths,
  loadingPaths,
  metricsMap,
  forceExpand,
  lang,
  density,
  showExclusionBadges,
  onToggleExpand,
  onToggleFile,
  onToggleDirectory,
}: TreeRowProps) {
  const isDir = node.kind === 'directory';
  const isExpanded = forceExpand ? Boolean(node.children && node.children.length > 0) : expandedPaths.has(node.path);
  const isLoading = loadingPaths.has(node.path);
  const isExcluded = Boolean(node.excludedReason);
  const checkState = isDir
    ? getDirCheckState(node, selectedPaths)
    : selectedPaths.has(node.path)
      ? 'checked'
      : 'unchecked';

  const isGrayedOut = isExcluded && checkState === 'unchecked';
  const reasonText = node.excludedReason ? REASON_LABELS[node.excludedReason] : '';
  const skippedLabel = lang === 'en' ? 'skipped' : '未展開';
  const rowHeightClass = density === 'comfortable' ? 'h-8.5' : 'h-7';
  const secrets = metricsMap.get(node.path)?.secretCount ?? 0;

  return (
    <div>
      <div
        role="row"
        onClick={() => (isDir ? onToggleExpand(node) : onToggleFile(node))}
        style={{ paddingLeft: `${depth * 18 + 8}px` }}
        className={`theme-tree-row group flex ${rowHeightClass} cursor-pointer items-center justify-between gap-2 rounded-md pr-2.5 text-sm select-none ${
          isGrayedOut
            ? 'text-slate-400 dark:text-slate-500'
            : checkState === 'checked' && !isDir
              ? 'theme-tree-row-selected text-slate-900 dark:text-slate-100'
              : 'text-slate-900 dark:text-slate-100'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {isDir ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(node);
              }}
              aria-label={node.name}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-blue-100 hover:text-blue-800 dark:text-slate-400 dark:hover:bg-blue-900/40 dark:hover:text-blue-300"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
              ) : isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}

          <TriStateCheckbox
            state={checkState}
            disabled={isLoading}
            onChange={() => (isDir ? onToggleDirectory(node, checkState) : onToggleFile(node))}
            ariaLabel={node.name}
          />

          {isDir ? (
            isExpanded ? (
              <FolderOpen className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300 dark:text-slate-600' : 'text-blue-700 dark:text-blue-400'}`} />
            ) : (
              <Folder className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300 dark:text-slate-600' : 'text-blue-700 dark:text-blue-400'}`} />
            )
          ) : (
            <FileText className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300 dark:text-slate-600' : 'text-blue-600/70 dark:text-blue-400/80'}`} />
          )}

          <span
            className={`truncate font-mono text-[13px] ${isDir ? 'font-bold' : 'font-normal'} ${
              isGrayedOut ? 'line-through decoration-slate-300 dark:decoration-slate-600' : ''
            }`}
            title={node.path}
          >
            {node.name}
            {isDir ? '/' : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
          {secrets > 0 && (
            <span title={`${secrets} secret(s)`} className="inline-flex items-center gap-0.5 font-bold text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" />
              {secrets}
            </span>
          )}
          {showExclusionBadges && reasonText ? (
            <span className="font-sans font-medium whitespace-nowrap text-slate-400 dark:text-slate-500">
              {reasonText}
              {node.unexpanded ? ` · ${skippedLabel}` : ''}
            </span>
          ) : !isDir && node.size !== undefined ? (
            <span className="text-slate-400 tabular-nums dark:text-slate-500">{formatBytes(node.size)}</span>
          ) : null}
        </div>
      </div>

      {isDir && isExpanded && node.children && (
        <div>
          {node.children.length === 0 ? (
            <div style={{ paddingLeft: `${(depth + 1) * 18 + 36}px` }} className="py-1 text-xs font-medium text-slate-400 dark:text-slate-500">
              {lang === 'en' ? 'Empty' : '空'}
            </div>
          ) : (
            node.children.map((child) => (
              <TreeRow
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPaths={selectedPaths}
                expandedPaths={expandedPaths}
                loadingPaths={loadingPaths}
                metricsMap={metricsMap}
                forceExpand={forceExpand}
                lang={lang}
                density={density}
                showExclusionBadges={showExclusionBadges}
                onToggleExpand={onToggleExpand}
                onToggleFile={onToggleFile}
                onToggleDirectory={onToggleDirectory}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function FileTree({
  nodes,
  selectedPaths,
  expandedPaths,
  loadingPaths,
  metricsMap,
  searchQuery,
  viewFilter,
  sortBy,
  lang,
  density = 'compact',
  showExclusionBadges = true,
  onToggleExpand,
  onToggleFile,
  onToggleDirectory,
}: {
  nodes: TreeNode[];
  selectedPaths: Set<string>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  metricsMap: Map<string, FileMetrics>;
  searchQuery: string;
  viewFilter: TreeViewFilter;
  sortBy: SortBy;
  lang: Lang;
  density?: TreeDensity;
  showExclusionBadges?: boolean;
  onToggleExpand: (node: TreeNode) => void;
  onToggleFile: (node: TreeNode) => void;
  onToggleDirectory: (node: TreeNode, currentState: 'checked' | 'indeterminate' | 'unchecked') => void;
}) {
  const q = searchQuery.trim();
  const filtered = useMemo(
    () => sortAndFilterNodes(nodes, q, viewFilter, selectedPaths, sortBy),
    [nodes, q, viewFilter, selectedPaths, sortBy],
  );

  if (filtered.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-xs font-bold text-slate-500 dark:text-slate-400">
        {lang === 'en' ? 'No items' : '項目なし'}
      </div>
    );
  }

  return (
    <div role="tree" className="py-1">
      {filtered.map((node) => (
        <TreeRow
          key={node.path}
          node={node}
          depth={0}
          selectedPaths={selectedPaths}
          expandedPaths={expandedPaths}
          loadingPaths={loadingPaths}
          metricsMap={metricsMap}
          forceExpand={q.length > 0 || viewFilter !== 'all'}
          lang={lang}
          density={density}
          showExclusionBadges={showExclusionBadges}
          onToggleExpand={onToggleExpand}
          onToggleFile={onToggleFile}
          onToggleDirectory={onToggleDirectory}
        />
      ))}
    </div>
  );
}
