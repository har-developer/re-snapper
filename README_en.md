English | [日本語](./README.md)

<br>

# ReSnapper

A tool for loading a local project folder and bundling it into a single Markdown or structured document.

Useful for sharing codebases with AI (LLMs) or documenting project structures.

<br>

* **Web Version (Browser-only)**: Available on this `main` branch—runs completely in your browser with no installation required.(https://re-snapper.har-k-sol-m-pg.workers.dev/)
* **Desktop App Version (Tauri v2)**: Prebuilt binaries for Windows, macOS, and Linux are available under [**Releases**](https://github.com/har-developer/re-snapper/releases) (source code is on the [desktop branch](https://github.com/har-developer/re-snapper/tree/desktop)).

<br>

---

<br>

## Features (Web Version)

All processing runs locally inside your browser—your source code is never uploaded to any external server.

<br>

* **Automatic Exclusion Rules**

  Automatically excludes build/dependency folders (`node_modules`, `.git`, `dist`, etc.), lock files, image/binary files, and `.env` or key files (`.pem`, `.key`, etc.).
  It also reads and applies rules from the root `.gitignore` file.

* **Tree View & Granular Selection**

  Supports directory/file-level tri-state checkboxes, filename search, and view filters (`All` / `Selected` / `Excluded`).
  Excluded folders can also be expanded and included manually when needed.

* **Output Customization & User Settings**

  Customize the output filename, toggle the ASCII directory tree header, and set the maximum size limit per file (100 KB – 50 MB / Full).
  Open **User Settings** to configure Light/Dark/System themes, language (`EN` / `JA`), tree row density, default expansion depth, summary lines, and whitespace trimming.

* **Real-time Metrics & Export**

  Calculates the selected file count, total size, and character count in real time.
  Copy the output to your clipboard or save it as a `.md` file with one click.

<br>

---

<br>

## Desktop App Version (Tauri)

Built with a Rust backend while preserving the clean Web UI, offering fast scanning and features tailored for large repositories.

Download installers and binaries from [**Releases**](https://github.com/har-developer/re-snapper/releases).

<br>

* **Supported Platforms**

  * **Windows**: `.exe` (NSIS installer) / `.msi`
  * **macOS**: `.dmg` (Apple Silicon `aarch64` / Intel `x64`)
  * **Linux**: `.AppImage` / `.deb` / `.rpm`

* **Desktop-only Features**

  * **Fast Rust Parallel Scanning & Full `.gitignore` Support**: Quickly traverses large codebases and respects `.gitignore` files across all subdirectories.
  * **Drag & Drop & Multi-folder Workspaces**: Drop folders directly onto the window, combine multiple folders into one workspace, and reopen recent projects.
  * **Custom Globs & Presets**: Add custom glob exclusion patterns (e.g., `**/*.test.ts`) and save/restore named presets of selections, rules, and output formats.
  * **Git Integration Tab**: Inspect branch status, select only uncommitted or `main`/`master` diff files with one click, and optionally embed `git diff`.
  * **7 Export Formats**: Choose from `Markdown (.md)`, `Markdown + TOC (.md)`, `Tree & Index Only (.md)`, `Structured XML (.xml)`, `JSON (.json)`, `JSON Lines (.jsonl)`, and `Plain Text (.txt)`.
  * **Large Project Handling & Security**: Direct streaming disk export, chunk/top-folder splitting, truncated fast preview, line numbering, and secret detection with automatic `[REDACTED]` masking.
  * **CLI Launch**: Open any folder directly from your terminal (e.g., `resnapper /path/to/project`).

<br>

> **First-launch Notes (Unsigned Builds)**
>
> * **Windows**: If SmartScreen ("Windows protected your PC") appears, click **More info → Run anyway**.
> * **macOS**: If Gatekeeper warns about an unidentified developer, **Right-click → Open** on first launch.
> * **Linux (`.AppImage`)**: Grant execute permission (`chmod +x`) before running.

<br>

---

<br>

## Usage (Running Web Version Locally)

1. Install dependencies:

```bash
npm install
```

<br>

2. Start the development server:

```bash
npm run dev
```

<br>

3. Open the local URL shown in your terminal in your browser, then click **Open folder** to select a project folder.

<br>

To build for production, run:

```bash
npm run build
```

<br>

---

<br>

##### You can download the latest desktop releases and check release notes on the [Releases](https://github.com/har-developer/re-snapper/releases) page.
