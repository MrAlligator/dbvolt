<div align="center">

# ⚡ DBVolt

**Modern, Lightweight, & Secure Desktop SQL Studio**  
*Combining the speed of **DBX**, the query workflow of **SSMS**, the data exploration of **DBeaver**, and the visual DBA tools of **Navicat** — in one clean, native-feeling desktop app.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

**Supported Engines:** `SQL Server (MSSQL)` · `PostgreSQL` · `MySQL / MariaDB` · `SQLite` · `Oracle` · `DuckDB` · `ClickHouse` · `MongoDB` · `ODBC`

[**Download**](https://github.com/MrAlligator/dbvolt/releases/latest) · [**User Guide**](https://mralligator.github.io/dbvolt/guide.html) · [**Website**](https://mralligator.github.io/dbvolt/)

</div>

---

## Why DBVolt?

Most database clients force a trade-off: either heavy Java/web-server footprints that eat gigabytes of RAM, or bare-bones editors missing real DBA workflows.

**DBVolt** is built from the ground up on a sandboxed Electron + CodeMirror 6 + TanStack Virtual architecture so you get **instant tab switching**, **smooth virtualized grids**, and **enterprise-grade DBA tools** without spinning up local HTTP ports or bloated background services.

---

## User Guide

The [**DBVolt user guide**](https://mralligator.github.io/dbvolt/guide.html) covers everyday work in English and Bahasa Indonesia, with short video clips for connecting, running queries, editing data, building an `UPDATE`, and making a SQL dump.

You can also open it from the app: press `Ctrl+P` and choose **User Guide**. The guide is still growing and does not cover every feature yet.

*Panduan ini juga tersedia dalam Bahasa Indonesia. Klik **EN / ID** di bagian atas halaman.*

---

## Key Features

### 1. Security-First Desktop Architecture
- **Zero Exposed Localhost Ports:** Pure IPC communication with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- **Encrypted Credential Vault:** Passwords and AI API keys are encrypted at rest via OS-native secure storage (Windows DPAPI via Electron `safeStorage`).
- **Enterprise Connectivity:** Full support for **SSL/TLS** (custom CA cert & strict certificate verification), **SSH Tunneling**, **SQL Server Windows Integrated Authentication** (`msnodesqlv8`), **Linked Servers**, and per-connection **Read-Only Mode**.

### 2. Smart SQL Editor (CodeMirror 6)
- **Dialect-Aware Batch Execution:** Properly handles SQL Server `GO` / `GO N` batches (without breaking `TRY...CATCH` or `CREATE OR ALTER PROCEDURE` on semicolons) and PostgreSQL `$tag$...$tag$` dollar-quoting.
- **Pinned Per-Tab Sessions:** `#temp` tables, `USE <database>`, and manual `BEGIN TRAN ... COMMIT / ROLLBACK` persist across runs in the same tab, isolated from background metadata queries.
- **Intelligent Authoring:**
  - Context-aware autocomplete (tables, columns, aliases) + auto-aliasing.
  - Inline early error diagnostics & active statement block highlighting.
  - Auto-formatting (`Ctrl+Shift+F`), bracket/quote auto-closing, and **Ctrl+Click** on table names to jump straight to Object Detail.
  - **Multi-Database Execution** to run and compare a query across staging/trial and live databases.
  - **Split Editor** & **Copy as Framework Query Builder** from right-click context menu.

### 3. Smart Result Grid & Exploration
- **Virtualized Stacked Results + Split Result Panes:** Inspect multiple result sets side-by-side or stacked with configurable row limits, or switch to **Record View** and **Text View**.
- **Inline Cell Editing & Bulk Paste:** Double-click any cell to edit, copy/paste across selected cells, preview generated `UPDATE ... WHERE PK`, or export selection as `IN (...)` clauses.
- **Foreign Key Quick Jump (`↗`):** Peek or jump directly to referenced parent rows without writing manual `JOIN`s.
- **Record Inspector, Summary & Charts:** Right-hand vertical JSON/value inspector, statistical column summary, visual charts, and **Explain Plan** viewer.
- **Multi-Format Export:** Export results to **CSV**, **Excel (`.xls`)**, **JSON**, **Markdown**, or **SQL `INSERT` / `UPDATE`**.

### 4. Complete Visual DBA & Migration Toolkit
Accessible cleanly from the **Tools** menu or **Command Palette (`Ctrl+P`)**:
- **Schema Sync (Structure Diff):** Compare tables, columns, indexes, and constraints between two databases and generate ordered `CREATE` / `ALTER` / `DROP` migration scripts.
- **Data Transfer & PK Diff Sync:** Transfer rows across connections/dialects or compute `INSERT` / `UPDATE` diffs by Primary Key (with automatic truncation warnings).
- **Visual Query Builder:** Pick tables, auto-detect `JOIN` relationships, and build a `SELECT` or `UPDATE`. For an `UPDATE`, preview the old and new values before you run it. Right-click a query in the editor to open it in the builder.
- **ER Diagram Viewer:** Interactive entity-relationship diagrams from sidebar tables or directly from `JOIN` queries (showing selected columns).
- **Data Import Wizard:** Parse and map **CSV** or **JSON** files into target tables with column auto-mapping.
- **Backup / Dump & Restore:** Generate `.sql` schema + data dumps and restore SQL scripts transactionally, or use the native `pg_dump` / `mysqldump` tools for full PostgreSQL and MySQL backups.
- **Data Dictionary:** One-click **HTML** and **Markdown** schema documentation generator.
- **Global SQL Definition Search:** Search keywords across Stored Procedures, Views, Functions, and Triggers.

### 5. Built-In AI Assistant Sidebar (BYOK)
- Bring your own API key (**Gemini**, **OpenAI**, **Anthropic**, **Ollama**, or custom OpenAI-compatible endpoints).
- Reference live schema context using **`@table`** or **`@db`** mentions, or send selected SQL directly to AI.
- Dedicated modes for **SQL Generation**, **Query Explanation**, **Optimization**, and **Sample Data Generation**, complete with persistent chat history.

### 6. Fast Workspace & Bilingual UI
- **Explorer Pro:** Instant **Exact** vs **Similar** search, 1-click table opening, Query Vault, and execution History.
- **Object Detail Tabs:** View/edit table structure, Columns (with PK/Index badges), Constraints, Triggers, Foreign Keys, and full **DDL**.
- **Themes & Languages:** Calm Dark & Light themes, plus instant **English / Bahasa Indonesia** switching.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Enter` / `F5` | Execute current statement / selection |
| `Shift+F5` | Execute everything in the tab |
| `Ctrl+\` | Execute in a new result tab |
| `Ctrl+Shift+F` | Format SQL |
| `Ctrl+S` / `Ctrl+Shift+S` | Save script / Save As to disk |
| `Ctrl+T` / `Ctrl+O` | New Query Tab / Open `.sql` file |
| `Ctrl+P` | Open Command Palette (Quick Open tables, Vault, tools) |
| `Ctrl+B` | Show or hide the left panel |
| `Ctrl+K` | Toggle AI Assistant Sidebar |
| `Ctrl+,` | Open Settings |

---

## Development & Testing

### Prerequisites
- **Node.js** 20+ and **npm**
- Windows 10/11, 64-bit (primary target; see [Cross-Platform Builds](#building-installers))

### Setup & Run
```powershell
# 1. Install dependencies
npm install

# 2. Run typecheck & unit tests
npm run typecheck
npm test

# 3. Start Electron app in development mode
npm run dev
```

### Updating the User Guide
The guide is [`docs/guide.html`](docs/guide.html). When the interface changes, re-record its clips from the current code. This uses a sample database and a temporary profile:

```powershell
# All clips, in both languages
npm run guide:record

# One clip: connect, query, edit, builder or backup
npm run guide:record -- edit
```

---

## Building Installers

`electron-builder` is pre-configured in [`electron-builder.yml`](electron-builder.yml) for **Windows**, **Linux**, and **macOS**:

```powershell
# Windows (.exe NSIS installer -> release/)
npm run dist:win

# Windows unpacked portable folder -> release/win-unpacked/
npm run package:win

# Linux (.AppImage & .deb — run on Linux / WSL)
npm run dist:linux

# macOS (.dmg & .zip for x64 + arm64 — run on macOS)
npm run dist:mac
```

### Automated GitHub Releases
Pushing a version tag automatically builds all three platforms via [`.github/workflows/release.yml`](.github/workflows/release.yml) and attaches the installers to a draft **GitHub Release**:

```powershell
git tag vX.Y.Z
git push origin vX.Y.Z
```

---

## License

MIT — see [LICENSE](LICENSE).
