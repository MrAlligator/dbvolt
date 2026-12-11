import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetExcelXml,
  formatResultSetJson,
  formatResultSetMarkdown,
  formatResultSetSqlInsert,
} from '../../../shared/export-formatters';
import type { BatchResultSet, DbDialect } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

export type ExportFormatKind = 'csv' | 'excel' | 'json' | 'sql' | 'markdown';

export function triggerResultDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function buildFormattedExportPayload(
  resultSet: BatchResultSet,
  format: ExportFormatKind,
  opts: {
    baseFilename: string;
    dialect?: DbDialect;
    tableName?: string;
    sheetName?: string;
    forClipboard?: boolean;
  }
): { filename: string; content: string; mimeType: string } {
  const cleanBase = opts.baseFilename.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'export';
  switch (format) {
    case 'csv':
      return {
        filename: `${cleanBase}.csv`,
        content: formatResultSetCsv(resultSet, { includeBom: !opts.forClipboard }),
        mimeType: 'text/csv;charset=utf-8',
      };
    case 'excel':
      return {
        filename: `${cleanBase}.xls`,
        content: formatResultSetExcelXml(resultSet, opts.sheetName || cleanBase),
        mimeType: 'application/vnd.ms-excel;charset=utf-8',
      };
    case 'json':
      return {
        filename: `${cleanBase}.json`,
        content: formatResultSetJson(resultSet),
        mimeType: 'application/json;charset=utf-8',
      };
    case 'sql':
      return {
        filename: `${cleanBase}.sql`,
        content: formatResultSetSqlInsert(resultSet, {
          dialect: opts.dialect ?? 'mssql',
          tableName: opts.tableName,
        }),
        mimeType: 'application/sql;charset=utf-8',
      };
    case 'markdown':
      return {
        filename: `${cleanBase}.md`,
        content: formatResultSetMarkdown(resultSet),
        mimeType: 'text/markdown;charset=utf-8',
      };
  }
}

export interface ResultExportMenuProps {
  resultSet: BatchResultSet;
  selectedResultSet?: BatchResultSet | null;
  baseFilename: string;
  dialect?: DbDialect;
  tableName?: string;
  sheetName?: string;
  hideSqlInsert?: boolean;
  openUpward?: boolean;
  compact?: boolean;
  t: TranslationDictionary;
  onOpenSqlInTab?: (sqlText: string) => void;
}

