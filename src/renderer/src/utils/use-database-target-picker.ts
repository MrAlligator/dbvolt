import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ConnectionProfile, DatabaseSchemaBundle } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

export interface UseDatabaseTargetPickerOptions {
  open: boolean;
  initialConnectionId?: string;
  initialDatabase?: string;
  autoLoadSchema?: boolean;
  autoPickDatabase?: boolean;
}

export interface DatabaseTargetPicker {
  connId: string;
  setConnId: (id: string) => void;
  dbName: string;
  setDbName: (db: string) => void;
  conn: ConnectionProfile | null;
  dbs: string[];
  effectiveDb: string;
  bundle: DatabaseSchemaBundle | null;
  selectConnection: (nextConnId: string) => void;
}

export function useDatabaseTargetPicker(
  options: UseDatabaseTargetPickerOptions
): DatabaseTargetPicker {
  const {
    open,
    initialConnectionId,
    initialDatabase,
    autoLoadSchema = false,
    autoPickDatabase = true,
  } = options;

  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const defaultConnId =
    initialConnectionId ?? (activeTab?.connectionId || connections[0]?.id || '');
  const defaultConn = connections.find((c) => c.id === defaultConnId) ?? connections[0];

  const [connId, setConnId] = useState(defaultConnId);
  const [dbName, setDbName] = useState(
    initialDatabase ?? (activeTab?.database || defaultConn?.database || '')
  );

  const conn = connections.find((c) => c.id === connId) ?? null;
  const dbs = useMemo(() => {
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[connId] ?? [];
  }, [conn, databasesByConn, connId]);

  const effectiveDb = conn?.dialect === 'sqlite' ? 'main' : dbName;
  const bundle: DatabaseSchemaBundle | null =
    connId && effectiveDb ? schemaBundles[`${connId}::${effectiveDb}`] ?? null : null;

  useEffect(() => {
    if (!open || !connId) return;
    if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[connId]?.length)) {
      void loadDatabases(connId).catch(() => undefined);
    }
  }, [open, connId, conn, databasesByConn, loadDatabases]);

  useEffect(() => {
    if (autoPickDatabase && !dbName && dbs.length > 0) {
      setDbName(dbs[0]);
    }
  }, [autoPickDatabase, dbName, dbs]);

  useEffect(() => {
    if (autoLoadSchema && open && connId && effectiveDb && !bundle) {
      void loadSchemaBundle(connId, effectiveDb).catch(() => undefined);
    }
  }, [autoLoadSchema, open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const selectConnection = useCallback((nextConnId: string) => {
    setConnId(nextConnId);
    setDbName('');
  }, []);

  return {
    connId,
    setConnId,
    dbName,
    setDbName,
    conn,
    dbs,
    effectiveDb,
    bundle,
    selectConnection,
  };
}
