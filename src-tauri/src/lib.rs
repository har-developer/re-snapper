use globset::{Glob, GlobSet, GlobSetBuilder};
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ffi::OsStr;
use std::fs;
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
struct AppRuntime {
    cli_path: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub abs_path: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<TreeNode>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excluded_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unexpanded: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResponse {
    pub root_name: String,
    pub roots: Vec<String>,
    pub nodes: Vec<TreeNode>,
    pub gitignore_count: usize,
    pub is_git_repo: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileMetrics {
    pub path: String,
    pub size: u64,
    pub chars: usize,
    pub is_binary: bool,
    pub too_large: bool,
    pub secret_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitInfo {
    pub is_repo: bool,
    pub branch: String,
    pub uncommitted_files: Vec<String>,
    pub branch_diff_files: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub roots: Vec<String>,
    pub root_name: String,
    pub selected_paths: Vec<String>,
    pub path_map: HashMap<String, String>,
    pub format: String,
    pub line_numbers: bool,
    pub mask_secrets: bool,
    pub include_tree: bool,
    pub include_summary_line: bool,
    pub include_omitted_notices: bool,
    pub trim_trailing_whitespace: bool,
    pub include_git_diff: bool,
    pub max_file_bytes: u64,
    pub chunk_max_chars: usize,
    pub split_by_dir: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResult {
    pub chunks: Vec<String>,
    pub chunk_labels: Vec<String>,
    pub total_chars: usize,
    pub secret_hits: usize,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExportResult {
    pub saved_files: Vec<String>,
    pub total_chars: usize,
    pub secret_hits: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PresetConfig {
    pub name: String,
    pub selected_paths: Vec<String>,
    pub enabled_rules: Vec<String>,
    pub custom_globs: Vec<String>,
    pub format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    pub recent_projects: Vec<Vec<String>>,
    pub presets: HashMap<String, Vec<PresetConfig>>,
}

fn deps_build_set() -> HashSet<&'static str> {
    [
        "node_modules", ".git", ".svn", ".hg", "dist", "build", "out", ".next", ".nuxt",
        ".svelte-kit", ".astro", ".vite", ".turbo", ".parcel-cache", ".cache", "coverage",
        "target", "vendor", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
        ".venv", "venv", ".tox", ".gradle", ".idea", ".vscode",
    ]
    .into_iter()
    .collect()
}

fn lock_files_set() -> HashSet<&'static str> {
    [
        "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock",
        "cargo.lock", "gemfile.lock", "poetry.lock", "composer.lock", "pipfile.lock",
        "flake.lock", "uv.lock", "podfile.lock", "packages.lock.json",
    ]
    .into_iter()
    .collect()
}

fn binary_exts_set() -> HashSet<&'static str> {
    [
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico", ".tiff", ".tif",
        ".svg", ".psd", ".ai", ".pdf", ".zip", ".tar", ".gz", ".bz2", ".xz", ".7z", ".rar",
        ".woff", ".woff2", ".ttf", ".otf", ".eot", ".mp3", ".mp4", ".wav", ".ogg", ".webm",
        ".mov", ".avi", ".mkv", ".flac", ".exe", ".dll", ".so", ".dylib", ".bin", ".dat",
        ".wasm", ".pyc", ".pyo", ".class", ".jar", ".war", ".o", ".a", ".lib", ".sqlite",
        ".sqlite3", ".db", ".map",
    ]
    .into_iter()
    .collect()
}

fn sys_junk_set() -> HashSet<&'static str> {
    [".ds_store", "thumbs.db", "desktop.ini"].into_iter().collect()
}

fn format_bytes_rs(bytes: u64) -> String {
    if bytes == 0 {
        "0 B".to_string()
    } else if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", (bytes as f64) / 1024.0)
    } else {
        format!("{:.2} MB", (bytes as f64) / (1024.0 * 1024.0))
    }
}

fn secret_regexes() -> &'static Vec<Regex> {
    static RE: OnceLock<Vec<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        [
            r"AKIA[0-9A-Z]{16}",
            r"sk-[a-zA-Z0-9_-]{20,}",
            r"gh[pousr]_[A-Za-z0-9_]{36,}",
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----",
            r#"(?i)(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"][^'"]{8,}['"]"#,
        ]
        .iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    })
}

fn detect_and_mask_secrets(text: &str, do_mask: bool) -> (String, usize) {
    let mut count = 0usize;
    let mut out = text.to_string();
    for re in secret_regexes() {
        let hits = re.find_iter(&out).count();
        if hits > 0 {
            count += hits;
            if do_mask {
                out = re.replace_all(&out, "[REDACTED]").to_string();
            }
        }
    }
    (out, count)
}

fn compile_custom_globs(globs: &[String]) -> Option<GlobSet> {
    let mut builder = GlobSetBuilder::new();
    let mut any = false;
    for g in globs {
        let t = g.trim();
        if t.is_empty() {
            continue;
        }
        if let Ok(glob) = Glob::new(t) {
            builder.add(glob);
            any = true;
        }
    }
    if any {
        builder.build().ok()
    } else {
        None
    }
}

