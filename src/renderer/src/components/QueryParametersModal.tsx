import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, SlidersHorizontal, X } from 'lucide-react';
import {
  substituteSqlParameters,
  type SqlParameterInfo,
  type SqlParameterValue,
} from '../../../shared/sql-parameters';
import type { UiLanguage } from '../../../shared/types';

export interface QueryParametersModalProps {
  open: boolean;
  sql: string;
  params: SqlParameterInfo[];
  initialValues: Record<string, SqlParameterValue>;
  language: UiLanguage;
  onClose: () => void;
  onExecute: (
    values: Record<string, SqlParameterValue>,
    substitutedSql: string
  ) => void;
}

export function QueryParametersModal({
  open,
  sql,
  params,
  initialValues,
  language,
  onClose,
  onExecute,
}: QueryParametersModalProps): React.JSX.Element | null {
  const [values, setValues] = useState<Record<string, SqlParameterValue>>({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, SqlParameterValue> = {};
    for (const p of params) {
      next[p.name] = initialValues[p.name] ?? { value: '', asRaw: false };
    }
    setValues(next);
  }, [open, params, initialValues]);

  const previewSql = useMemo(
    () => (open ? substituteSqlParameters(sql, values) : ''),
    [open, sql, values]
  );

  if (!open || typeof document === 'undefined') return null;

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    onExecute(values, previewSql);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Query Parameters"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h3 className="text-sm font-semibold">
                {language === 'id' ? 'Parameter Query' : 'Query Parameters'}
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Isi nilai untuk setiap placeholder (:param / ${param}) sebelum eksekusi.'
                  : 'Fill in values for each placeholder (:param / ${param}) before running.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <div className="space-y-2.5">
            {params.map((p, idx) => {
              const cur = values[p.name] ?? { value: '', asRaw: false };
              return (
                <div
                  key={p.name}
                  className="grid grid-cols-[140px_1fr_auto] items-center gap-2.5"
                >
                  <label
                    htmlFor={`sql-param-${p.name}`}
                    className="truncate font-mono text-xs font-medium"
                    style={{ color: 'var(--accent-text)' }}
                    title={p.rawToken}
                  >
                    {p.rawToken}
                  </label>
                  <input
                    id={`sql-param-${p.name}`}
                    type="text"
                    autoFocus={idx === 0}
                    value={cur.value}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [p.name]: { ...cur, value: e.target.value },
                      }))
                    }
                    placeholder={language === 'id' ? 'Nilai atau NULL...' : 'Value or NULL...'}
                    className="rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <label
                    className="flex items-center gap-1.5 text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                    title={
                      language === 'id'
                        ? 'Sisipkan mentah tanpa tanda kutip otomatis (misal daftar IN: 1, 2, 3)'
                        : 'Insert raw without auto-quoting (e.g. IN list: 1, 2, 3)'
                    }
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(cur.asRaw)}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [p.name]: { ...cur, asRaw: e.target.checked },
                        }))
                      }
                    />
                    <span>Raw</span>
                  </label>
                </div>
              );
            })}
          </div>

          <div
            className="overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <div
              className="border-b px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wide"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              {language === 'id' ? 'Preview SQL' : 'SQL Preview'}
            </div>
            <pre className="max-h-36 overflow-auto p-3 font-mono text-[11px] leading-relaxed select-text">
              <code>{previewSql}</code>
            </pre>
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {language === 'id' ? 'Batal' : 'Cancel'}
          </button>
          <button
            type="submit"
            className="dbvolt-btn-run inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{language === 'id' ? 'Jalankan' : 'Run Query'}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
