import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CornerDownLeft,
  FilePlus2,
  Loader2,
  Send,
  Settings,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  buildCompactSchemaContext,
  type AiChatMessage,
} from '../../../shared/ai-assistant';
import type { DatabaseSchemaBundle, DbDialect } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

export interface AiAssistantModalProps {
  open: boolean;
  onClose: () => void;
  dialect: DbDialect;
  database: string | null;
  bundle: DatabaseSchemaBundle | null;
  currentSql: string;
  selectedSql: string;
  lastError?: string | null;
  initialPrompt?: string;
  onInsertSql: (sql: string) => void;
  onReplaceSelection: (sql: string) => void;
  onOpenInNewTab: (sql: string) => void;
}

interface ThreadEntry extends AiChatMessage {
  extractedSql?: string | null;
}

export function AiAssistantModal({
  open,
  onClose,
  dialect,
  database,
  bundle,
  currentSql,
  selectedSql,
  lastError,
  initialPrompt,
  onInsertSql,
  onReplaceSelection,
  onOpenInNewTab,
}: AiAssistantModalProps): React.JSX.Element | null {
  const language = useWorkspaceStore((s) => s.language);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const t = getTranslations(language);

  const [prompt, setPrompt] = useState('');
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const schemaContext = useMemo(
    () => buildCompactSchemaContext(bundle, dialect),
    [bundle, dialect]
  );

  const tableCount = useMemo(
    () => bundle?.objects.filter((o) => o.kind === 'table' || o.kind === 'view').length ?? 0,
    [bundle]
  );

  useEffect(() => {
    if (!open) return;
    if (initialPrompt) {
      setPrompt(initialPrompt);
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, initialPrompt, onClose]);

  if (!open) return null;

  const sendPrompt = async (customText?: string): Promise<void> => {
    const text = (customText ?? prompt).trim();
    if (!text || loading) return;

    const nextThread: ThreadEntry[] = [...thread, { role: 'user', content: text }];
    setThread(nextThread);
    if (!customText) setPrompt('');
    setLoading(true);
    setError(null);

    try {
      const api = window.dbvolt;
      if (!api?.ai?.ask) {
        throw new Error(
          'AI Assistant API is not available yet. Please restart npm run dev so preload reloads.'
        );
      }
      const res = await api.ai.ask({
        messages: nextThread.map((m) => ({ role: m.role, content: m.content })),
        dialect,
        database,
        schemaContext,
        currentSql: selectedSql.trim() || currentSql,
        errorMessage: lastError ?? undefined,
      });
      setThread((prev) => [
        ...prev,
        { role: 'assistant', content: res.reply, extractedSql: res.extractedSql },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.aiAssistantTitle}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: '#fbbf24' }} />
            <span className="text-sm font-semibold">{t.aiAssistantTitle}</span>
            <span
              className="rounded-md px-2 py-0.5 font-mono text-[10.5px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--accent-text)',
              }}
            >
              {dialect.toUpperCase()}
              {database ? ` · ${database}` : ''}
              {tableCount > 0 ? ` · ${tableCount} tables` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                setSettingsOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Settings className="h-3 w-3" />
              <span>{t.aiConfigureBtn}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Quick Actions */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          {[
            { label: t.aiQuickExplain, prompt: 'Explain what the current SQL query does step by step.' },
            { label: t.aiQuickOptimize, prompt: 'Optimize the current SQL query and point out any missing indexes or bottlenecks.' },
            ...(lastError
              ? [{ label: t.aiQuickFixError, prompt: 'Fix the reported SQL error in the current query.' }]
              : []),
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={loading}
              onClick={() => void sendPrompt(chip.prompt)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Wand2 className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
              <span>{chip.label}</span>
            </button>
          ))}
        </div>

        {/* Chat Thread */}
        <div className="min-h-[220px] flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {thread.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center">
              <Bot className="mb-2 h-7 w-7 opacity-40" style={{ color: 'var(--accent-text)' }} />
              <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                {t.aiEmptyTitle}
              </div>
              <p className="mt-1 max-w-md text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t.aiEmptyHint}
              </p>
            </div>
          ) : (
            thread.map((msg, idx) => (
              <div
                key={idx}
                className="rounded-xl p-3"
                style={{
                  backgroundColor:
                    msg.role === 'user' ? 'var(--accent-soft)' : 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div
                  className="mb-1 text-[10px] font-semibold uppercase tracking-wide"
                  style={{
                    color:
                      msg.role === 'user' ? 'var(--accent-text)' : 'var(--text-muted)',
                  }}
                >
                  {msg.role === 'user' ? 'You' : 'AI Assistant'}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                {msg.extractedSql && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t pt-2" style={{ borderColor: 'var(--border-hairline)' }}>
                    <button
                      type="button"
                      onClick={() => {
                        onInsertSql(msg.extractedSql!);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <CornerDownLeft className="h-3 w-3" />
                      <span>{t.historyInsertSql}</span>
                    </button>

                    {selectedSql.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onReplaceSelection(msg.extractedSql!);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          border: '1px solid var(--border-hairline)',
                          color: '#34d399',
                        }}
                      >
                        <Wand2 className="h-3 w-3" />
                        <span>{t.aiReplaceSelection}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onOpenInNewTab(msg.extractedSql!);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <FilePlus2 className="h-3 w-3" />
                      <span>{t.historyOpenNewTab}</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t.aiThinking}</span>
            </div>
          )}

          {error && (
            <div
              className="rounded-xl px-3 py-2 text-xs"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              {error}
            </div>
          )}
        </div>

        {/* Input Box */}
        <div
          className="flex items-end gap-2 border-t p-3"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt();
              }
            }}
            placeholder={t.aiPromptPlaceholder}
            className="min-w-0 flex-1 resize-none rounded-xl px-3 py-2 text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            disabled={loading || !prompt.trim()}
            onClick={() => void sendPrompt()}
            className="dbvolt-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{t.aiSendBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
