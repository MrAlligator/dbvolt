import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, Database, Server, Tag, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

export function VaultSaveModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.vaultSaveModal);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const connections = useWorkspaceStore((s) => s.connections);
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const language = useWorkspaceStore((s) => s.language);

  const closeVaultSaveModal = useWorkspaceStore((s) => s.closeVaultSaveModal);
  const confirmSaveToVault = useWorkspaceStore((s) => s.confirmSaveToVault);

  const t = getTranslations(language);

  const [title, setTitle] = useState('');
  const [collection, setCollection] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modal.open) return;
    setTitle(modal.suggestedTitle);
    setCollection(modal.initialCollection);
    setSaving(false);
  }, [modal.open, modal.suggestedTitle, modal.initialCollection]);

  useEffect(() => {
    if (!modal.open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        closeVaultSaveModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal.open, closeVaultSaveModal]);

  const existingCollections = useMemo(() => {
    const set = new Set<string>();
    for (const q of savedQueries) {
      if (q.collection?.trim()) {
        set.add(q.collection.trim());
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [savedQueries]);

  if (!modal.open) return null;

  const targetTab = modal.tabId ? tabs.find((item) => item.id === modal.tabId) ?? null : null;
  const targetConnId = targetTab ? targetTab.connectionId : modal.editingItem?.connectionId ?? null;
  const targetDb = targetTab ? targetTab.database : modal.editingItem?.database ?? null;
  const targetConn = connections.find((c) => c.id === targetConnId) ?? null;

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await confirmSaveToVault({
        title: title.trim(),
        collection: collection.trim() || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-save-title"
      onClick={closeVaultSaveModal}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
              }}
            >
              <BookmarkPlus className="h-4 w-4" />
            </div>
            <h3 id="vault-save-title" className="text-sm font-semibold">
              {modal.editingItem && !modal.tabId
                ? t.editVaultItemTitle
                : t.saveToVaultModalTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={closeVaultSaveModal}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
            aria-label={t.closeWindow}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          <div>
            <label
              htmlFor="vault-script-title"
              className="mb-1.5 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.vaultScriptNameLabel}
            </label>
            <input
              id="vault-script-title"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.vaultScriptNamePlaceholder}
              className="w-full rounded-xl px-3 py-2 text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="vault-collection-input"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Tag className="h-3 w-3" />
              <span>{t.vaultCollectionLabel}</span>
            </label>
            <input
              id="vault-collection-input"
              type="text"
              list="dbvolt-vault-collections"
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
              placeholder={t.vaultCollectionPlaceholder}
              className="w-full rounded-xl px-3 py-2 text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
            <datalist id="dbvolt-vault-collections">
              {existingCollections.map((col) => (
                <option key={col} value={col} />
              ))}
            </datalist>

            {existingCollections.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {existingCollections.slice(0, 6).map((col) => {
                  const active = collection.trim() === col;
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setCollection(active ? '' : col)}
                      className="rounded-full px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-hover)',
                        color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                      }}
                    >
                      {col}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {targetConn && (
            <div
              className="flex items-center justify-between rounded-xl px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <span style={{ color: 'var(--text-muted)' }}>{t.vaultTargetContextLabel}</span>
              <span className="flex items-center gap-1.5 font-medium">
                <Server className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
                <span>{targetConn.name}</span>
                {targetDb && (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>/</span>
                    <Database className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
                    <span className="font-mono-tabular">{targetDb}</span>
                  </>
                )}
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={closeVaultSaveModal}
            className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className="rounded-lg px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            {t.saveToVaultBtn}
          </button>
        </div>
      </form>
    </div>
  );
}
