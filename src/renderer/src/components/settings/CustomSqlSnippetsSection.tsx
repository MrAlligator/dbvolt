import React, { useState } from 'react';
import { Code2, Plus, Trash2 } from 'lucide-react';
import {
  loadCustomSqlSnippets,
  saveCustomSqlSnippets,
  type CustomSqlSnippet,
} from '../../../../shared/sql-snippets';
import type { UiLanguage } from '../../../../shared/types';

export function CustomSqlSnippetsSection({
  language,
}: {
  language: UiLanguage;
}): React.JSX.Element {
  const [snippets, setSnippets] = useState<CustomSqlSnippet[]>(() => loadCustomSqlSnippets());
  const [trigger, setTrigger] = useState('');
  const [detail, setDetail] = useState('');
  const [body, setBody] = useState('');

  const handleAdd = (e: React.FormEvent): void => {
    e.preventDefault();
    const cleanTrigger = trigger.trim().replace(/\s+/g, '_');
    if (!cleanTrigger || !body.trim()) return;
    const lowerTrigger = cleanTrigger.toLowerCase();
    const next: CustomSqlSnippet[] = [
      ...snippets.filter((s) => s.trigger.toLowerCase() !== lowerTrigger),
      {
        id: `snip-${Date.now()}`,
        trigger: cleanTrigger,
        detail: detail.trim() || (language === 'id' ? 'Snippet Custom' : 'Custom Snippet'),
        body: body.trim(),
      },
    ];
    setSnippets(next);
    saveCustomSqlSnippets(next);
    setTrigger('');
    setDetail('');
    setBody('');
  };

  const handleDelete = (id: string): void => {
    const next = snippets.filter((s) => s.id !== id);
    setSnippets(next);
    saveCustomSqlSnippets(next);
  };

  return (
    <div
      className="rounded-xl p-4"
      style={{
        backgroundColor: 'var(--bg-control)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
        <Code2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
        <span>{language === 'id' ? 'Custom SQL Snippets' : 'Custom SQL Snippets'}</span>
      </div>
      <p className="mb-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {language === 'id'
          ? 'Buat shortcut SQL sendiri (gunakan ${nama} untuk tab-stop). Ketik trigger di SQL Editor lalu tekan Tab.'
          : 'Create your own SQL triggers (use ${name} for tab-stops). Type the trigger in the SQL Editor and press Tab.'}
      </p>

      <form onSubmit={handleAdd} className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr]">
          <input
            type="text"
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            placeholder={language === 'id' ? 'Trigger (mis: myrep)' : 'Trigger (e.g. myrep)'}
            className="rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
          <input
            type="text"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder={language === 'id' ? 'Deskripsi singkat...' : 'Short description...'}
            className="rounded-lg px-2.5 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
        <textarea
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="SELECT * FROM ${table_name} WHERE ${col} = ${val};"
          className="w-full resize-y rounded-lg p-2.5 font-mono text-xs outline-none"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!trigger.trim() || !body.trim()}
            className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{language === 'id' ? 'Tambah Snippet' : 'Add Snippet'}</span>
          </button>
        </div>
      </form>

      {snippets.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {snippets.map((s) => (
            <div
              key={s.id}
              className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    {s.trigger}
                  </span>
                  <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {s.detail}
                  </span>
                </div>
                <pre
                  className="mt-1 truncate font-mono text-[10.5px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {s.body.replace(/\s+/g, ' ')}
                </pre>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(s.id)}
                title={language === 'id' ? 'Hapus snippet' : 'Delete snippet'}
                className="shrink-0 rounded p-1 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--status-err)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
