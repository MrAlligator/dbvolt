import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Search,
} from 'lucide-react';
import type { BatchResultSet, CellValue, DbDialect, UiLanguage } from '../../../shared/types';
import { formatResultSetSqlInsert } from '../../../shared/export-formatters';

export interface ResultRecordViewProps {
  resultSet: BatchResultSet;
  dialect: DbDialect;
  language: UiLanguage;
  nullText: string;
  initialRowIndex?: number;
}

function getTypeTag(dataType: string): { badge: string; color: string } {
  const lower = (dataType || '').toLowerCase();
  if (/(int|num|dec|float|real|double|money|bit|serial|bigint|smallint|tinyint)/.test(lower)) {
    return { badge: '123', color: '#38bdf8' };
  }
  if (/(date|time|year|timestamp)/.test(lower)) {
    return { badge: 'DT', color: '#fbbf24' };
  }
  if (/(bool)/.test(lower)) {
    return { badge: '0/1', color: '#c084fc' };
  }
  if (/(json|xml)/.test(lower)) {
    return { badge: '{}', color: '#f472b6' };
  }
  if (/(bin|blob|byte|image|varbinary)/.test(lower)) {
    return { badge: 'HEX', color: '#94a3b8' };
  }
  return { badge: 'A-Z', color: '#34d399' };
}

function formatCellText(val: CellValue, nullText: string): { text: string; isNull: boolean } {
  if (val === null || val === undefined) {
    return { text: nullText || '[NULL]', isNull: true };
  }
  if (typeof val === 'object') {
    try {
      return { text: JSON.stringify(val), isNull: false };
    } catch {
      return { text: String(val), isNull: false };
    }
  }
  return { text: String(val), isNull: false };
}

