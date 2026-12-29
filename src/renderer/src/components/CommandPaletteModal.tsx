import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookText,
  CircleHelp,
  Command,
  FilePlus2,
  FileSearch,
  FileUp,
  GitCompareArrows,
  HardDriveDownload,
  Repeat,
  Search,
  Settings,
  Sparkles,
  Table2,
  Workflow,
} from 'lucide-react';
import { useWorkspaceStore } from '../store/workspace-store';

interface PaletteEntry {
  id: string;
  title: string;
  subtitle: string;
  category: 'Tool' | 'Vault' | 'Object';
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPaletteModal(): React.JSX.Element | null {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const language = useWorkspaceStore((s) => s.language);
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const connections = useWorkspaceStore((s) => s.connections);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);

  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openSavedQueryInTab = useWorkspaceStore((s) => s.openSavedQueryInTab);
  const openObjectTab = useWorkspaceStore((s) => s.openObjectTab);
  const openSchemaSyncModal = useWorkspaceStore((s) => s.openSchemaSyncModal);
  const openDataDictionaryModal = useWorkspaceStore((s) => s.openDataDictionaryModal);
  const openVisualQueryBuilderModal = useWorkspaceStore((s) => s.openVisualQueryBuilderModal);
  const openDataTransferModal = useWorkspaceStore((s) => s.openDataTransferModal);
  const openDataImportModal = useWorkspaceStore((s) => s.openDataImportModal);
  const openBackupRestoreModal = useWorkspaceStore((s) => s.openBackupRestoreModal);
  const openDefinitionSearchModal = useWorkspaceStore((s) => s.openDefinitionSearchModal);
  const openGlobalDataSearchModal = useWorkspaceStore((s) => s.openGlobalDataSearchModal);
  const openDbAdvisorModal = useWorkspaceStore((s) => s.openDbAdvisorModal);
  const openMockDataModal = useWorkspaceStore((s) => s.openMockDataModal);
  const openUserPermissionsModal = useWorkspaceStore((s) => s.openUserPermissionsModal);
  const openWorkspaceBundleModal = useWorkspaceStore((s) => s.openWorkspaceBundleModal);
  const toggleAiSidebar = useWorkspaceStore((s) => s.toggleAiSidebar);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
    }
  }, [open]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeConnId = activeTab?.connectionId || connections[0]?.id || null;

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const tools: PaletteEntry[] = [
      {
        id: 'cmd-new-query',
        title: language === 'id' ? 'Tab Query Baru' : 'New Query Tab',
        subtitle: 'Ctrl+N',
        category: 'Tool',
        icon: <FilePlus2 className="h-3.5 w-3.5 text-sky-400" />,
        run: () => openNewTab(),
      },
      {
        id: 'cmd-schema-sync',
        title: 'Structure Synchronization (Schema Diff)',
        subtitle: language === 'id' ? 'Bandingkan struktur 2 DB & generate ALTER' : 'Compare schemas & generate ALTER',
        category: 'Tool',
        icon: <GitCompareArrows className="h-3.5 w-3.5 text-amber-400" />,
        run: () => openSchemaSyncModal(),
      },
      {
        id: 'cmd-data-dict',
        title: 'Data Dictionary (HTML / Markdown)',
        subtitle: language === 'id' ? 'Ekspor dokumentasi skema database' : 'Export schema documentation',
        category: 'Tool',
        icon: <BookText className="h-3.5 w-3.5 text-emerald-400" />,
        run: () => openDataDictionaryModal(),
      },
      {
        id: 'cmd-vqb',
        title: 'Visual Query Builder',
        subtitle: language === 'id' ? 'Susun SELECT / JOIN / WHERE secara visual' : 'Build SELECT / JOIN / WHERE visually',
        category: 'Tool',
        icon: <Workflow className="h-3.5 w-3.5 text-sky-400" />,
        run: () => openVisualQueryBuilderModal(),
      },
      {
        id: 'cmd-transfer',
        title: 'Data Transfer & Data Sync',
        subtitle: language === 'id' ? 'Salin atau sinkronkan data antar tabel' : 'Transfer or sync rows across tables',
        category: 'Tool',
        icon: <Repeat className="h-3.5 w-3.5 text-indigo-400" />,
        run: () => openDataTransferModal(),
      },
      {
        id: 'cmd-import',
        title: 'Data Import Wizard (CSV / JSON)',
        subtitle: language === 'id' ? 'Impor file CSV/JSON ke tabel' : 'Import CSV/JSON files into table',
        category: 'Tool',
        icon: <FileUp className="h-3.5 w-3.5 text-emerald-400" />,
        run: () => openDataImportModal(),
      },
      {
        id: 'cmd-backup',
        title: 'Backup / SQL Dump & Restore',
        subtitle: language === 'id' ? 'Ekspor dump .sql atau restore script' : 'Export .sql dump or restore script',
        category: 'Tool',
        icon: <HardDriveDownload className="h-3.5 w-3.5 text-amber-400" />,
        run: () => openBackupRestoreModal(),
      },
      {
        id: 'cmd-def-search',
        title: 'Global SQL Definition Search',
        subtitle: language === 'id' ? 'Cari kata kunci di SP, View, Function, Trigger' : 'Search inside SPs, Views, Functions, Triggers',
        category: 'Tool',
        icon: <FileSearch className="h-3.5 w-3.5 text-sky-400" />,
        run: () => openDefinitionSearchModal(),
      },
      {
        id: 'cmd-data-search',
        title: 'Global Data Search',
        subtitle: language === 'id' ? 'Cari nilai data di seluruh tabel dalam database' : 'Find a value across all tables in a database',
        category: 'Tool',
        icon: <Search className="h-3.5 w-3.5 text-emerald-400" />,
        run: () => openGlobalDataSearchModal(),
      },
      {
        id: 'cmd-db-advisor',
        title: 'Index Advisor & Table Size Analyzer',
        subtitle: language === 'id' ? 'Analisis ukuran tabel & saran index hilang' : 'Analyze table sizes & missing indexes',
        category: 'Tool',
        icon: <Sparkles className="h-3.5 w-3.5 text-amber-400" />,
        run: () => openDbAdvisorModal(),
      },
      {
        id: 'cmd-mock-data',
        title: 'Mock / Dummy Data Generator',
        subtitle: language === 'id' ? 'Generate data dummy INSERT otomatis untuk testing' : 'Generate mock INSERT rows for testing',
        category: 'Tool',
        icon: <Sparkles className="h-3.5 w-3.5 text-emerald-400" />,
        run: () => openMockDataModal(),
      },
      {
        id: 'cmd-user-perms',
        title: 'User, Role & Permission Manager',
        subtitle: language === 'id' ? 'Kelola user, role, dan GRANT / REVOKE hak akses' : 'Manage users, roles, and GRANT / REVOKE',
        category: 'Tool',
        icon: <Sparkles className="h-3.5 w-3.5 text-sky-400" />,
        run: () => openUserPermissionsModal(),
      },
      {
        id: 'cmd-workspace-bundle',
        title: 'Encrypted Workspace Export / Import',
        subtitle: language === 'id' ? 'Ekspor/impor koneksi & Query Vault terenkripsi (AES-256)' : 'Export/import encrypted connections & Query Vault',
        category: 'Tool',
        icon: <Sparkles className="h-3.5 w-3.5 text-violet-400" />,
        run: () => openWorkspaceBundleModal(),
      },
      {
        id: 'cmd-ai',
        title: 'AI SQL Assistant',
        subtitle: 'Ctrl+K',
        category: 'Tool',
        icon: <Sparkles className="h-3.5 w-3.5 text-amber-400" />,
        run: () => toggleAiSidebar(),
      },
      {
        id: 'cmd-settings',
        title: language === 'id' ? 'Pengaturan (Settings)' : 'Settings',
        subtitle: 'Ctrl+,',
        category: 'Tool',
        icon: <Settings className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />,
        run: () => setSettingsOpen(true),
      },
      {
        id: 'cmd-guide',
        title: language === 'id' ? 'Panduan Pengguna' : 'User Guide',
        subtitle: language === 'id' ? 'Buka panduan di browser' : 'Open the guide in your browser',
        category: 'Tool',
        icon: <CircleHelp className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />,
        // The main process opens external links in the default browser
        run: () => void window.open('https://mralligator.github.io/dbvolt/guide.html'),
      },
    ];

    const vaultEntries: PaletteEntry[] = savedQueries.map((q) => ({
      id: `vault-${q.id}`,
      title: q.title,
      subtitle: q.collection ? `Vault · ${q.collection}` : 'Query Vault',
      category: 'Vault',
      icon: <Bookmark className="h-3.5 w-3.5 text-amber-400" />,
      run: () => openSavedQueryInTab(q.id),
    }));

    const objectEntries: PaletteEntry[] = [];
    for (const [bundleKey, bundle] of Object.entries(schemaBundles)) {
      if (!bundle) continue;
      const [connId, dbName] = bundleKey.split('::');
      if (activeConnId && connId !== activeConnId) continue;
      for (const obj of bundle.objects) {
        if (obj.kind === 'table' || obj.kind === 'view' || obj.kind === 'procedure' || obj.kind === 'function') {
          objectEntries.push({
            id: `obj-${connId}-${dbName}-${obj.schema}.${obj.name}`,
            title: `${obj.schema}.${obj.name}`,
            subtitle: `${dbName} · ${obj.kind.toUpperCase()}`,
            category: 'Object',
            icon: <Table2 className="h-3.5 w-3.5 text-sky-400" />,
            run: () =>
              openObjectTab({
                connectionId: connId,
                database: dbName,
                schema: obj.schema,
                name: obj.name,
                objectKind: obj.kind,
              }),
          });
        }
      }
    }

    return [...tools, ...vaultEntries, ...objectEntries];
  }, [
    language,
    savedQueries,
    schemaBundles,
    activeConnId,
    openNewTab,
    openSchemaSyncModal,
    openDataDictionaryModal,
    openVisualQueryBuilderModal,
    openDataTransferModal,
    openDataImportModal,
    openBackupRestoreModal,
    openDefinitionSearchModal,
    openGlobalDataSearchModal,
    openDbAdvisorModal,
    openMockDataModal,
    openUserPermissionsModal,
    openWorkspaceBundleModal,
    toggleAiSidebar,
    setSettingsOpen,
    openSavedQueryInTab,
    openObjectTab,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 40);
    return allEntries
      .filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.subtitle.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [allEntries, query]);

  if (!open) return null;

  const executeEntry = (entry: PaletteEntry | undefined): void => {
    if (!entry) return;
    setOpen(false);
    entry.run();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/55 pt-[12vh] px-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-2.5 pb-1.5">
          <div
            className="dbvolt-search-shell flex items-center gap-2.5 rounded-xl border px-3.5 py-2"
            style={{
              backgroundColor: 'var(--bg-control)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setOpen(false);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedIdx((i) =>
                    filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
                  );
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  executeEntry(filtered[selectedIdx]);
                }
              }}
              placeholder={
                language === 'id'
                  ? 'Cari tabel, query Vault, atau tool DBVolt... (Ctrl+P)'
                  : 'Search tables, Vault queries, or DBVolt tools... (Ctrl+P)'
              }
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            />
            <kbd
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px]"
              style={{ backgroundColor: 'var(--bg-panel)', color: 'var(--text-muted)' }}
            >
              <Command className="h-2.5 w-2.5" />P
            </kbd>
          </div>
        </div>

        <div className="max-h-[54vh] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Tidak ada hasil yang cocok.' : 'No matching items found.'}
            </div>
          ) : (
            filtered.map((entry, idx) => (
              <button
                key={entry.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => executeEntry(entry)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors"
                style={{
                  backgroundColor: idx === selectedIdx ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {entry.icon}
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{entry.title}</span>
                    <span className="block truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {entry.subtitle}
                    </span>
                  </span>
                </span>
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase"
                  style={{ backgroundColor: 'var(--bg-control)', color: 'var(--text-muted)' }}
                >
                  {entry.category}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