export function ResultExportMenu({
  resultSet,
  selectedResultSet = null,
  baseFilename,
  dialect = 'mssql',
  tableName,
  sheetName,
  hideSqlInsert = false,
  openUpward = false,
  compact = false,
  t,
  onOpenSqlInTab,
}: ResultExportMenuProps): React.JSX.Element {
  const [activeMenu, setActiveMenu] = useState<'copy' | 'export' | null>(null);
  const [exportScope, setExportScope] = useState<'all' | 'selected'>('all');
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [copiedFlash, setCopiedFlash] = useState(false);

  const hasSelectedSlice = Boolean(
    selectedResultSet &&
      selectedResultSet.rows.length > 0 &&
      selectedResultSet.rows.length < resultSet.rows.length
  );
  const effectiveResultSet =
    hasSelectedSlice && exportScope === 'selected' && selectedResultSet
      ? selectedResultSet
      : resultSet;

  const copyBtnRef = useRef<HTMLButtonElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeMenu) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        copyBtnRef.current?.contains(target) ||
        exportBtnRef.current?.contains(target)
      ) {
        return;
      }
      setActiveMenu(null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setActiveMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [activeMenu]);

  const toggleMenu = (kind: 'copy' | 'export'): void => {
    if (activeMenu === kind) {
      setActiveMenu(null);
      return;
    }
    const btn = kind === 'copy' ? copyBtnRef.current : exportBtnRef.current;
    if (btn) {
      setAnchorRect(btn.getBoundingClientRect());
    }
    setActiveMenu(kind);
  };

  const handleAction = async (format: ExportFormatKind): Promise<void> => {
    const mode = activeMenu;
    setActiveMenu(null);
    const payload = buildFormattedExportPayload(effectiveResultSet, format, {
      baseFilename,
      dialect,
      tableName,
      sheetName,
      forClipboard: mode === 'copy',
    });

    if (mode === 'copy') {
      try {
        await navigator.clipboard.writeText(payload.content);
        setCopiedFlash(true);
        setTimeout(() => setCopiedFlash(false), 1400);
      } catch {
        // Ignore clipboard denial
      }
    } else {
      triggerResultDownload(payload.filename, payload.content, payload.mimeType);
    }
  };

  const handleOpenSqlTab = (): void => {
    setActiveMenu(null);
    if (!onOpenSqlInTab) return;
    const payload = buildFormattedExportPayload(effectiveResultSet, 'sql', {
      baseFilename,
      dialect,
      tableName,
    });
    onOpenSqlInTab(payload.content);
  };

  const items: Array<{
    id: ExportFormatKind;
    label: string;
    icon: React.ReactNode;
    copyable: boolean;
  }> = [
    {
      id: 'csv',
      label: t.exportFormatCsv,
      icon: <FileSpreadsheet className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
      copyable: true,
    },
    {
      id: 'excel',
      label: t.exportFormatExcel,
      icon: <FileSpreadsheet className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
      copyable: false,
    },
    {
      id: 'json',
      label: t.exportFormatJson,
      icon: <FileJson className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
      copyable: true,
    },
    ...(!hideSqlInsert
      ? [
          {
            id: 'sql' as const,
            label: t.exportFormatSqlInsert,
            icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
            copyable: true,
          },
        ]
      : []),
    {
      id: 'markdown',
      label: t.exportFormatMarkdown,
      icon: <FileText className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />,
      copyable: true,
    },
  ];

  const visibleItems =
    activeMenu === 'copy' ? items.filter((item) => item.copyable) : items;

  const menuWidth = 232;
  const menuLeft = anchorRect
    ? Math.max(8, Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 8))
    : 0;
  const shouldPlaceAbove =
    openUpward || (anchorRect ? anchorRect.bottom + 215 > window.innerHeight : false);

  return (
    <div className="inline-flex shrink-0 items-center gap-1">
      <button
        ref={copyBtnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={activeMenu === 'copy'}
        aria-label={t.copyMenuBtn}
        title={t.copyMenuBtn}
        onClick={() => toggleMenu('copy')}
        className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          backgroundColor: activeMenu === 'copy' ? 'var(--bg-hover)' : 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
          color: copiedFlash ? 'var(--status-ok)' : 'var(--text-secondary)',
        }}
      >
        {copiedFlash ? <Check className="h-3 w-3 shrink-0" /> : <Copy className="h-3 w-3 shrink-0" />}
        {!compact && <span>{copiedFlash ? t.copiedToast : t.copyMenuBtn}</span>}
        <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
      </button>

      <button
        ref={exportBtnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={activeMenu === 'export'}
        aria-label={t.exportMenuBtn}
        title={t.exportMenuBtn}
        onClick={() => toggleMenu('export')}
        className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          backgroundColor: activeMenu === 'export' ? 'var(--bg-hover)' : 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <Download className="h-3 w-3 shrink-0" />
        {!compact && <span>{t.exportMenuBtn}</span>}
        <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
      </button>

      {activeMenu &&
        anchorRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="dbvolt-pane-enter fixed z-[100] rounded-xl p-1.5 shadow-2xl"
            style={{
              width: `${menuWidth}px`,
              left: `${menuLeft}px`,
              top: shouldPlaceAbove ? undefined : `${anchorRect.bottom + 5}px`,
              bottom: shouldPlaceAbove
                ? `${window.innerHeight - anchorRect.top + 5}px`
                : undefined,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            {hasSelectedSlice && selectedResultSet && (
              <div
                className="mb-1.5 grid grid-cols-2 gap-1 rounded-lg p-0.5 text-[10.5px]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setExportScope('all')}
                  className="rounded px-1.5 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor:
                      exportScope === 'all' ? 'var(--bg-elevated)' : 'transparent',
                    color:
                      exportScope === 'all' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {t.exportScopeAll} ({resultSet.rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setExportScope('selected')}
                  className="rounded px-1.5 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor:
                      exportScope === 'selected' ? 'var(--accent-soft)' : 'transparent',
                    color:
                      exportScope === 'selected'
                        ? 'var(--accent-text)'
                        : 'var(--text-muted)',
                  }}
                >
                  {t.exportScopeSelected} ({selectedResultSet.rows.length})
                </button>
              </div>
            )}

            {visibleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => void handleAction(item.id)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}

            {activeMenu === 'export' && !hideSqlInsert && onOpenSqlInTab && (
              <>
                <div
                  className="my-1 h-px"
                  style={{ backgroundColor: 'var(--border-hairline)' }}
                />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleOpenSqlTab}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--accent-text)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.openSqlInsertInTab}</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