export function ResultRecordView({
  resultSet,
  dialect,
  language,
  nullText,
  initialRowIndex = 0,
}: ResultRecordViewProps): React.JSX.Element {
  const totalRows = resultSet.rows.length;
  const [rowIdx, setRowIdx] = useState(() =>
    totalRows > 0 ? Math.max(0, Math.min(initialRowIndex, totalRows - 1)) : 0
  );
  const [colFilter, setColFilter] = useState('');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [copiedAction, setCopiedAction] = useState<'json' | 'insert' | null>(null);
  const [selectedColIdx, setSelectedColIdx] = useState<number>(0);

  useEffect(() => {
    setRowIdx(totalRows > 0 ? Math.max(0, Math.min(initialRowIndex, totalRows - 1)) : 0);
  }, [resultSet, totalRows, initialRowIndex]);

  const currentRow = totalRows > 0 ? resultSet.rows[rowIdx] : null;
  const lowerQuery = colFilter.trim().toLowerCase();

  const visibleCols = useMemo(() => {
    return resultSet.columns
      .map((col, idx) => ({ col, idx }))
      .filter(({ col }) => {
        if (!lowerQuery) return true;
        return (
          col.name.toLowerCase().includes(lowerQuery) ||
          (col.dataType || '').toLowerCase().includes(lowerQuery)
        );
      });
  }, [resultSet.columns, lowerQuery]);

  const handleCopy = (idx: number, text: string): void => {
    void navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1200);
  };

  const handleCopyRowJson = (): void => {
    if (!currentRow) return;
    const obj: Record<string, CellValue> = {};
    resultSet.columns.forEach((col, i) => {
      obj[col.name] = currentRow[i] ?? null;
    });
    void navigator.clipboard.writeText(JSON.stringify(obj, null, 2)).catch(() => undefined);
    setCopiedAction('json');
    setTimeout(() => setCopiedAction((cur) => (cur === 'json' ? null : cur)), 1400);
  };

  const handleCopyRowInsert = (): void => {
    if (!currentRow) return;
    const singleRowSet: BatchResultSet = {
      ...resultSet,
      rows: [currentRow],
      truncated: false,
    };
    const sql = formatResultSetSqlInsert(singleRowSet, { dialect });
    void navigator.clipboard.writeText(sql).catch(() => undefined);
    setCopiedAction('insert');
    setTimeout(() => setCopiedAction((cur) => (cur === 'insert' ? null : cur)), 1400);
  };

  if (totalRows === 0) {
    return (
      <div
        className="flex h-full items-center justify-center p-6 text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        {language === 'id' ? 'Tidak ada baris data untuk ditampilkan.' : 'No rows to display.'}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Compact Record Navigation & Filter Bar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <div
            className="flex items-center gap-1.5 rounded-md px-2 py-1"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={colFilter}
              onChange={(e) => setColFilter(e.target.value)}
              placeholder={language === 'id' ? 'Cari nama kolom...' : 'Filter columns...'}
              className="w-40 bg-transparent text-[11.5px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {visibleCols.length}/{resultSet.columns.length}{' '}
            {language === 'id' ? 'kolom' : 'cols'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopyRowJson}
            className="mr-1 flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: copiedAction === 'json' ? 'var(--status-ok)' : 'var(--text-secondary)',
            }}
            title={language === 'id' ? 'Salin baris ini sebagai JSON' : 'Copy row as JSON'}
          >
            {copiedAction === 'json' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={handleCopyRowInsert}
            className="mr-2 flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: copiedAction === 'insert' ? 'var(--status-ok)' : 'var(--text-secondary)',
            }}
            title={language === 'id' ? 'Salin baris ini sebagai SQL INSERT' : 'Copy row as SQL INSERT'}
          >
            {copiedAction === 'insert' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>INSERT</span>
          </button>
          <button
            type="button"
            disabled={rowIdx <= 0}
            onClick={() => setRowIdx(0)}
            title={language === 'id' ? 'Baris Pertama' : 'First Row'}
            className="flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={rowIdx <= 0}
            onClick={() => setRowIdx((i) => Math.max(0, i - 1))}
            title={language === 'id' ? 'Baris Sebelumnya' : 'Previous Row'}
            className="flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span
            className="px-2 font-mono-tabular text-[11.5px] font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            {language === 'id' ? 'Baris' : 'Row'} #{rowIdx + 1}{' '}
            <span style={{ color: 'var(--text-muted)' }}>/ {totalRows}</span>
          </span>

          <button
            type="button"
            disabled={rowIdx >= totalRows - 1}
            onClick={() => setRowIdx((i) => Math.min(totalRows - 1, i + 1))}
            title={language === 'id' ? 'Baris Berikutnya' : 'Next Row'}
            className="flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={rowIdx >= totalRows - 1}
            onClick={() => setRowIdx(totalRows - 1)}
            title={language === 'id' ? 'Baris Terakhir' : 'Last Row'}
            className="flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Vertical Key-Value Record Table */}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead
            className="sticky top-0 z-10"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <tr>
              <th
                className="w-[260px] max-w-[40vw] border-b border-r px-3 py-1.5 font-semibold"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {language === 'id' ? 'Kolom' : 'Column'}
              </th>
              <th
                className="border-b px-3 py-1.5 font-semibold"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--accent-text)',
                }}
              >
                Row #{rowIdx + 1}
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleCols.map(({ col, idx }) => {
              const rawVal = currentRow ? currentRow[idx] : null;
              const { text, isNull } = formatCellText(rawVal, nullText);
              const tag = getTypeTag(col.dataType || '');
              const isSelected = selectedColIdx === idx;
              return (
                <tr
                  key={`${col.name}-${idx}`}
                  onClick={() => setSelectedColIdx(idx)}
                  className="group transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--accent-soft)' : undefined,
                  }}
                >
                  <td
                    className="border-b border-r px-3 py-1.5 align-top font-mono-tabular"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-panel)',
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex w-7 shrink-0 items-center justify-center rounded px-1 py-0.5 text-[9.5px] font-bold"
                        style={{
                          color: tag.color,
                          backgroundColor: 'var(--bg-control)',
                        }}
                        title={col.dataType || 'unknown'}
                      >
                        {tag.badge}
                      </span>
                      <span
                        className="truncate font-medium"
                        style={{ color: 'var(--text-primary)' }}
                        title={`${col.name} (${col.dataType || 'unknown'})`}
                      >
                        {col.name}
                      </span>
                    </div>
                  </td>
                  <td
                    className="border-b px-3 py-1.5 align-top font-mono-tabular"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: isNull ? 'var(--text-muted)' : 'var(--text-primary)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`min-w-0 flex-1 break-all whitespace-pre-wrap ${
                          isNull ? 'italic opacity-70' : ''
                        }`}
                      >
                        {text}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopy(idx, isNull ? 'NULL' : text);
                        }}
                        title={language === 'id' ? 'Salin Nilai' : 'Copy Value'}
                        className="shrink-0 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {copiedIdx === idx ? (
                          <Check className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