fn build_gitignores(root: &Path) -> (Vec<Gitignore>, usize) {
    let mut list = Vec::new();
    let mut rule_count = 0usize;
    let mut walk = ignore::WalkBuilder::new(root);
    walk.hidden(false)
        .git_ignore(false)
        .git_global(false)
        .git_exclude(false)
        .filter_entry(|e| {
            e.file_name() != OsStr::new("node_modules") && e.file_name() != OsStr::new(".git")
        });

    for entry in walk.build().flatten() {
        if entry.file_name() == OsStr::new(".gitignore")
            && entry.file_type().map(|t| t.is_file()).unwrap_or(false)
        {
            let dir = entry.path().parent().unwrap_or(root);
            let mut gb = GitignoreBuilder::new(dir);
            if gb.add(entry.path()).is_none() {
                if let Ok(gi) = gb.build() {
                    rule_count += (gi.num_ignores() + gi.num_whitelists()) as usize;
                    list.push(gi);
                }
            }
        }
    }
    list.sort_by_key(|gi| std::cmp::Reverse(gi.path().components().count()));
    (list, rule_count)
}

fn matches_any_gitignore(gitignores: &[Gitignore], abs_path: &Path, is_dir: bool) -> bool {
    for gi in gitignores {
        if abs_path == gi.path() || !abs_path.starts_with(gi.path()) {
            continue;
        }
        let m = gi.matched_path_or_any_parents(abs_path, is_dir);
        if m.is_ignore() {
            return true;
        }
        if m.is_whitelist() {
            return false;
        }
    }
    false
}

fn get_exclusion(
    name: &str,
    rel_path: &str,
    abs_path: &Path,
    is_dir: bool,
    enabled_rules: &HashSet<String>,
    gitignores: &[Gitignore],
    custom_globs: Option<&GlobSet>,
) -> Option<String> {
    let lower = name.to_lowercase();
    if let Some(gs) = custom_globs {
        if gs.is_match(rel_path) || gs.is_match(name) {
            return Some("custom".to_string());
        }
    }
    if is_dir {
        if enabled_rules.contains("depsBuild") && deps_build_set().contains(lower.as_str()) {
            return Some("depsBuild".to_string());
        }
        if enabled_rules.contains("gitignore") && matches_any_gitignore(gitignores, abs_path, true) {
            return Some("gitignore".to_string());
        }
        return None;
    }
    if enabled_rules.contains("lockFiles") && lock_files_set().contains(lower.as_str()) {
        return Some("lockFiles".to_string());
    }
    if enabled_rules.contains("envFiles")
        && (lower == ".env"
            || lower.starts_with(".env.")
            || lower.ends_with(".pem")
            || lower.ends_with(".key")
            || lower.ends_with(".p12")
            || lower.ends_with(".pfx")
            || lower == "id_rsa"
            || lower == "id_ed25519")
    {
        return Some("envFiles".to_string());
    }
    if enabled_rules.contains("binaryAssets") {
        if sys_junk_set().contains(lower.as_str()) {
            return Some("system".to_string());
        }
        if let Some(idx) = lower.rfind('.') {
            if idx > 0 && binary_exts_set().contains(&lower[idx..]) {
                return Some("binaryAssets".to_string());
            }
        }
    }
    if enabled_rules.contains("gitignore") && matches_any_gitignore(gitignores, abs_path, false) {
        return Some("gitignore".to_string());
    }
    None
}

fn sort_nodes(nodes: &mut Vec<TreeNode>) {
    nodes.sort_by(|a, b| match (a.kind.as_str(), b.kind.as_str()) {
        ("directory", "file") => std::cmp::Ordering::Less,
        ("file", "directory") => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
}

fn read_dir_tree(
    dir: &Path,
    base_rel: &str,
    enabled_rules: &HashSet<String>,
    gitignores: &[Gitignore],
    custom_globs: Option<&GlobSet>,
    skip_excluded_dirs: bool,
) -> Vec<TreeNode> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut nodes = Vec::new();
    for entry in entries.flatten() {
        let abs = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = if base_rel.is_empty() {
            name.clone()
        } else {
            format!("{base_rel}/{name}")
        };
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            let reason = get_exclusion(&name, &rel, &abs, true, enabled_rules, gitignores, custom_globs);
            if reason.is_some() && skip_excluded_dirs {
                nodes.push(TreeNode {
                    name,
                    path: rel,
                    abs_path: abs.to_string_lossy().to_string(),
                    kind: "directory".to_string(),
                    children: None,
                    excluded_reason: reason,
                    unexpanded: Some(true),
                    size: None,
                });
            } else {
                let children = read_dir_tree(&abs, &rel, enabled_rules, gitignores, custom_globs, skip_excluded_dirs);
                nodes.push(TreeNode {
                    name,
                    path: rel,
                    abs_path: abs.to_string_lossy().to_string(),
                    kind: "directory".to_string(),
                    children: Some(children),
                    excluded_reason: reason,
                    unexpanded: Some(false),
                    size: None,
                });
            }
        } else if ft.is_file() {
            let size = entry.metadata().map(|m| m.len()).ok();
            let reason = get_exclusion(&name, &rel, &abs, false, enabled_rules, gitignores, custom_globs);
            nodes.push(TreeNode {
                name,
                path: rel,
                abs_path: abs.to_string_lossy().to_string(),
                kind: "file".to_string(),
                children: None,
                excluded_reason: reason,
                unexpanded: None,
                size,
            });
        }
    }
    sort_nodes(&mut nodes);
    nodes
}

