import React, { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

export function ForeignKeyPopover(): React.JSX.Element | null {
  const fkPeek = useWorkspaceStore((s) => s.fkPeek);
  const language = useWorkspaceStore((s) => s.language);
  const closeForeignKeyPeek = useWorkspaceStore((s) => s.closeForeignKeyPeek);
  const openForeignKeyInNewTab = useWorkspaceStore((s) => s.openForeignKeyInNewTab);

  useEffect(() => {
    if (!fkPeek) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        closeForeignKeyPeek();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fkPeek, closeForeignKeyPeek]);

  if (!fkPeek) return null;

  const t = getTranslations(language);
  const left = Math.max(16, Math.min(fkPeek.anchor.x, window.innerWidth - 440));
  const top = Math.max(16, Math.min(fkPeek.anchor.y, window.innerHeight - 320));
  const firstRow = fkPeek.result?.rows[0] ?? null;

  return (
    <div
      role="dialog"
      aria-label="Foreign Key Referenced Row"
      className="fixed z-50 w-[420px] overflow-hidden rounded-2xl shadow-2xl"
      style={{
        left,
        top,
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold font-mono-tabular">
            {fkPeek.fk.referencedSchema}.{fkPeek.fk.referencedTable}
          </div>
          <div
            className="truncate text-[11px] font-mono-tabular"
            style={{ color: 'var(--text-muted)' }}
          >
            WHERE {fkPeek.fk.referencedColumn} = {String(fkPeek.value)}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openForeignKeyInNewTab()}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            <ExternalLink className="h-3 w-3" />
            {t.openInTab}
          </button>
          <button
            type="button"
            aria-label={t.closeWindow}
            onClick={closeForeignKeyPeek}
            className="rounded-lg p-1 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto px-3.5 py-2.5 text-xs font-mono-tabular">
        {fkPeek.loading ? (
          <div className="py-5 text-center" style={{ color: 'var(--text-muted)' }}>
            {t.loadingReferencedRow}
          </div>
        ) : fkPeek.error ? (
          <div className="py-2" style={{ color: 'var(--status-err)' }}>
            {fkPeek.error}
          </div>
        ) : !firstRow || !fkPeek.result ? (
          <div className="py-5 text-center" style={{ color: 'var(--text-muted)' }}>
            {t.noReferencedRow}
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
            {fkPeek.result.columns.map((col, idx) => {
              const val = firstRow[idx] ?? null;
              return (
                <div
                  key={`${col.name}-${idx}`}
                  className="flex items-baseline justify-between gap-3 py-1.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <span
                    className="shrink-0 font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {col.name}
                  </span>
                  <span className="truncate text-right">
                    {val === null ? (
                      <i className="opacity-60" style={{ color: 'var(--text-muted)' }}>
                        null
                      </i>
                    ) : (
                      String(val)
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
