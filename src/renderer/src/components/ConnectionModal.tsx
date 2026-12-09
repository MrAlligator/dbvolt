import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ConnectionInput, DbDialect, MssqlAuthType } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { CustomSelect } from './CustomSelect';

const DEFAULT_PORTS: Record<Exclude<DbDialect, 'sqlite'>, number> = {
  mssql: 1433,
  postgres: 5432,
  mysql: 3306,
};

const DIALECT_META: Record<DbDialect, { label: string; dot: string }> = {
  mssql: { label: 'SQL Server', dot: '#60a5fa' },
  postgres: { label: 'PostgreSQL', dot: '#818cf8' },
  mysql: { label: 'MySQL', dot: '#38bdf8' },
  sqlite: { label: 'SQLite', dot: '#34d399' },
};

export function ConnectionModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.connectionModal);
  const language = useWorkspaceStore((s) => s.language);
  const closeConnectionModal = useWorkspaceStore((s) => s.closeConnectionModal);
  const saveConnection = useWorkspaceStore((s) => s.saveConnection);
  const duplicateConnection = useWorkspaceStore((s) => s.duplicateConnection);
  const deleteConnection = useWorkspaceStore((s) => s.deleteConnection);

  const editing = modal.editing;
  const t = getTranslations(language);

  const [name, setName] = useState('');
  const [dialect, setDialect] = useState<DbDialect>('mssql');
  const [host, setHost] = useState('localhost');
  const [port, setPort] = useState('1433');
  const [database, setDatabase] = useState('master');
  const [username, setUsername] = useState('sa');
  const [password, setPassword] = useState('');
  const [domain, setDomain] = useState('');
  const [authType, setAuthType] = useState<MssqlAuthType>('sql');
  const [ssl, setSsl] = useState(false);
  const [sqlitePath, setSqlitePath] = useState('');
  const [readOnly, setReadOnly] = useState(false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!modal.open) return;
    setTestResult(null);
    if (editing) {
      setName(editing.name);
      setDialect(editing.dialect);
      setHost(editing.host ?? 'localhost');
      setPort(
        String(
          editing.port ?? (editing.dialect === 'sqlite' ? '' : DEFAULT_PORTS[editing.dialect])
        )
      );
      setDatabase(editing.database);
      setUsername(editing.username ?? '');
      setPassword('');
      setDomain(editing.domain ?? '');
      setAuthType(editing.authType ?? 'sql');
      setSsl(Boolean(editing.ssl));
      setSqlitePath(editing.sqlitePath ?? '');
      setReadOnly(Boolean(editing.readOnly));
    } else {
      setName('');
      setDialect('mssql');
      setHost('localhost');
      setPort('1433');
      setDatabase('master');
      setUsername('sa');
      setPassword('');
      setDomain('');
      setAuthType('sql');
      setSsl(false);
      setSqlitePath('');
      setReadOnly(false);
    }
  }, [modal.open, editing]);

  useEffect(() => {
    if (!modal.open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        closeConnectionModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal.open, closeConnectionModal]);

  if (!modal.open) return null;

  const handleDialectChange = (next: DbDialect): void => {
    setDialect(next);
    setTestResult(null);
    if (next !== 'sqlite') {
      setPort(String(DEFAULT_PORTS[next]));
      if (!editing) {
        if (next === 'mssql') {
          setDatabase('master');
          setUsername('sa');
        } else if (next === 'postgres') {
          setDatabase('postgres');
          setUsername('postgres');
        } else if (next === 'mysql') {
          setDatabase('');
          setUsername('root');
        }
      }
    } else if (!editing) {
      setDatabase('main');
    }
  };

  const buildInput = (): ConnectionInput => {
    const parsedPort = Number.parseInt(port, 10);
    return {
      id: editing?.id,
      name:
        name.trim() ||
        `${DIALECT_META[dialect].label} (${dialect === 'sqlite' ? 'Local' : host})`,
      dialect,
      host: dialect === 'sqlite' ? undefined : host.trim() || 'localhost',
      port:
        dialect === 'sqlite'
          ? undefined
          : Number.isFinite(parsedPort)
            ? parsedPort
            : DEFAULT_PORTS[dialect],
      database:
        dialect === 'sqlite'
          ? 'main'
          : database.trim() || (dialect === 'mssql' ? 'master' : ''),
      username:
        dialect === 'sqlite' || (dialect === 'mssql' && authType === 'windows')
          ? undefined
          : username.trim(),
      domain: dialect === 'mssql' && authType === 'ntlm' ? domain.trim() : undefined,
      authType: dialect === 'mssql' ? authType : undefined,
      ssl: dialect === 'sqlite' ? false : ssl,
      sqlitePath: dialect === 'sqlite' ? sqlitePath.trim() : undefined,
      readOnly: dialect === 'sqlite' ? readOnly : false,
      password: password.length > 0 ? password : undefined,
      keepExistingPassword: Boolean(editing?.hasPassword && password.length === 0),
    };
  };

  const handleBrowseSqlite = async (): Promise<void> => {
    const picked = await window.dbvolt.connections.pickSqliteFile();
    if (picked) {
      setSqlitePath(picked);
      if (!name.trim()) {
        const base = picked.split(/[/\\]/).pop() ?? 'SQLite DB';
        setName(base);
      }
    }
  };

  const handleTest = async (): Promise<void> => {
    if (dialect === 'sqlite' && !sqlitePath.trim()) {
      setTestResult({ ok: false, text: t.sqlitePathRequired });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.dbvolt.connections.test(buildInput());
      setTestResult({ ok: true, text: `${t.connectedLabel} (${res.serverVersion})` });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (dialect === 'sqlite' && !sqlitePath.trim()) {
      setTestResult({ ok: false, text: t.sqlitePathRequired });
      return;
    }
    setSaving(true);
    try {
      await saveConnection(buildInput());
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!editing) return;
    await deleteConnection(editing.id);
    closeConnectionModal();
  };

  const handleDuplicate = async (): Promise<void> => {
    if (!editing) return;
    await duplicateConnection(editing.id);
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-control)',
    border: '1px solid var(--border-hairline)',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-modal-title"
      onClick={closeConnectionModal}
    >
      <div
        className="w-full max-w-lg rounded-2xl shadow-2xl"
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
          <h2 id="conn-modal-title" className="text-sm font-semibold">
            {editing ? t.editConnectionTitle : t.newConnectionTitle}
          </h2>
          <button
            type="button"
            onClick={closeConnectionModal}
            aria-label={t.closeWindow}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-5">
          <div>
            <span
              className="mb-1.5 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.databaseEngine}
            </span>
            <div
              className="grid grid-cols-4 gap-1.5 rounded-xl p-1"
              style={{ backgroundColor: 'var(--bg-app)' }}
            >
              {(['mssql', 'postgres', 'mysql', 'sqlite'] as DbDialect[]).map((d) => {
                const active = dialect === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDialectChange(d)}
                    className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-all"
                    style={{
                      backgroundColor: active ? 'var(--bg-popover)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.2)' : undefined,
                    }}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: DIALECT_META[d].dot }}
                    />
                    <span>{DIALECT_META[d].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="conn-name"
              className="mb-1 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.connectionName}
            </label>
            <input
              id="conn-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`Local ${DIALECT_META[dialect].label}`}
              className="w-full rounded-lg px-3 py-1.5 text-xs"
              style={inputStyle}
            />
          </div>

          {dialect === 'sqlite' ? (
            <div className="space-y-2.5">
              <label
                htmlFor="conn-sqlite-path"
                className="mb-1 block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t.sqliteFileLabel}
              </label>
              <div className="flex gap-2">
                <input
                  id="conn-sqlite-path"
                  type="text"
                  value={sqlitePath}
                  onChange={(e) => setSqlitePath(e.target.value)}
                  placeholder="D:/data/app.sqlite"
                  className="flex-1 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseSqlite()}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={inputStyle}
                >
                  {t.browseFile}
                </button>
              </div>
              <label
                className="flex items-center gap-2 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={readOnly}
                  onChange={(e) => setReadOnly(e.target.checked)}
                />
                {t.readOnlyMode}
              </label>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label
                    htmlFor="conn-host"
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.hostInstanceLabel}
                  </label>
                  <input
                    id="conn-host"
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder={
                      dialect === 'mssql' ? 'localhost or .\\SQLEXPRESS' : '127.0.0.1'
                    }
                    className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label
                    htmlFor="conn-port"
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.portLabel}
                  </label>
                  <input
                    id="conn-port"
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="conn-db"
                  className="mb-1 block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t.defaultDatabaseLabel}
                </label>
                <input
                  id="conn-db"
                  type="text"
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  placeholder={
                    dialect === 'mssql'
                      ? 'master'
                      : dialect === 'postgres'
                        ? 'postgres'
                        : 'optional_db_name'
                  }
                  className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                  style={inputStyle}
                />
              </div>

              {dialect === 'mssql' && (
                <div>
                  <span
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.authenticationLabel}
                  </span>
                  <CustomSelect
                    value={authType}
                    ariaLabel={t.authenticationLabel}
                    minWidth="100%"
                    options={[
                      { value: 'sql', label: t.authSqlLogin },
                      { value: 'windows', label: t.authWindowsIntegrated },
                      { value: 'ntlm', label: t.authNtlmDomain },
                    ]}
                    onChange={(val) => setAuthType(val as MssqlAuthType)}
                  />
                </div>
              )}

              {!(dialect === 'mssql' && authType === 'windows') && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="conn-user"
                      className="mb-1 block text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.usernameLabel}
                    </label>
                    <input
                      id="conn-user"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="conn-pass"
                      className="mb-1 block text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.passwordLabel} {editing?.hasPassword ? t.encryptedDpapiHint : ''}
                    </label>
                    <input
                      id="conn-pass"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        editing?.hasPassword ? t.keepStoredPasswordPlaceholder : ''
                      }
                      className="w-full rounded-lg px-3 py-1.5 text-xs"
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              {dialect === 'mssql' && authType === 'ntlm' && (
                <div>
                  <label
                    htmlFor="conn-domain"
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.windowsDomainLabel}
                  </label>
                  <input
                    id="conn-domain"
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="CORP"
                    className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                    style={inputStyle}
                  />
                </div>
              )}

              <label
                className="flex items-center gap-2 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={ssl}
                  onChange={(e) => setSsl(e.target.checked)}
                />
                {t.useSslTls}
              </label>
            </>
          )}

          {testResult && (
            <div
              role="status"
              className="rounded-xl px-3.5 py-2 text-xs"
              style={{
                backgroundColor: testResult.ok
                  ? 'rgba(52, 211, 153, 0.1)'
                  : 'rgba(248, 113, 113, 0.1)',
                border: `1px solid ${
                  testResult.ok
                    ? 'rgba(52, 211, 153, 0.35)'
                    : 'rgba(248, 113, 113, 0.35)'
                }`,
                color: testResult.ok ? 'var(--status-ok)' : 'var(--status-err)',
              }}
            >
              {testResult.text}
            </div>
          )}

          <div
            className="flex items-center justify-between border-t pt-3.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTest()}
                className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
                style={inputStyle}
              >
                {testing ? t.testingConnection : t.testConnection}
              </button>
              {editing && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDuplicate()}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                    style={inputStyle}
                  >
                    {t.duplicateBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: 'rgba(248, 113, 113, 0.12)',
                      color: 'var(--status-err)',
                    }}
                  >
                    {t.deleteBtn}
                  </button>
                </>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={closeConnectionModal}
                className="rounded-lg px-3 py-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {saving ? t.savingConnection : t.saveConnectionBtn}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