fn read_file_raw(abs_path: &Path, max_bytes: u64) -> (Option<String>, u64, bool, bool) {
    let Ok(meta) = fs::metadata(abs_path) else {
        return (None, 0, false, false);
    };
    let size = meta.len();
    if max_bytes > 0 && size > max_bytes {
        return (None, size, false, true);
    }
    let Ok(mut f) = fs::File::open(abs_path) else {
        return (None, size, false, false);
    };
    let mut head = [0u8; 4096];
    let n = f.read(&mut head).unwrap_or(0);
    if head[..n].contains(&0) {
        return (None, size, true, false);
    }
    match fs::read_to_string(abs_path) {
        Ok(text) => (Some(text), size, false, false),
        Err(_) => (None, size, true, false),
    }
}

fn format_body(text: &str, trim_ws: bool, line_numbers: bool) -> String {
    let trimmed = if trim_ws {
        text.lines()
            .map(|l| l.trim_end_matches([' ', '\t']))
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        text.to_string()
    };

    if line_numbers {
        let lines: Vec<&str> = trimmed.lines().collect();
        let width = lines.len().to_string().len().max(2);
        lines
            .iter()
            .enumerate()
            .map(|(i, l)| format!("{:>width$} | {}", i + 1, l, width = width))
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        trimmed
    }
}

fn get_fence_lang(filename: &str) -> &'static str {
    let lower = filename.to_lowercase();
    if lower == "dockerfile" { return "dockerfile"; }
    if lower == "makefile" { return "makefile"; }
    if lower.starts_with(".env") { return "dotenv"; }
    match lower.rsplit('.').next().unwrap_or("") {
        "ts" => "ts", "tsx" => "tsx", "js" | "mjs" | "cjs" => "js", "jsx" => "jsx",
        "rs" => "rust", "py" => "python", "go" => "go", "java" => "java", "kt" => "kotlin",
        "css" => "css", "scss" => "scss", "html" => "html", "vue" => "vue", "svelte" => "svelte",
        "json" => "json", "yaml" | "yml" => "yaml", "toml" => "toml", "xml" => "xml",
        "sql" => "sql", "sh" | "bash" => "bash", "md" => "markdown", "c" | "h" => "c",
        "cpp" | "hpp" => "cpp", "cs" => "csharp", "rb" => "ruby", "php" => "php",
        _ => "",
    }
}

fn safe_fence(content: &str) -> String {
    let mut max_run = 2usize;
    let mut cur = 0usize;
    for ch in content.chars() {
        if ch == '`' {
            cur += 1;
            max_run = max_run.max(cur);
        } else {
            cur = 0;
        }
    }
    "`".repeat(max_run + 1)
}

fn escape_xml_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn wrap_cdata(s: &str) -> String {
    format!("<![CDATA[{}]]>", s.replace("]]>", "]]]]><![CDATA[>"))
}

fn md_anchor(path: &str) -> String {
    path.to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string()
}

fn build_ascii_tree(root_name: &str, selected_paths: &[String]) -> String {
    #[derive(Default)]
    struct Dir<'a> {
        children: BTreeMap<&'a str, Dir<'a>>,
        is_file: bool,
    }
    let mut root = Dir::default();
    for p in selected_paths {
        let parts: Vec<&str> = p.split('/').collect();
        let mut cur = &mut root;
        for (i, part) in parts.iter().enumerate() {
            cur = cur.children.entry(part).or_default();
            if i == parts.len() - 1 {
                cur.is_file = true;
            }
        }
    }
    fn walk(d: &Dir<'_>, prefix: &str, out: &mut Vec<String>) {
        let len = d.children.len();
        for (idx, (name, child)) in d.children.iter().enumerate() {
            let last = idx + 1 == len;
            let conn = if last { "└── " } else { "├── " };
            let next_pref = format!("{}{}", prefix, if last { "    " } else { "│   " });
            if child.children.is_empty() && child.is_file {
                out.push(format!("{prefix}{conn}{name}"));
            } else {
                out.push(format!("{prefix}{conn}{name}/"));
                walk(child, &next_pref, out);
            }
        }
    }
    let mut lines = vec![format!("{root_name}/")];
    walk(&root, "", &mut lines);
    lines.join("\n")
}

