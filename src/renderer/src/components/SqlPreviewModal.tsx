import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Copy, ExternalLink, Play, ShieldAlert, X } from 'lucide-react';
import type { ConnectionEnvironment, UiLanguage } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';

export interface SqlPreviewModalProps {
  open: boolean;
  statements: string[];
  language: UiLanguage;
  nonTransactionalWarning?: boolean;
  openTransactionNotice?: boolean;
  environment?: ConnectionEnvironment;
  connectionName?: string;
  onClose: () => void;
  onOpenInQueryTab: (combinedSql: string) => void;
  onConfirmExecute: () => Promise<void>;
}

export function SqlPreviewModal({
  open,
  statements,
  language,
  nonTransactionalWarning = false,
  openTransactionNotice = false,
  environment,
  connectionName,
  onClose,
  onOpenInQueryTab,
  onConfirmExecute,
}: SqlPreviewModalProps): React.JSX.Element | null {
  const t = getTranslations(language);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open || typeof document === 'undefined') return null;

  const combinedSql = statements.join('\n\n');

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(combinedSql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleExecute = async (): Promise<void> => {
    setExecuting(true);
    setError(null);
    try {
      await onConfirmExecute();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExecuting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sql-preview-title"
      onClick={() => {
        if (!executing) onClose();
      }}
    >
      <div
        className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div>
            <h3 id="sql-preview-title" className="text-sm font-semibold">
              {t.objPreviewTitle}
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.objPreviewSubtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={executing}
            onClick={onClose}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
            aria-label={t.closeWindow}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          {environment === 'production' && (
            <div
              className="flex items-start gap-2.5 rounded-xl p-3 text-xs font-medium leading-relaxed"
              style={{
                backgroundColor: 'rgba(244, 63, 94, 0.14)',
                border: '1px solid rgba(244, 63, 94, 0.42)',
                color: '#fb7185',
              }}
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t.prodSqlPreviewWarning} <strong>{connectionName || 'PRODUCTION'}</strong>.
              </span>
            </div>
          )}

          {openTransactionNotice && (
            <div
              className="flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.12)',
                border: '1px solid rgba(251, 191, 36, 0.3)',
                color: 'var(--status-warn)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.resOpenTxApplyNotice}</span>
            </div>
          )}

          {nonTransactionalWarning && (
            <div
              className="flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.12)',
                border: '1px solid rgba(251, 191, 36, 0.3)',
                color: 'var(--status-warn)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.objMysqlDdlWarning}</span>
            </div>
          )}

          {error && (
            <div
              className="rounded-xl p-3 text-xs leading-relaxed break-words"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
                color: 'var(--status-err)',
              }}
            >
              {error}
            </div>
          )}

          <pre
            className="max-h-[45vh] overflow-auto rounded-xl p-3.5 text-xs leading-relaxed whitespace-pre-wrap select-text"
            style={{
              backgroundColor: 'var(--bg-app)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
              fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace',
            }}
          >
            {combinedSql}
          </pre>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? t.objCopiedSql : t.objCopySql}</span>
            </button>

            <button
              type="button"
              disabled={executing}
              onClick={() => {
                onOpenInQueryTab(combinedSql);
                onClose();
              }}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t.objOpenInSqlTab}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={executing}
              onClick={onClose}
              className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {t.cancel}
            </button>

            <button
              type="button"
              disabled={executing || statements.length === 0}
              onClick={() => void handleExecute()}
              className="dbvolt-btn-run flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{executing ? t.objExecutingChanges : t.objExecuteChanges}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
