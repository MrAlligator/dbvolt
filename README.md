# DBVolt

**DBVolt** is a lightweight, fast, native Windows SQL client combining the best workflows of **DBX**, **SSMS**, and **DBeaver** for **SQL Server**, **PostgreSQL**, **MySQL / MariaDB**, and **SQLite**.

## Highlights (Phase 1 — Core Studio)

- **Pure Desktop Security:** Built on sandboxed Electron IPC (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with zero exposed localhost web ports and Windows DPAPI (`safeStorage`) encrypted database credentials.
- **SSMS-Grade Query Workflow:**
  - Dialect-aware batch lexer (`GO` / `GO N` for SQL Server without breaking `TRY...CATCH` or `CREATE OR ALTER PROCEDURE` on semicolons; `$tag$...$tag$` dollar-quote support for PostgreSQL).
  - Pinned per-tab database sessions so `#temp` tables, `USE <db>`, and manual `BEGIN TRAN ... COMMIT/ROLLBACK` persist across runs, isolated from a shared background metadata pool.
  - Vertically **stacked virtualized multi-result grids** + dedicated **Messages** log (`PRINT` / `RAISE NOTICE` / clickable error lines).
  - SQL Server Login & Integrated **Windows Authentication**.
- **DBeaver-Grade Data Exploration:**
  - **Foreign Key Quick Jump (`↗`):** Peek or jump directly to referenced parent rows without writing manual `JOIN`s.
  - **Record / Value Inspector:** Right-hand vertical field inspector with automatic JSON pretty-printing.

## Development

```powershell
npm install
npm test
npm run dev
```

## Build Windows Package

```powershell
npm run build
npm run package:win
```

## License

MIT