fn collect_git_diff_text(roots: &[String]) -> String {
    let mut diffs = Vec::new();
    for r in roots {
        if let Ok(out) = Command::new("git").args(["-C", r, "diff", "HEAD"]).output() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                diffs.push(s);
            }
        }
    }
    diffs.join("\n\n")
}

fn format_ext(format: &str) -> &'static str {
    match format {
        "xml" => "xml",
        "json" => "json",
        "jsonl" => "jsonl",
        "text" => "txt",
        _ => "md",
    }
}

fn sanitize_suffix(s: &str) -> String {
    let out: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() { "root".to_string() } else { trimmed.to_string() }
}

#[allow(dead_code)]
struct PreparedEntry {
    path: String,
    body: Option<String>,
    size: u64,
    lines: usize,
    chars: usize,
    secrets: usize,
}

fn prepare_batch(paths: &[&String], opts: &ExportOptions) -> Vec<PreparedEntry> {
    paths
        .par_iter()
        .map(|rel| {
            let Some(abs) = opts.path_map.get(*rel) else {
                return PreparedEntry {
                    path: (*rel).clone(),
                    body: Some("[Missing path]".to_string()),
                    size: 0,
                    lines: 0,
                    chars: 0,
                    secrets: 0,
                };
            };
            let (text_opt, size, is_bin, too_large) = read_file_raw(Path::new(abs), opts.max_file_bytes);
            if too_large {
                let body = if opts.include_omitted_notices {
                    Some(format!("[Omitted: exceeds limit ({})]", format_bytes_rs(size)))
                } else {
                    None
                };
                return PreparedEntry { path: (*rel).clone(), body, size, lines: 0, chars: 0, secrets: 0 };
            }
            if is_bin {
                let body = if opts.include_omitted_notices {
                    Some(format!("[Binary omitted: {}]", format_bytes_rs(size)))
                } else {
                    None
                };
                return PreparedEntry { path: (*rel).clone(), body, size, lines: 0, chars: 0, secrets: 0 };
            }
            let Some(raw_text) = text_opt else {
                return PreparedEntry {
                    path: (*rel).clone(),
                    body: Some("[Unreadable]".to_string()),
                    size,
                    lines: 0,
                    chars: 0,
                    secrets: 0,
                };
            };
            let chars = raw_text.chars().count();
            let lines = raw_text.lines().count();
            let (masked, hits) = detect_and_mask_secrets(&raw_text, opts.mask_secrets);
            let formatted = format_body(&masked, opts.trim_trailing_whitespace, opts.line_numbers);
            PreparedEntry {
                path: (*rel).clone(),
                body: Some(formatted),
                size,
                lines,
                chars,
                secrets: hits,
            }
        })
        .collect()
}

fn build_part_header(
    opts: &ExportOptions,
    part_paths: &[String],
    tree_str: &str,
    diff_str: &str,
    total_bytes: u64,
    toc_md: &str,
) -> String {
    let mut h = String::new();
    match opts.format.as_str() {
        "jsonl" => {
            let meta = serde_json::json!({
                "type": "meta",
                "root": opts.root_name,
                "fileCount": part_paths.len(),
                "totalBytes": total_bytes,
                "tree": if opts.include_tree { serde_json::Value::String(tree_str.to_string()) } else { serde_json::Value::Null },
                "gitDiff": if !diff_str.is_empty() { serde_json::Value::String(diff_str.to_string()) } else { serde_json::Value::Null },
            });
            h.push_str(&serde_json::to_string(&meta).unwrap_or_default());
            h.push('\n');
        }
        "json" => {
            let mut prefix = format!(
                "{{\n  \"root\": {},\n  \"fileCount\": {},\n  \"totalBytes\": {},\n",
                serde_json::to_string(&opts.root_name).unwrap_or_default(),
                part_paths.len(),
                total_bytes
            );
            if opts.include_tree {
                prefix.push_str(&format!("  \"tree\": {},\n", serde_json::to_string(tree_str).unwrap_or_default()));
            }
            if !diff_str.is_empty() {
                prefix.push_str(&format!("  \"gitDiff\": {},\n", serde_json::to_string(diff_str).unwrap_or_default()));
            }
            prefix.push_str("  \"files\": [\n");
            h.push_str(&prefix);
        }
        "xml" => {
            h.push_str(&format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<repository name=\"{}\" files=\"{}\" size=\"{}\">\n",
                escape_xml_attr(&opts.root_name),
                part_paths.len(),
                total_bytes
            ));
            if opts.include_tree {
                h.push_str(&format!("  <tree>{}</tree>\n", wrap_cdata(tree_str)));
            }
            if !diff_str.is_empty() {
                h.push_str(&format!("  <gitDiff>{}</gitDiff>\n", wrap_cdata(diff_str)));
            }
            h.push_str("  <files>\n");
        }
        "text" => {
            h.push_str(&format!("# {}\n", opts.root_name));
            if opts.include_summary_line {
                h.push_str(&format!(
                    "\nFiles: {} · Size: {}\n",
                    part_paths.len(),
                    format_bytes_rs(total_bytes)
                ));
            }
            if opts.include_tree {
                h.push_str(&format!("\n[TREE]\n{tree_str}\n"));
            }
            if !diff_str.is_empty() {
                h.push_str(&format!("\n[GIT DIFF]\n{diff_str}\n"));
            }
        }
        _ => {
            h.push_str(&format!("# {}\n", opts.root_name));
            if opts.include_summary_line {
                h.push_str(&format!(
                    "\nFiles: {} · Size: {}\n",
                    part_paths.len(),
                    format_bytes_rs(total_bytes)
                ));
            }
            if opts.include_tree {
                h.push_str(&format!("\n## Tree\n\n```text\n{tree_str}\n```\n"));
            }
            if !toc_md.is_empty() {
                h.push_str(toc_md);
            }
            if !diff_str.is_empty() {
                h.push_str(&format!("\n## Git Diff\n\n```diff\n{diff_str}\n```\n"));
            }
            if opts.format != "treeIndex" {
                h.push_str("\n## Files\n");
            }
        }
    }
    h
}

