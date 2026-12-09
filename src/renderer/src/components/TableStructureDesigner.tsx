import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Info,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildStructureMutationStatements,
  type StructureColumnDraft,
} from '../../../shared/sql-mutations';
import type { ColumnMeta, ConnectionProfile, UiLanguage } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import type { ObjectTabTarget } from '../store/workspace-store';
import { applyObjectMutationsWithFallback } from '../utils/object-data-client';
import { SqlPreviewModal } from './SqlPreviewModal';

const DIALECT_TYPES: Record<ConnectionProfile['dialect'], string[]> = {
  mssql: [
    'int',
    'bigint',
    'smallint',
    'bit',
    'nvarchar(50)',
    'nvarchar(100)',
    'nvarchar(255)',
    'nvarchar(max)',
    'varchar(50)',
    'varchar(255)',
    'decimal(18, 2)',
    'float',
    'date',
    'datetime',
    'datetime2(3)',
    'uniqueidentifier',
  ],
  postgres: [
    'integer',
    'bigint',
    'smallint',
    'boolean',
    'varchar(100)',
    'varchar(255)',
    'text',
    'numeric(18, 2)',
    'double precision',
    'date',
    'timestamp',
    'timestamptz',
    'uuid',
    'jsonb',
  ],
  mysql: [
    'int',
    'bigint',
    'tinyint(1)',
    'varchar(50)',
    'varchar(100)',
    'varchar(255)',
    'text',
    'decimal(18, 2)',
    'double',
    'date',
    'datetime',
    'timestamp',
    'json',
  ],
  sqlite: ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'],
};

function columnsToDrafts(cols: ColumnMeta[]): StructureColumnDraft[] {
  return cols.map((col, idx) => ({
    id: `orig-${idx}-${col.name}`,
    isNew: false,
    markedForDrop: false,
    originalName: col.name,
    name: col.name,
    dataType: col.dataType,
    nullable: col.nullable !== false,
    defaultValue: col.defaultValue ?? '',
    isPrimaryKey: Boolean(col.isPrimaryKey),
    isAutoIncrement: Boolean(col.isAutoIncrement),
    defaultConstraintName: col.defaultConstraintName,
  }));
}

function isColumnModified(draft: StructureColumnDraft, orig: ColumnMeta | undefined): boolean {
  if (draft.isNew || draft.markedForDrop) return true;
  if (!orig) return false;
  if (draft.name.trim() !== orig.name) return true;
  if (draft.dataType.trim().toLowerCase() !== orig.dataType.trim().toLowerCase()) return true;
  if (draft.nullable !== (orig.nullable !== false)) return true;
  if (draft.defaultValue.trim() !== (orig.defaultValue ?? '').trim()) return true;
  return false;
}

export interface TableStructureDesignerProps {
  connection: ConnectionProfile;
  target: ObjectTabTarget;
  language: UiLanguage;
  readOnly?: boolean;
  onColumnsUpdated: (cols: ColumnMeta[]) => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function TableStructureDesigner({
  connection,
  target,
  language,
  readOnly = false,
  onColumnsUpdated,
  onDirtyChange,
}: TableStructureDesignerProps): React.JSX.Element {
  const t = getTranslations(language);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);

