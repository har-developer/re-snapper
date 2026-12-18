import { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Loader2 } from 'lucide-react';
import { ExclusionReason, getDirectoryCheckState, TreeNode } from '../utils/snapshot';

export type Lang = 'en' | 'ja';
export type TreeViewFilter = 'all' | 'selected' | 'excluded';

const REASON_LABELS: Record<Lang, Record<ExclusionReason, string>> = {
  en: {
    depsBuild: 'Build',
    lockFiles: 'Lock',
    binaryAssets: 'Binary',
    envFiles: '.env',
    gitignore: '.gitignore',
    system: 'System',
  },
  ja: {
    depsBuild: 'Build',
    lockFiles: 'Lock',
    binaryAssets: 'Binary',
    envFiles: '.env',
    gitignore: '.gitignore',
    system: 'System',
  },
};

interface TriStateCheckboxProps {
  state: 'checked' | 'indeterminate' | 'unchecked';
  disabled?: boolean;
  onChange: () => void;
  ariaLabel: string;
}

function TriStateCheckbox({ state, disabled, onChange, ariaLabel }: TriStateCheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = state === 'indeterminate';
    }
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
      className="theme-checkbox h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
}

interface FileTreeProps {
  nodes: TreeNode[];
  selectedPaths: Set<string>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  searchQuery: string;
  viewFilter: TreeViewFilter;
  lang: Lang;
  onToggleExpand: (node: TreeNode) => void;
  onToggleFile: (node: TreeNode) => void;
  onToggleDirectory: (node: TreeNode, currentState: 'checked' | 'indeterminate' | 'unchecked') => void;
}

function filterTreeNodes(
  nodes: TreeNode[],
  query: string,
  viewFilter: TreeViewFilter,
  selectedPaths: Set<string>,
): TreeNode[] {
  const q = query.toLowerCase();

  const walk = (items: TreeNode[]): TreeNode[] => {
    const result: TreeNode[] = [];
    for (const item of items) {
      const matchesQuery =
        !q || item.path.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);

      if (item.kind === 'file') {
        if (!matchesQuery) continue;
        if (viewFilter === 'selected' && !selectedPaths.has(item.path)) continue;
        if (viewFilter === 'excluded' && !item.excludedReason && selectedPaths.has(item.path)) continue;
        result.push(item);
      } else {
        const matchedChildren = item.children ? walk(item.children) : [];
        if (viewFilter === 'all') {
          if (matchesQuery || matchedChildren.length > 0) {
            result.push({
              ...item,
              children: matchedChildren.length > 0 ? matchedChildren : item.children,
            });
          }
        } else if (viewFilter === 'selected') {
          if (matchedChildren.length > 0) {
            result.push({ ...item, children: matchedChildren });
          }
        } else if (viewFilter === 'excluded') {
          const selfExcluded = Boolean(item.excludedReason) && matchesQuery;
          if (selfExcluded || matchedChildren.length > 0) {
            result.push({
              ...item,
              children: matchedChildren.length > 0 ? matchedChildren : item.children,
            });
          }
        }
      }
    }
    return result;
  };

  return walk(nodes);
}

interface TreeRowProps {
  node: TreeNode;
  depth: number;
  selectedPaths: Set<string>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  forceExpand: boolean;
  lang: Lang;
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
  forceExpand,
  lang,
  onToggleExpand,
  onToggleFile,
  onToggleDirectory,
}: TreeRowProps) {
  const isDir = node.kind === 'directory';
  const isExpanded = forceExpand
    ? Boolean(node.children && node.children.length > 0)
    : expandedPaths.has(node.path);
  const isLoading = loadingPaths.has(node.path);
  const isExcluded = Boolean(node.excludedReason);

  const checkState: 'checked' | 'indeterminate' | 'unchecked' = isDir
    ? getDirectoryCheckState(node, selectedPaths)
    : selectedPaths.has(node.path)
      ? 'checked'
      : 'unchecked';

  const isGrayedOut = isExcluded && checkState === 'unchecked';
  const reasonText = node.excludedReason ? REASON_LABELS[lang][node.excludedReason] : '';
  const skippedLabel = lang === 'en' ? 'skipped' : '未展開';

  return (
    <div>
      <div
        role="row"
        onClick={() => {
          if (isDir) {
            onToggleExpand(node);
          } else {
            onToggleFile(node);
          }
        }}
        style={{ paddingLeft: `${depth * 18 + 8}px` }}
        className={`theme-tree-row group flex h-7 cursor-pointer items-center justify-between gap-2 rounded-md pr-2.5 text-sm select-none ${
          isGrayedOut
            ? 'text-slate-400'
            : checkState === 'checked' && !isDir
              ? 'theme-tree-row-selected text-slate-900'
              : 'text-slate-900'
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
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-blue-100 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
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
            onChange={() => {
              if (isDir) {
                onToggleDirectory(node, checkState);
              } else {
                onToggleFile(node);
              }
            }}
            ariaLabel={node.name}
          />

          {isDir ? (
            isExpanded ? (
              <FolderOpen
                className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300' : 'text-blue-700'}`}
              />
            ) : (
              <Folder
                className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300' : 'text-blue-700'}`}
              />
            )
          ) : (
            <FileText
              className={`h-4 w-4 shrink-0 ${isGrayedOut ? 'text-slate-300' : 'text-blue-600/70'}`}
            />
          )}

          <span
            className={`truncate font-mono text-[13px] ${
              isDir ? 'font-bold' : 'font-normal'
            } ${isGrayedOut ? 'line-through decoration-slate-300' : ''}`}
            title={node.path}
          >
            {node.name}
            {isDir ? '/' : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {reasonText && (
            <span className="text-[11px] font-medium whitespace-nowrap text-slate-400">
              {reasonText}
              {node.unexpanded ? ` · ${skippedLabel}` : ''}
            </span>
          )}
        </div>
      </div>

      {isDir && isExpanded && node.children && (
        <div>
          {node.children.length === 0 ? (
            <div
              style={{ paddingLeft: `${(depth + 1) * 18 + 36}px` }}
              className="py-1 text-xs font-medium text-slate-400"
            >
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
                forceExpand={forceExpand}
                lang={lang}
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
  searchQuery,
  viewFilter,
  lang,
  onToggleExpand,
  onToggleFile,
  onToggleDirectory,
}: FileTreeProps) {
  const trimmedQuery = searchQuery.trim();
  const filteredNodes = useMemo(
    () => filterTreeNodes(nodes, trimmedQuery, viewFilter, selectedPaths),
    [nodes, trimmedQuery, viewFilter, selectedPaths],
  );

  if (filteredNodes.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-xs font-bold text-slate-500">
        {lang === 'en' ? 'No items' : '項目なし'}
      </div>
    );
  }

  return (
    <div role="tree" className="py-1">
      {filteredNodes.map((node) => (
        <TreeRow
          key={node.path}
          node={node}
          depth={0}
          selectedPaths={selectedPaths}
          expandedPaths={expandedPaths}
          loadingPaths={loadingPaths}
          forceExpand={trimmedQuery.length > 0 || viewFilter !== 'all'}
          lang={lang}
          onToggleExpand={onToggleExpand}
          onToggleFile={onToggleFile}
          onToggleDirectory={onToggleDirectory}
        />
      ))}
    </div>
  );
}