fn build_part_footer(opts: &ExportOptions) -> &'static str {
    match opts.format.as_str() {
        "json" => "\n  ]\n}\n",
        "xml" => "  </files>\n</repository>\n",
        _ => "\n",
    }
}

fn format_entry_block(opts: &ExportOptions, entry: &PreparedEntry, is_first_in_part: bool) -> Option<String> {
    let body = entry.body.as_deref()?;
    Some(match opts.format.as_str() {
        "jsonl" => {
            let line = serde_json::json!({
                "type": "file",
                "path": entry.path,
                "size": entry.size,
                "lines": entry.lines,
                "content": body,
            });
            format!("{}\n", serde_json::to_string(&line).unwrap_or_default())
        }
        "json" => {
            let item = serde_json::json!({
                "path": entry.path,
                "size": entry.size,
                "lines": entry.lines,
                "content": body,
            });
            let prefix = if is_first_in_part { "    " } else { ",\n    " };
            format!("{prefix}{}", serde_json::to_string(&item).unwrap_or_default())
        }
        "xml" => {
            format!(
                "    <file path=\"{}\" size=\"{}\" lines=\"{}\">{}</file>\n",
                escape_xml_attr(&entry.path),
                entry.size,
                entry.lines,
                wrap_cdata(body)
            )
        }
        "text" => {
            format!("\n=== {} ===\n{}\n", entry.path, body)
        }
        _ => {
            let fname = entry.path.rsplit('/').next().unwrap_or(&entry.path);
            let lang = get_fence_lang(fname);
            let fence = safe_fence(body);
            let clean = body.strip_suffix('\n').unwrap_or(body);
            format!("\n### `{}`\n\n{fence}{lang}\n{clean}\n{fence}\n", entry.path)
        }
    })
}

fn build_toc_markdown(paths: &[String], path_map: &HashMap<String, String>) -> String {
    let mut out = String::from("\n## Table of Contents\n\n| File | Size |\n| --- | ---: |\n");
    for p in paths {
        let size = path_map
            .get(p)
            .and_then(|abs| fs::metadata(abs).ok())
            .map(|m| format_bytes_rs(m.len()))
            .unwrap_or_else(|| "-".to_string());
        out.push_str(&format!("| [`{p}`](#{}) | {size} |\n", md_anchor(p)));
    }
    out
}

fn group_paths(opts: &ExportOptions) -> Vec<(String, Vec<String>)> {
    if !opts.split_by_dir {
        return vec![("all".to_string(), opts.selected_paths.clone())];
    }
    let mut map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for p in &opts.selected_paths {
        let group = match p.split_once('/') {
            Some((top, _)) => top.to_string(),
            None => "root".to_string(),
        };
        map.entry(group).or_default().push(p.clone());
    }
    map.into_iter().collect()
}

enum SinkWriter {
    Memory {
        chunks: Vec<String>,
        labels: Vec<String>,
        cur_buf: String,
        cur_label: String,
        max_total_chars: Option<usize>,
        total_written: usize,
        truncated: bool,
    },
    Disk {
        base_stem: PathBuf,
        ext: String,
        saved_files: Vec<String>,
        cur_writer: Option<BufWriter<fs::File>>,
        total_written: usize,
    },
}

impl SinkWriter {
    fn open_part(&mut self, label: String, file_suffix: Option<&str>) -> Result<(), String> {
        match self {
            SinkWriter::Memory { cur_buf, cur_label, .. } => {
                *cur_buf = String::new();
                *cur_label = label;
                Ok(())
            }
            SinkWriter::Disk { base_stem, ext, saved_files, cur_writer, .. } => {
                let target = match file_suffix {
                    Some(suf) => PathBuf::from(format!("{}_{}.{}", base_stem.display(), sanitize_suffix(suf), ext)),
                    None => PathBuf::from(format!("{}.{}", base_stem.display(), ext)),
                };
                let f = fs::File::create(&target).map_err(|e| e.to_string())?;
                saved_files.push(target.to_string_lossy().to_string());
                *cur_writer = Some(BufWriter::with_capacity(128 * 1024, f));
                Ok(())
            }
        }
    }

