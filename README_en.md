English | [日本語](./README.md)

<br>

# ReSnapper

A tool for loading a local project folder and bundling it into a single Markdown (`.md`) file.

Useful for sharing codebases with AI (LLMs) or documenting project structures.

<br>

The source code currently available in this repository is the **Web version (browser-only)**.

A **Desktop app version** with more detailed controls and features is planned for future development, and will be published under **Releases** on this page once ready.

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

* **Output Customization**

  Customize the output filename, toggle the ASCII directory tree header, and set the maximum size limit per file (512 KB – 5 MB).

* **Real-time Metrics & Export**

  Calculates the selected file count, total size, and character count in real time.
  Copy the output to your clipboard or save it as a `.md` file with one click.

* **Language Switch**

  Switch the UI between English (`EN`) and Japanese (`JA`).

<br>

---

<br>

## Usage (Web Version)

To run the current Web version locally, follow these steps:

<br>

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

3. Open the local URL shown in your terminal in your browser, then click **Open** to select a project folder.

<br>

To build for production, run the following command:

```bash
npm run build
```

<br>

---

<br>

## Desktop App Version (Planned)

A **Desktop app version** with finer controls and additional features is currently planned.

<br>

* The desktop version's code and binaries are not yet prepared and are not available for download at this time.

* Once ready, the release files will be uploaded to the **Releases** section on the right side of this page.

<br>

---

<br>

##### You can check the latest version and future desktop app releases on the Releases page.
