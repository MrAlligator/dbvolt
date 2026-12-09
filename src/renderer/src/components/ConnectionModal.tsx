import React, { useEffect, useState } from 'react';
import type { ConnectionInput, DbDialect, MssqlAuthType } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

const DEFAULT_PORTS: Record<Exclude<DbDialect, 'sqlite'>, number> = {
  mssql: 1433,
  postgres: 5432,
  mysql: 3306,
};

const DIALECT_LABELS: Record<DbDialect, string> = {
  mssql: 'SQL Server',
  postgres: 'PostgreSQL',
  mysql: 'MySQL / MariaDB',
  sqlite: 'SQLite',
};

export function ConnectionModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.connectionModal);
  const closeConnectionModal = useWorkspaceStore((s) => s.closeConnectionModal);
  const saveConnection = useWorkspaceStore((s) => s.saveConnection);
  const duplicateConnection = useWorkspaceStore((s) => s.duplicateConnection);
  const deleteConnection = useWorkspaceStore((s) => s.deleteConnection);

  const editing = modal.editing;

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
      setPort(String(editing.port ?? (editing.dialect === 'sqlite' ? '' : DEFAULT_PORTS[editing.dialect])));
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
      name: name.trim() || `${DIALECT_LABELS[dialect]} (${dialect === 'sqlite' ? 'Local' : host})`,
      dialect,
      host: dialect === 'sqlite' ? undefined : host.trim() || 'localhost',
      port:
        dialect === 'sqlite'
          ? undefined
          : Number.isFinite(parsedPort)
            ? parsedPort
            : DEFAULT_PORTS[dialect],
      database: dialect === 'sqlite' ? 'main' : database.trim() || (dialect === 'mssql' ? 'master' : ''),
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
      setTestResult({ ok: false, text: 'Please select or enter a SQLite database file path.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.dbvolt.connections.test(buildInput());
      setTestResult({ ok: true, text: `Connected (${res.serverVersion})` });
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
      setTestResult({ ok: false, text: 'Please select or enter a SQLite database file path.' });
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-modal-title"
    >
      <div
        className="w-full max-w-lg rounded border shadow-xl"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 id="conn-modal-title" className="text-sm font-semibold">
            {editing ? 'Edit Database Connection' : 'New Database Connection'}
          </h2>
          <button
            type="button"
            onClick={closeConnectionModal}
            aria-label="Close connection dialog"
            className="rounded px-2 py-1 text-xs hover:opacity-80"
            style={{ color: 'var(--text-secondary)' }}
          >
            Esc
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 p-4">
          <div>
            <span className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Database Engine
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(['mssql', 'postgres', 'mysql', 'sqlite'] as DbDialect[]).map((d) => {
                const active = dialect === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDialectChange(d)}
                    className="rounded border px-2.5 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {DIALECT_LABELS[d]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="conn-name" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Connection Name
            </label>
            <input
              id="conn-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`Local ${DIALECT_LABELS[dialect]}`}
              className="w-full rounded border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>

          {dialect === 'sqlite' ? (
            <div className="space-y-2">
              <label htmlFor="conn-sqlite-path" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                SQLite Database File
              </label>
              <div className="flex gap-2">
                <input
                  id="conn-sqlite-path"
                  type="text"
                  value={sqlitePath}
                  onChange={(e) => setSqlitePath(e.target.value)}
                  placeholder="D:/data/app.sqlite"
                  className="flex-1 rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseSqlite()}
                  className="rounded border px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  Browse...
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={readOnly}
                  onChange={(e) => setReadOnly(e.target.checked)}
                />
                Open in read-only mode
              </label>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label htmlFor="conn-host" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Host / Server Instance
                  </label>
                  <input
                    id="conn-host"
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder={dialect === 'mssql' ? 'localhost or .\\SQLEXPRESS' : '127.0.0.1'}
                    className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="conn-port" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Port
                  </label>
                  <input
                    id="conn-port"
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="conn-db" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Default Database
                </label>
                <input
                  id="conn-db"
                  type="text"
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  placeholder={dialect === 'mssql' ? 'master' : dialect === 'postgres' ? 'postgres' : 'my_database'}
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              {dialect === 'mssql' && (
                <div>
                  <label htmlFor="conn-auth-type" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Authentication
                  </label>
                  <select
                    id="conn-auth-type"
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as MssqlAuthType)}
                    className="w-full rounded border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="sql">SQL Server Authentication</option>
                    <option value="windows">Windows Authentication (Integrated ODBC)</option>
                    <option value="ntlm">Windows NTLM (Domain + Credentials)</option>
                  </select>
                </div>
              )}

              {!(dialect === 'mssql' && authType === 'windows') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="conn-user" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Username
                    </label>
                    <input
                      id="conn-user"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="conn-pass" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Password {editing?.hasPassword ? '(Encrypted via DPAPI)' : ''}
                    </label>
                    <input
                      id="conn-pass"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editing?.hasPassword ? 'Leave blank to keep stored' : ''}
                      className="w-full rounded border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>
              )}

              {dialect === 'mssql' && authType === 'ntlm' && (
                <div>
                  <label htmlFor="conn-domain" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Windows Domain
                  </label>
                  <input
                    id="conn-domain"
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="CORP"
                    className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-tabular"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={ssl}
                  onChange={(e) => setSsl(e.target.checked)}
                />
                Use encrypted TLS / SSL connection
              </label>
            </>
          )}

          {testResult && (
            <div
              role="status"
              className="rounded border px-3 py-2 text-xs"
              style={{
                borderColor: testResult.ok ? 'var(--status-ok)' : 'var(--status-err)',
                color: testResult.ok ? 'var(--status-ok)' : 'var(--status-err)',
                backgroundColor: 'var(--bg-app)',
              }}
            >
              {testResult.text}
            </div>
          )}

          <div
            className="flex items-center justify-between border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTest()}
                className="rounded border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {testing ? 'Testing...' : 'Test Connection'}
              </button>
              {editing && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDuplicate()}
                    className="rounded border px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="rounded border px-3 py-1.5 text-xs font-medium"
                    style={{
                      borderColor: 'var(--status-err)',
                      color: 'var(--status-err)',
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={closeConnectionModal}
                className="rounded border px-3 py-1.5 text-xs"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {saving ? 'Saving...' : 'Save Connection'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