    fn write_str(&mut self, s: &str) -> Result<bool, String> {
        match self {
            SinkWriter::Memory { cur_buf, max_total_chars, total_written, truncated, .. } => {
                if let Some(limit) = max_total_chars {
                    if *total_written >= *limit {
                        *truncated = true;
                        return Ok(false);
                    }
                    if cur_buf.len() + s.len() > *limit {
                        let remain = limit.saturating_sub(cur_buf.len());
                        let cut: String = s.chars().take(remain).collect();
                        *total_written += cut.chars().count();
                        cur_buf.push_str(&cut);
                        *truncated = true;
                        return Ok(false);
                    }
                }
                *total_written += s.chars().count();
                cur_buf.push_str(s);
                Ok(true)
            }
            SinkWriter::Disk { cur_writer, total_written, .. } => {
                if let Some(w) = cur_writer.as_mut() {
                    w.write_all(s.as_bytes()).map_err(|e| e.to_string())?;
                }
                *total_written += s.chars().count();
                Ok(true)
            }
        }
    }

    fn close_part(&mut self) -> Result<(), String> {
        match self {
            SinkWriter::Memory { chunks, labels, cur_buf, cur_label, .. } => {
                chunks.push(std::mem::take(cur_buf));
                labels.push(std::mem::take(cur_label));
                Ok(())
            }
            SinkWriter::Disk { cur_writer, .. } => {
                if let Some(mut w) = cur_writer.take() {
                    w.flush().map_err(|e| e.to_string())?;
                }
                Ok(())
            }
        }
    }
}

fn run_export_pipeline(opts: &ExportOptions, mut sink: SinkWriter) -> Result<(SinkWriter, usize), String> {
    let diff_str = if opts.include_git_diff {
        collect_git_diff_text(&opts.roots)
    } else {
        String::new()
    };
    let groups = group_paths(opts);
    let mut total_secrets = 0usize;

    let is_tree_only = opts.format == "treeIndex";
    let multi_group = groups.len() > 1;
    let footer = build_part_footer(opts);

    if is_tree_only {
        for (g_idx, (g_name, g_paths)) in groups.iter().enumerate() {
            let total_bytes: u64 = g_paths
                .iter()
                .filter_map(|p| opts.path_map.get(p).and_then(|a| fs::metadata(a).ok()).map(|m| m.len()))
                .sum();
            let tree_str = if opts.include_tree {
                build_ascii_tree(&opts.root_name, g_paths)
            } else {
                String::new()
            };
            let toc_md = build_toc_markdown(g_paths, &opts.path_map);
            let header = build_part_header(opts, g_paths, &tree_str, &diff_str, total_bytes, &toc_md);
            let suf = if multi_group { Some(g_name.as_str()) } else { None };
            sink.open_part(if multi_group { g_name.clone() } else { format!("Part {}", g_idx + 1) }, suf)?;
            sink.write_str(&header)?;
            sink.write_str(footer)?;
            sink.close_part()?;
        }
        return Ok((sink, 0));
    }

    let mut global_part_num = 1usize;

    for (g_name, g_paths) in &groups {
        let total_bytes: u64 = g_paths
            .iter()
            .filter_map(|p| opts.path_map.get(p).and_then(|a| fs::metadata(a).ok()).map(|m| m.len()))
            .sum();
        let tree_str = if opts.include_tree {
            build_ascii_tree(&opts.root_name, g_paths)
        } else {
            String::new()
        };
        let toc_md = if opts.format == "markdownToc" {
            build_toc_markdown(g_paths, &opts.path_map)
        } else {
            String::new()
        };
        let header = build_part_header(opts, g_paths, &tree_str, &diff_str, total_bytes, &toc_md);

        let use_size_split = opts.chunk_max_chars > 0;
        let init_suffix = if multi_group && use_size_split {
            Some(format!("{}_part{}", g_name, global_part_num))
        } else if multi_group {
            Some(g_name.clone())
        } else if use_size_split {
            Some(format!("part{global_part_num}"))
        } else {
            None
        };
        let init_label = if multi_group {
            g_name.clone()
        } else {
            format!("Part {global_part_num}")
        };

        sink.open_part(init_label, init_suffix.as_deref())?;
        let mut cur_part_len = header.len();
        let mut first_in_part = true;
        if !sink.write_str(&header)? {
            sink.write_str(footer)?;
            sink.close_part()?;
            break;
        }

        let mut stopped_early = false;
        for batch in g_paths.chunks(64) {
            let refs: Vec<&String> = batch.iter().collect();
            let entries = prepare_batch(&refs, opts);
            for entry in &entries {
                total_secrets += entry.secrets;
                if let Some(block) = format_entry_block(opts, entry, first_in_part) {
                    if use_size_split && !first_in_part && cur_part_len + block.len() + footer.len() > opts.chunk_max_chars {
                        sink.write_str(footer)?;
                        sink.close_part()?;
                        global_part_num += 1;
                        let next_suf = if multi_group {
                            format!("{}_part{}", g_name, global_part_num)
                        } else {
                            format!("part{global_part_num}")
                        };
                        let next_label = if multi_group {
                            format!("{g_name} #{global_part_num}")
                        } else {
                            format!("Part {global_part_num}")
                        };
                        sink.open_part(next_label, Some(&next_suf))?;
                        cur_part_len = header.len();
                        first_in_part = true;
                        if !sink.write_str(&header)? {
                            stopped_early = true;
                            break;
                        }
                        if let Some(reformatted) = format_entry_block(opts, entry, true) {
                            cur_part_len += reformatted.len();
                            first_in_part = false;
                            if !sink.write_str(&reformatted)? {
                                stopped_early = true;
                                break;
                            }
                        }
                    } else {
                        cur_part_len += block.len();
                        first_in_part = false;
                        if !sink.write_str(&block)? {
                            stopped_early = true;
                            break;
                        }
                    }
                }
            }
            if stopped_early {
                break;
            }
        }

        let _ = sink.write_str(footer);
        sink.close_part()?;
        global_part_num += 1;
        if stopped_early {
            break;
        }
    }

    Ok((sink, total_secrets))
}

