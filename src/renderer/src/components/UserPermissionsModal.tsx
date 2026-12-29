import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FilePlus2, Loader2, RefreshCw, Shield, X } from 'lucide-react';
import {
  buildCreateUserSql,
  buildPermissionSql,
  getListUsersSql,
  type PermissionAction,
  type SqlPrivilege,
} from '../../../shared/user-permissions';
import type { BatchResultSet, DbDialect } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

const ALL_PRIVS: SqlPrivilege[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'ALL'];

export function UserPermissionsModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.userPermissionsModal);
  const closeModal = useWorkspaceStore((s) => s.closeUserPermissionsModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const { connId, setConnId, setDbName, conn, dbs, effectiveDb, bundle } =
    useDatabaseTargetPicker({
      open: modal.open,
      initialConnectionId: modal.connectionId || undefined,
      initialDatabase: modal.database || undefined,
    });

  const [tab, setTab] = useState<'grant' | 'create'>('grant');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersResult, setUsersResult] = useState<BatchResultSet | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [action, setAction] = useState<PermissionAction>('GRANT');
  const [principal, setPrincipal] = useState('');
  const [objectKey, setObjectKey] = useState('');
  const [privileges, setPrivileges] = useState<SqlPrivilege[]>(['SELECT']);
  const [newUser, setNewUser] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mysqlHost, setMysqlHost] = useState('%');

  const dialect: DbDialect = conn?.dialect ?? 'mssql';

  const fetchUsers = async (): Promise<void> => {
    if (!connId || !effectiveDb) return;
    const sql = getListUsersSql(dialect);
    if (!sql) {
      setUsersResult(null);
      setUsersError(`User/Role listing is supported for MSSQL, PostgreSQL, and MySQL.`);
      return;
    }
    setLoadingUsers(true);
    setUsersError(null);
    const sessionId = `user-perms-${Date.now()}`;
    try {
      const res = await window.dbvolt.query.execute({
        tabId: sessionId,
        connectionId: connId,
        database: effectiveDb,
        sql,
        rowLimit: 200,
      });
      setUsersResult(res.resultSets?.[0] ?? null);
    } catch (err) {
      setUsersResult(null);
      setUsersError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingUsers(false);
      void window.dbvolt.query.closeTabSession(sessionId).catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb) return;
    void fetchUsers();
    if (!bundle) {
      void loadSchemaBundle(connId, effectiveDb).catch(() => undefined);
    }
  }, [modal.open, connId, effectiveDb]);

  const objects = useMemo(() => bundle?.objects ?? [], [bundle]);

  useEffect(() => {
    if (objects.length > 0 && !objectKey) {
      setObjectKey(`${objects[0].schema}.${objects[0].name}`);
    }
  }, [objects, objectKey]);

  const generatedSql = useMemo(() => {
    if (tab === 'create') {
      return buildCreateUserSql({
        dialect,
        username: newUser,
        password: newPassword,
        host: mysqlHost,
      });
    }
    const [schema = 'dbo', objName = ''] = objectKey.includes('.')
      ? objectKey.split('.', 2)
      : ['', objectKey];
    return buildPermissionSql({
      dialect,
      action,
      privileges,
      schema,
      objectName: objName,
      principal,
      host: mysqlHost,
    });
  }, [tab, dialect, newUser, newPassword, mysqlHost, objectKey, action, privileges, principal]);

  if (!modal.open || typeof document === 'undefined') return null;

  const togglePriv = (p: SqlPrivilege): void => {
    setPrivileges((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="User, Role and Permission Manager"
      onClick={closeModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[84vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"
          style={{ backgroundColor: 'var(--bg-tabstrip)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Manajer User, Role & Hak Akses'
                  : 'User, Role & Permission Manager'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Lihat daftar user/role dan buat script GRANT / REVOKE atau CREATE USER.'
                  : 'Inspect database principals and generate GRANT / REVOKE or CREATE USER scripts.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              className="flex shrink-0 rounded-lg p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {(
                [
                  ['grant', 'GRANT / REVOKE'],
                  ['create', language === 'id' ? 'Buat User' : 'Create User'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className="whitespace-nowrap rounded-md px-2.5 py-1 font-medium"
                  style={{
                    backgroundColor: tab === id ? 'var(--accent-soft)' : 'transparent',
                    color: tab === id ? 'var(--accent-text)' : 'var(--text-muted)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={connId}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
                setObjectKey('');
                setPrincipal('');
              }}
              className="min-w-0 max-w-[220px] rounded-lg px-2 py-1.5 outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.dialect.toUpperCase()})
                </option>
              ))}
            </select>
            <select
              value={effectiveDb}
              onChange={(e) => {
                setDbName(e.target.value);
                setObjectKey('');
                setPrincipal('');
              }}
              className="min-w-0 max-w-[180px] rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {dbs.map((db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={loadingUsers}
            onClick={() => void fetchUsers()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
            <span>{language === 'id' ? 'Segarkan' : 'Refresh'}</span>
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)]">
          {/* Left: Principals List */}
          <div
            className="flex min-h-0 flex-col overflow-y-auto border-b p-3 md:border-r md:border-b-0"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Daftar User & Role' : 'Users & Roles'}
            </div>
            {loadingUsers ? (
              <div className="flex items-center gap-2 py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
              </div>
            ) : usersError ? (
              <div className="text-xs" style={{ color: 'var(--status-warn)' }}>
                {usersError}
              </div>
            ) : (
              <div className="space-y-1">
                {(usersResult?.rows ?? []).map((row, idx) => {
                  const name = String(row[0] ?? '');
                  const typeLabel = row[1] ? String(row[1]) : '';
                  const isSelected = principal === name;
                  return (
                    <button
                      key={`${name}-${idx}`}
                      type="button"
                      onClick={() => setPrincipal(name)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-control)',
                        color: isSelected ? 'var(--accent-text)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="truncate font-mono font-medium">{name}</span>
                      {typeLabel && (
                        <span className="shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {typeLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Grant/Revoke or Create User Form + SQL Preview */}
          <div className="flex min-h-0 flex-col">
            <div className="space-y-3 border-b p-4 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
              {tab === 'grant' ? (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={action}
                      onChange={(e) => setAction(e.target.value as PermissionAction)}
                      className="rounded-lg px-2.5 py-1.5 font-semibold outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: action === 'GRANT' ? 'var(--status-ok)' : 'var(--status-err)',
                      }}
                    >
                      <option value="GRANT">GRANT</option>
                      <option value="REVOKE">REVOKE</option>
                    </select>

                    <input
                      type="text"
                      value={principal}
                      onChange={(e) => setPrincipal(e.target.value)}
                      placeholder={language === 'id' ? 'Nama User / Role...' : 'User / Role name...'}
                      className="rounded-lg px-2.5 py-1.5 font-mono outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />

                    <select
                      value={objectKey}
                      onChange={(e) => setObjectKey(e.target.value)}
                      className="min-w-0 rounded-lg px-2.5 py-1.5 font-mono outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {objects.map((o) => (
                        <option key={`${o.schema}.${o.name}`} value={`${o.schema}.${o.name}`}>
                          {o.schema}.{o.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {ALL_PRIVS.map((p) => {
                      const active = privileges.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => togglePriv(p)}
                          className="rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-control)',
                            border: `1px solid ${active ? 'var(--btn-primary-border)' : 'var(--border-hairline)'}`,
                            color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                          }}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newUser}
                    onChange={(e) => setNewUser(e.target.value)}
                    placeholder="Username"
                    className="rounded-lg px-2.5 py-1.5 font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Password"
                    className="rounded-lg px-2.5 py-1.5 font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  {dialect === 'mysql' && (
                    <input
                      type="text"
                      value={mysqlHost}
                      onChange={(e) => setMysqlHost(e.target.value)}
                      placeholder="Host (e.g. %)"
                      className="rounded-lg px-2.5 py-1.5 font-mono outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            <div
              className="flex items-center justify-between border-b px-4 py-2 text-xs"
              style={{ backgroundColor: 'var(--bg-tabstrip)', borderColor: 'var(--border-hairline)' }}
            >
              <span className="font-mono text-[11px] font-semibold" style={{ color: 'var(--accent-text)' }}>
                Generated SQL ({dialect.toUpperCase()})
              </span>
              <button
                type="button"
                onClick={() => {
                  openNewTab({
                    title: tab === 'create' ? 'create_user.sql' : 'permissions.sql',
                    connectionId: connId,
                    database: effectiveDb,
                    sql: generatedSql,
                  });
                  closeModal();
                }}
                className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>{language === 'id' ? 'Buka di Tab Query' : 'Open in Query Tab'}</span>
              </button>
            </div>

            <pre
              className="min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed select-text"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            >
              <code>{generatedSql}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