  const [originalCols, setOriginalCols] = useState<ColumnMeta[]>([]);
  const [drafts, setDrafts] = useState<StructureColumnDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewStatements, setPreviewStatements] = useState<string[] | null>(null);

  const fetchStructure = async (force = false): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const cols = await loadColumns(
        connection.id,
        target.database,
        target.schema,
        target.name,
        force
      );
      setOriginalCols(cols);
      setDrafts(columnsToDrafts(cols));
      onColumnsUpdated(cols);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchStructure(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.id, target.database, target.schema, target.name]);

  const origMap = useMemo(() => {
    const m = new Map<string, ColumnMeta>();
    for (const c of originalCols) m.set(c.name, c);
    return m;
  }, [originalCols]);

  const compiledStatements = useMemo(() => {
    if (readOnly) return [];
    try {
      return buildStructureMutationStatements({
        dialect: connection.dialect,
        schema: target.schema,
        table: target.name,
        originalColumns: originalCols,
        draftColumns: drafts,
      });
    } catch {
      return [];
    }
  }, [readOnly, connection.dialect, target.schema, target.name, originalCols, drafts]);

  const isDirty = !readOnly && compiledStatements.length > 0;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current(isDirty);
  }, [isDirty]);

  const handleAddColumn = (): void => {
    const defaultType =
      connection.dialect === 'mssql'
        ? 'nvarchar(100)'
        : connection.dialect === 'sqlite'
          ? 'TEXT'
          : 'varchar(100)';
    setDrafts((prev) => [
      ...prev,
      {
        id: `new-${Date.now()}-${prev.length}`,
        isNew: true,
        name: `new_column_${prev.filter((d) => d.isNew).length + 1}`,
        dataType: defaultType,
        nullable: true,
        defaultValue: '',
        isPrimaryKey: false,
      },
    ]);
  };

  const updateDraft = (
    id: string,
    patch: Partial<StructureColumnDraft>
  ): void => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeOrToggleDrop = (draft: StructureColumnDraft): void => {
    if (draft.isNew) {
      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
    } else {
      updateDraft(draft.id, { markedForDrop: !draft.markedForDrop });
    }
  };

  const handleDiscard = (): void => {
    setDrafts(columnsToDrafts(originalCols));
  };

  const handleExecuteMutations = async (): Promise<void> => {
    if (!previewStatements || previewStatements.length === 0) return;
    await applyObjectMutationsWithFallback(window.dbvolt, connection.dialect, {
      connectionId: connection.id,
      database: target.database,
      statements: previewStatements,
      transactional: connection.dialect !== 'mysql',
    });
    await fetchStructure(true);
    void loadSchemaBundle(connection.id, target.database, true);
  };

  const datalistId = `dtype-list-${connection.dialect}`;
  const isSqlite = connection.dialect === 'sqlite';

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      {/* Action Sub-Toolbar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-2">
          {!readOnly && (
            <button
              type="button"
              onClick={handleAddColumn}
              className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              <span>{t.objAddColumn}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void fetchStructure(true)}
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.objRefresh}</span>
          </button>
        </div>

        {isDirty && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscard}
              className="flex h-7 items-center gap-1 rounded-md px-2.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t.objDiscardChanges}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewStatements(compiledStatements)}
              className="flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {t.objPreviewAndApply} ({compiledStatements.length})
              </span>
            </button>
          </div>
        )}
      </div>

      {!readOnly && isSqlite && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <Info className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
          <span>{t.objSqliteAlterHint}</span>
        </div>
      )}

      {error && (
        <div
          className="border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--status-err)',
          }}
        >
          {error}
        </div>
      )}

      <datalist id={datalistId}>
        {DIALECT_TYPES[connection.dialect].map((dt) => (
          <option key={dt} value={dt} />
        ))}
      </datalist>

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead
            className="sticky top-0 z-10 border-b"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            <tr>
              <th className="w-12 px-3 py-2 font-medium">#</th>
              <th className="min-w-48 px-3 py-2 font-medium">{t.objColNameHeader}</th>
              <th className="min-w-44 px-3 py-2 font-medium">{t.objColTypeHeader}</th>
              <th className="w-20 px-3 py-2 text-center font-medium">{t.objColKeyHeader}</th>
              <th className="w-24 px-3 py-2 text-center font-medium">{t.objColNullableHeader}</th>
              <th className="min-w-44 px-3 py-2 font-medium">{t.objColDefaultHeader}</th>
              <th className="min-w-36 px-3 py-2 font-medium">{t.objColExtraHeader}</th>
              {!readOnly && (
                <th className="w-16 px-3 py-2 text-center font-medium">{t.objColActionsHeader}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {drafts.map((col, idx) => {
              const orig = col.originalName ? origMap.get(col.originalName) : undefined;
              const modified = isColumnModified(col, orig);
              const lockExistingSqliteProps = !readOnly && isSqlite && !col.isNew;

              let rowBg: string | undefined;
              if (col.markedForDrop) rowBg = 'rgba(248, 113, 113, 0.10)';
              else if (col.isNew) rowBg = 'rgba(52, 211, 153, 0.09)';
              else if (modified) rowBg = 'rgba(251, 191, 36, 0.09)';

              return (
                <tr
                  key={col.id}
                  className="border-b transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: rowBg,
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <td
                    className="px-3 py-1.5 font-mono-tabular text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {col.markedForDrop ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                        style={{
                          backgroundColor: 'rgba(248, 113, 113, 0.2)',
                          color: 'var(--status-err)',
                        }}
                      >
                        {t.objDropBadge}
                      </span>
                    ) : col.isNew ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                        style={{
                          backgroundColor: 'rgba(52, 211, 153, 0.2)',
                          color: '#34d399',
                        }}
                      >
                        {t.objNewBadge}
                      </span>
                    ) : modified ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                        style={{
                          backgroundColor: 'rgba(251, 191, 36, 0.2)',
                          color: 'var(--status-warn)',
                        }}
                      >
                        {t.objModifiedBadge}
                      </span>
                    ) : (
                      idx + 1
                    )}
                  </td>

                  <td className="px-3 py-1.5">
                    {readOnly || col.markedForDrop ? (
                      <span
                        className={`font-mono-tabular ${col.markedForDrop ? 'line-through opacity-60' : ''}`}
                      >
                        {col.name}
                      </span>
                    ) : (
                      <input
                        type="text"
                        value={col.name}
                        onChange={(e) => updateDraft(col.id, { name: e.target.value })}
                        className="w-full rounded-md px-2 py-1 font-mono-tabular text-xs"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    )}
                  </td>

                  <td className="px-3 py-1.5">
                    {readOnly || col.markedForDrop || lockExistingSqliteProps ? (
                      <span
                        className="font-mono-tabular text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {col.dataType}
                      </span>
                    ) : (
                      <input
                        type="text"
                        list={datalistId}
                        value={col.dataType}
                        onChange={(e) => updateDraft(col.id, { dataType: e.target.value })}
                        className="w-full rounded-md px-2 py-1 font-mono-tabular text-xs"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--accent-text)',
                        }}
                      />
                    )}
                  </td>

                  <td className="px-3 py-1.5 text-center">
                    {col.isNew && !readOnly ? (
                      <input
                        type="checkbox"
                        checked={col.isPrimaryKey}
                        onChange={(e) =>
                          updateDraft(col.id, {
                            isPrimaryKey: e.target.checked,
                            nullable: e.target.checked ? false : col.nullable,
                          })
                        }
                        title="Primary Key"
                      />
                    ) : col.isPrimaryKey ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                        <KeyRound className="h-3 w-3" />
                        PK
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>-</span>
                    )}
                  </td>

                  <td className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      disabled={
                        readOnly ||
                        Boolean(col.markedForDrop) ||
                        col.isPrimaryKey ||
                        lockExistingSqliteProps
                      }
                      checked={col.nullable}
                      onChange={(e) => updateDraft(col.id, { nullable: e.target.checked })}
                    />
                  </td>

                  <td className="px-3 py-1.5">
                    {readOnly || col.markedForDrop || lockExistingSqliteProps ? (
                      <span
                        className="font-mono-tabular text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {col.defaultValue || 'NULL'}
                      </span>
                    ) : (
                      <input
                        type="text"
                        value={col.defaultValue}
                        placeholder="NULL / none"
                        onChange={(e) => updateDraft(col.id, { defaultValue: e.target.value })}
                        className="w-full rounded-md px-2 py-1 font-mono-tabular text-xs"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    )}
                  </td>

                  <td className="px-3 py-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {col.isAutoIncrement && (
                        <span
                          className="rounded px-1.5 py-0.5 font-mono-tabular text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-hover)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          AUTO / IDENTITY
                        </span>
                      )}
                      {orig?.foreignKey && (
                        <span
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-tabular text-[10px]"
                          style={{
                            backgroundColor: 'rgba(56, 189, 248, 0.14)',
                            color: 'var(--fk-link)',
                          }}
                          title={`${orig.foreignKey.referencedSchema}.${orig.foreignKey.referencedTable}(${orig.foreignKey.referencedColumn})`}
                        >
                          <Link2 className="h-2.5 w-2.5" />
                          {orig.foreignKey.referencedTable}
                        </span>
                      )}
                    </div>
                  </td>

                  {!readOnly && (
                    <td className="px-3 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeOrToggleDrop(col)}
                        title={col.markedForDrop ? t.objRestoreColumn : t.objDropColumn}
                        className="rounded-md p-1 transition-colors hover:bg-[var(--bg-active)]"
                        style={{
                          color: col.markedForDrop ? 'var(--accent-text)' : 'var(--status-err)',
                        }}
                      >
                        {col.markedForDrop ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SqlPreviewModal
        open={previewStatements !== null}
        statements={previewStatements ?? []}
        language={language}
        nonTransactionalWarning={connection.dialect === 'mysql'}
        onClose={() => setPreviewStatements(null)}
        onOpenInQueryTab={(sql) => {
          openNewTab({
            title: `alter_${target.name}.sql`,
            connectionId: connection.id,
            database: target.database,
            sql,
          });
        }}
        onConfirmExecute={handleExecuteMutations}
      />
    </div>
  );
}