#[tauri::command]
fn get_cli_target(state: State<'_, AppRuntime>) -> Option<String> {
    state.cli_path.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
async fn scan_projects(
    roots: Vec<String>,
    enabled_rules: Vec<String>,
    custom_globs: Vec<String>,
) -> Result<ScanResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if roots.is_empty() {
            return Err("No roots specified".to_string());
        }
        let rule_set: HashSet<String> = enabled_rules.into_iter().collect();
        let glob_set = compile_custom_globs(&custom_globs);
        let multi = roots.len() > 1;
        let mut total_gi = 0usize;
        let mut is_git = false;
        let mut top_nodes = Vec::new();

        for r in &roots {
            let p = PathBuf::from(r);
            if !p.is_dir() {
                continue;
            }
            if p.join(".git").exists() {
                is_git = true;
            }
            let (gis, gi_count) = build_gitignores(&p);
            total_gi += gi_count;
            let dir_name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "project".to_string());
            if multi {
                let children = read_dir_tree(&p, &dir_name, &rule_set, &gis, glob_set.as_ref(), true);
                top_nodes.push(TreeNode {
                    name: dir_name.clone(),
                    path: dir_name,
                    abs_path: r.clone(),
                    kind: "directory".to_string(),
                    children: Some(children),
                    excluded_reason: None,
                    unexpanded: Some(false),
                    size: None,
                });
            } else {
                top_nodes = read_dir_tree(&p, "", &rule_set, &gis, glob_set.as_ref(), true);
            }
        }

        let root_name = if multi {
            format!("Workspace ({})", roots.len())
        } else {
            Path::new(&roots[0])
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "project".to_string())
        };

        Ok(ScanResponse {
            root_name,
            roots,
            nodes: top_nodes,
            gitignore_count: total_gi,
            is_git_repo: is_git,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn expand_excluded_dir(
    abs_path: String,
    rel_path: String,
    root_path: String,
    enabled_rules: Vec<String>,
    custom_globs: Vec<String>,
) -> Result<Vec<TreeNode>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rule_set: HashSet<String> = enabled_rules.into_iter().collect();
        let glob_set = compile_custom_globs(&custom_globs);
        let (gis, _) = build_gitignores(Path::new(&root_path));
        read_dir_tree(
            Path::new(&abs_path),
            &rel_path,
            &rule_set,
            &gis,
            glob_set.as_ref(),
            false,
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn measure_files(items: Vec<(String, String)>, max_bytes: u64) -> Vec<FileMetrics> {
    tauri::async_runtime::spawn_blocking(move || {
        items
            .par_iter()
            .map(|(rel, abs)| {
                let (text_opt, size, is_binary, too_large) = read_file_raw(Path::new(abs), max_bytes);
                if let Some(text) = text_opt {
                    let chars = text.chars().count();
                    let (_, secret_count) = detect_and_mask_secrets(&text, false);
                    FileMetrics {
                        path: rel.clone(),
                        size,
                        chars,
                        is_binary: false,
                        too_large: false,
                        secret_count,
                    }
                } else {
                    FileMetrics {
                        path: rel.clone(),
                        size,
                        chars: 0,
                        is_binary,
                        too_large,
                        secret_count: 0,
                    }
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn get_git_info(roots: Vec<String>) -> GitInfo {
    tauri::async_runtime::spawn_blocking(move || {
        let multi = roots.len() > 1;
        let mut is_repo = false;
        let mut branch = String::new();
        let mut uncommitted = Vec::new();
        let mut branch_diff = Vec::new();

        for r in roots {
            let root_p = Path::new(&r);
            if !root_p.join(".git").exists() {
                continue;
            }
            is_repo = true;
            if branch.is_empty() {
                if let Ok(out) = Command::new("git").args(["-C", &r, "rev-parse", "--abbrev-ref", "HEAD"]).output() {
                    if out.status.success() {
                        branch = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    }
                }
            }
            let prefix = if multi {
                root_p
                    .file_name()
                    .map(|s| format!("{}/", s.to_string_lossy()))
                    .unwrap_or_default()
            } else {
                String::new()
            };

            let push_lines = |out: std::process::Output, dst: &mut Vec<String>| {
                let s = String::from_utf8_lossy(&out.stdout);
                for line in s.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        dst.push(format!("{prefix}{trimmed}"));
                    }
                }
            };

            if let Ok(out) = Command::new("git").args(["-C", &r, "diff", "--name-only", "HEAD"]).output() {
                push_lines(out, &mut uncommitted);
            }
            if let Ok(out) = Command::new("git")
                .args(["-C", &r, "ls-files", "--others", "--exclude-standard"])
                .output()
            {
                push_lines(out, &mut uncommitted);
            }

            let base = Command::new("git")
                .args(["-C", &r, "rev-parse", "--verify", "main"])
                .output()
                .map(|o| if o.status.success() { "main" } else { "master" })
                .unwrap_or("main");
            if let Ok(out) = Command::new("git")
                .args(["-C", &r, "diff", "--name-only", &format!("{base}...HEAD")])
                .output()
            {
                push_lines(out, &mut branch_diff);
            }
        }

        uncommitted.sort();
        uncommitted.dedup();
        branch_diff.sort();
        branch_diff.dedup();

        GitInfo {
            is_repo,
            branch,
            uncommitted_files: uncommitted,
            branch_diff_files: branch_diff,
        }
    })
    .await
    .unwrap_or(GitInfo {
        is_repo: false,
        branch: String::new(),
        uncommitted_files: Vec::new(),
        branch_diff_files: Vec::new(),
    })
}

#[tauri::command]
async fn generate_preview(opts: ExportOptions) -> Result<PreviewResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sink = SinkWriter::Memory {
            chunks: Vec::new(),
            labels: Vec::new(),
            cur_buf: String::new(),
            cur_label: String::new(),
            max_total_chars: Some(250_000),
            total_written: 0,
            truncated: false,
        };
        let (done, secret_hits) = run_export_pipeline(&opts, sink)?;
        match done {
            SinkWriter::Memory { chunks, labels, total_written, truncated, .. } => Ok(PreviewResult {
                chunks,
                chunk_labels: labels,
                total_chars: total_written,
                secret_hits,
                truncated,
            }),
            _ => unreachable!(),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn generate_clipboard_text(opts: ExportOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sink = SinkWriter::Memory {
            chunks: Vec::new(),
            labels: Vec::new(),
            cur_buf: String::new(),
            cur_label: String::new(),
            max_total_chars: Some(20_000_000),
            total_written: 0,
            truncated: false,
        };
        let (done, _) = run_export_pipeline(&opts, sink)?;
        match done {
            SinkWriter::Memory { chunks, truncated, .. } => {
                if truncated {
                    return Err("Output exceeds 20M chars for clipboard. Use Save or Split Chunks.".to_string());
                }
                Ok(chunks.into_iter().next().unwrap_or_default())
            }
            _ => unreachable!(),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_to_files(base_path: String, opts: ExportOptions) -> Result<SaveExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&base_path);
        let stem = p
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "snapshot".to_string());
        let parent = p.parent().unwrap_or_else(|| Path::new("."));
        let base_stem = parent.join(stem);
        let ext = p
            .extension()
            .map(|s| s.to_string_lossy().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format_ext(&opts.format).to_string());

        let sink = SinkWriter::Disk {
            base_stem,
            ext,
            saved_files: Vec::new(),
            cur_writer: None,
            total_written: 0,
        };
        let (done, secret_hits) = run_export_pipeline(&opts, sink)?;
        match done {
            SinkWriter::Disk { saved_files, total_written, .. } => Ok(SaveExportResult {
                saved_files,
                total_chars: total_written,
                secret_hits,
            }),
            _ => unreachable!(),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("state.json"))
}

#[tauri::command]
fn load_app_state(app: AppHandle) -> PersistedState {
    let Ok(path) = state_file_path(&app) else {
        return PersistedState::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn save_app_state(app: AppHandle, state: PersistedState) -> Result<(), String> {
    let path = state_file_path(&app)?;
    let json = serde_json::to_string_pretty(&state).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cli_arg = std::env::args().nth(1).and_then(|arg| {
        let p = PathBuf::from(&arg);
        p.canonicalize().ok().map(|c| c.to_string_lossy().to_string())
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppRuntime {
            cli_path: Mutex::new(cli_arg),
        })
        .invoke_handler(tauri::generate_handler![
            get_cli_target,
            scan_projects,
            expand_excluded_dir,
            measure_files,
            get_git_info,
            generate_preview,
            generate_clipboard_text,
            export_to_files,
            load_app_state,
            save_app_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
