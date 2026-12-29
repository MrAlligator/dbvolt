import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  KeyRound,
  Link2,
  ListPlus,
  ListTree,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  buildStructureMutationStatements,
  composeColumnDataType,
  defaultLengthForBaseType,
  parseColumnDataType,
  qualifyObject,
  quoteIdent,
  typeSupportsLength,
  type StructureColumnDraft,
} from '../../../shared/sql-mutations';
import type {
  ColumnMeta,
  ConnectionProfile,
  DbDialect,
  UiLanguage,
  UiTheme,
} from '../../../shared/types';
import { isDarkTheme as isDarkStudioTheme } from '../../../shared/ui-preferences';
import { getTranslations } from '../i18n/translations';
import {
  getWorkspaceStore,
  useWorkspaceStore,
  type ObjectTabTarget,
} from '../store/workspace-store';
import {
  applyObjectMutationsWithFallback,
  fetchSchemaTriggersWithFallback,
  fetchTableConstraintsWithFallback,
  fetchTableIndexesWithFallback,
  type SchemaTriggerInfo,
  type TableConstraintInfo,
  type TableIndexInfo,
} from '../utils/object-data-client';
import {
  buildObjectCacheKey,
  getCachedObjectStructure,
  invalidateObjectViewCache,
  resolveSeedColumnsFromCatalog,
  setCachedObjectStructure,
} from '../utils/object-view-cache';
import { ObjectDefinitionEditor } from './ObjectDefinitionEditor';
import { SqlPreviewModal } from './SqlPreviewModal';
import {
  DataGridSkeletonRows,
  LoadingProgressBar,
  StructureSkeletonRows,
} from './TableSkeleton';

type StructureSubTab =
  | 'ddl'
  | 'columns'
  | 'indexes'
  | 'foreignKeys'
  | 'constraints'
  | 'triggers';

const BASE_TYPES_BY_DIALECT: Record<DbDialect, string[]> = {
  mssql: [
    'int',
    'bigint',
    'smallint',
    'tinyint',
    'bit',
    'decimal',
    'numeric',
    'float',
    'money',
    'nvarchar',
    'varchar',
    'nchar',
    'char',
    'text',
    'ntext',
    'date',
    'datetime',
    'datetime2',
    'smalldatetime',
    'datetimeoffset',
    'time',
    'uniqueidentifier',
    'varbinary',
    'xml',
  ],
  postgres: [
    'integer',
    'bigint',
    'smallint',
    'boolean',
    'numeric',
    'double precision',
    'real',
    'varchar',
    'character varying',
    'char',
    'text',
    'date',
    'timestamp',
    'timestamptz',
    'time',
    'uuid',
    'jsonb',
    'json',
    'bytea',
  ],
  mysql: [
    'int',
    'bigint',
    'smallint',
    'tinyint',
    'decimal',
    'double',
    'float',
    'varchar',
    'char',
    'text',
    'mediumtext',
    'longtext',
    'date',
    'datetime',
    'timestamp',
    'time',
    'json',
    'blob',
  ],
  sqlite: ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'],
  oracle: ['NUMBER', 'VARCHAR2', 'NVARCHAR2', 'CHAR', 'DATE', 'TIMESTAMP', 'CLOB', 'BLOB'],
  mongodb: ['string', 'int', 'double', 'bool', 'date', 'objectId', 'array', 'object'],
  duckdb: ['INTEGER', 'BIGINT', 'DOUBLE', 'VARCHAR', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'JSON'],
  odbc: ['INTEGER', 'BIGINT', 'DECIMAL', 'VARCHAR', 'CHAR', 'TEXT', 'DATE', 'TIMESTAMP'],
  clickhouse: ['Int32', 'Int64', 'UInt64', 'Float64', 'String', 'Date', 'DateTime', 'Bool'],
};

function getBaseTypeColor(baseType: string, isDark: boolean): string {
  const lower = baseType.trim().toLowerCase();
  if (/(char|text|xml|clob)/.test(lower)) {
    return isDark ? '#6ee7b7' : '#047857';
  }
  if (/(date|time|year)/.test(lower)) {
    return isDark ? '#fbbf24' : '#b45309';
  }
  if (/(int|decimal|numeric|float|double|real|money|serial)/.test(lower)) {
    return isDark ? '#93c5fd' : '#0369a1';
  }
  if (/(bit|bool|uuid|uniqueidentifier|json)/.test(lower)) {
    return isDark ? '#c4b5fd' : '#6d28d9';
  }
  return 'var(--text-primary)';
}

function getDefaultPresets(dialect: DbDialect): Array<{ label: string; value: string }> {
  const nowExpr =
    dialect === 'mssql'
      ? 'GETDATE()'
      : dialect === 'sqlite'
        ? 'CURRENT_TIMESTAMP'
        : 'CURRENT_TIMESTAMP';
  return [
    { label: '(None)', value: '' },
    { label: 'NULL', value: 'NULL' },
    { label: "'' (Empty String)", value: "''" },
    { label: '0', value: '0' },
    { label: '1', value: '1' },
    { label: nowExpr, value: nowExpr },
  ];
}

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
    comment: col.comment ?? '',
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
  if ((draft.comment ?? '').trim() !== (orig.comment ?? '').trim()) return true;
  if (Boolean(draft.isAutoIncrement) !== Boolean(orig.isAutoIncrement)) return true;
  return false;
}

export interface TableStructureDesignerProps {
  connection: ConnectionProfile;
  target: ObjectTabTarget;
  language: UiLanguage;
  theme: UiTheme;
  readOnly?: boolean;
  onColumnsUpdated: (cols: ColumnMeta[]) => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function TableStructureDesigner({
  connection,
  target,
  language,
  theme,
  readOnly = false,
  onColumnsUpdated,
  onDirtyChange,
}: TableStructureDesignerProps): React.JSX.Element {
  const t = getTranslations(language);
  const isDark = isDarkStudioTheme(theme);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);

  const [subTab, setSubTab] = useState<StructureSubTab>('columns');
  const [compactDensity, setCompactDensity] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const objectCacheKey = buildObjectCacheKey(
    connection.id,
    target.database,
    target.schema,
    target.name
  );
  const initialStructRef = useRef(getCachedObjectStructure(objectCacheKey));
  const initialStruct = initialStructRef.current;

  const [originalCols, setOriginalCols] = useState<ColumnMeta[]>(() => {
    if (initialStruct) return initialStruct.originalCols;
    const s = getWorkspaceStore().getState();
    return resolveSeedColumnsFromCatalog({
      connectionId: connection.id,
      database: target.database,
      schema: target.schema,
      name: target.name,
      columnsByTable: s.columnsByTable,
      schemaBundles: s.schemaBundles,
    });
  });
  const [drafts, setDrafts] = useState<StructureColumnDraft[]>(() =>
    initialStruct
      ? columnsToDrafts(initialStruct.originalCols)
      : columnsToDrafts(originalCols)
  );
  const [indexes, setIndexes] = useState<TableIndexInfo[]>(
    () => initialStruct?.indexes ?? []
  );
  const [constraints, setConstraints] = useState<TableConstraintInfo[]>([]);
  const [triggers, setTriggers] = useState<SchemaTriggerInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(() => !initialStruct);
  const [error, setError] = useState<string | null>(null);

  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  // Expanded comment modal for long descriptions (⤢ icon in Comment cell)
  const [commentModalDraftId, setCommentModalDraftId] = useState<string | null>(null);
  const [defaultPresetMenuId, setDefaultPresetMenuId] = useState<string | null>(null);

  const fetchStructure = async (force = false): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [cols, idxList, constraintList, triggerList] = await Promise.all([
        loadColumns(connection.id, target.database, target.schema, target.name, force),
        readOnly
          ? Promise.resolve([])
          : fetchTableIndexesWithFallback(window.dbvolt, connection.dialect, {
              connectionId: connection.id,
              database: target.database,
              schema: target.schema,
              table: target.name,
            }),
        readOnly
          ? Promise.resolve([])
          : fetchTableConstraintsWithFallback(window.dbvolt, connection.dialect, {
              connectionId: connection.id,
              database: target.database,
              schema: target.schema,
              table: target.name,
            }),
        readOnly
          ? Promise.resolve([])
          : fetchSchemaTriggersWithFallback(window.dbvolt, connection.dialect, {
              connectionId: connection.id,
              database: target.database,
              schema: target.schema,
            }),
      ]);
      const tableTriggers = triggerList.filter(
        (tr) => tr.tableName.toLowerCase() === target.name.toLowerCase()
      );
      setOriginalCols(cols);
      setDrafts(columnsToDrafts(cols));
      setIndexes(idxList);
      setConstraints(constraintList);
      setTriggers(tableTriggers);
      onColumnsUpdated(cols);
      setCachedObjectStructure(objectCacheKey, {
        originalCols: cols,
        indexes: idxList,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSubTab('columns');
    setSearchQuery('');
    const cached = getCachedObjectStructure(objectCacheKey);
    if (cached) {
      onColumnsUpdated(cached.originalCols);
      if (!readOnly) {
        void Promise.all([
          fetchTableConstraintsWithFallback(window.dbvolt, connection.dialect, {
            connectionId: connection.id,
            database: target.database,
            schema: target.schema,
            table: target.name,
          }),
          fetchSchemaTriggersWithFallback(window.dbvolt, connection.dialect, {
            connectionId: connection.id,
            database: target.database,
            schema: target.schema,
          }),
        ]).then(([cList, tList]) => {
          setConstraints(cList);
          setTriggers(
            tList.filter((tr) => tr.tableName.toLowerCase() === target.name.toLowerCase())
          );
        });
      }
      return;
    }
    void fetchStructure(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectCacheKey]);

  useEffect(() => {
    if (!defaultPresetMenuId) return;
    const close = (): void => setDefaultPresetMenuId(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [defaultPresetMenuId]);

  const origMap = useMemo(() => {
    const m = new Map<string, ColumnMeta>();
    for (const c of originalCols) m.set(c.name, c);
    return m;
  }, [originalCols]);

  const { compiledStatements, compileError } = useMemo(() => {
    if (readOnly) return { compiledStatements: [] as string[], compileError: null };
    try {
      const stmts = buildStructureMutationStatements({
        dialect: connection.dialect,
        schema: target.schema,
        table: target.name,
        originalColumns: originalCols,
        draftColumns: drafts,
      });
      return { compiledStatements: stmts, compileError: null };
    } catch (err) {
      return {
        compiledStatements: [] as string[],
        compileError: err instanceof Error ? err.message : String(err),
      };
    }
  }, [readOnly, connection.dialect, target.schema, target.name, originalCols, drafts]);

  const isDirty = !readOnly && compiledStatements.length > 0;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current(isDirty);
  }, [isDirty]);

  const createNewColumnDraft = (seqNum: number): StructureColumnDraft => {
    const defaultType =
      connection.dialect === 'mssql'
        ? 'nvarchar(50)'
        : connection.dialect === 'sqlite'
          ? 'TEXT'
          : 'varchar(50)';
    return {
      id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isNew: true,
      name: `column_${seqNum}`,
      dataType: defaultType,
      nullable: true,
      defaultValue: '',
      comment: '',
      isPrimaryKey: false,
      isAutoIncrement: false,
    };
  };

  const handleAddColumnAtEnd = (): void => {
    setSubTab('columns');
    setDrafts((prev) => [
      ...prev,
      createNewColumnDraft(prev.filter((d) => d.isNew).length + 1),
    ]);
  };

  const handleInsertColumnBelow = (afterId: string): void => {
    setDrafts((prev) => {
      const idx = prev.findIndex((d) => d.id === afterId);
      const created = createNewColumnDraft(prev.filter((d) => d.isNew).length + 1);
      if (idx === -1) return [...prev, created];
      const next = [...prev];
      next.splice(idx + 1, 0, created);
      return next;
    });
  };

  const handleDuplicateColumn = (source: StructureColumnDraft): void => {
    setDrafts((prev) => {
      const idx = prev.findIndex((d) => d.id === source.id);
      const copy: StructureColumnDraft = {
        id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isNew: true,
        name: `${source.name}_copy`,
        dataType: source.dataType,
        nullable: source.nullable,
        defaultValue: source.defaultValue,
        comment: source.comment ?? '',
        isPrimaryKey: false,
        isAutoIncrement: false,
      };
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const updateDraft = (id: string, patch: Partial<StructureColumnDraft>): void => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleBaseTypeChange = (col: StructureColumnDraft, nextBaseType: string): void => {
    const parsed = parseColumnDataType(col.dataType);
    const nextLen = typeSupportsLength(connection.dialect, nextBaseType)
      ? parsed.length || defaultLengthForBaseType(connection.dialect, nextBaseType)
      : '';
    updateDraft(col.id, {
      dataType: composeColumnDataType(connection.dialect, nextBaseType, nextLen),
    });
  };

  const handleLengthChange = (col: StructureColumnDraft, nextLength: string): void => {
    const parsed = parseColumnDataType(col.dataType);
    updateDraft(col.id, {
      dataType: composeColumnDataType(connection.dialect, parsed.baseType, nextLength),
    });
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

  const handleCopyPreviewSql = async (): Promise<void> => {
    if (compiledStatements.length === 0) return;
    try {
      await navigator.clipboard.writeText(compiledStatements.join('\n\n'));
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleExecuteMutations = async (): Promise<void> => {
    if (compiledStatements.length === 0) return;
    await applyObjectMutationsWithFallback(window.dbvolt, connection.dialect, {
      connectionId: connection.id,
      database: target.database,
      statements: compiledStatements,
      transactional: connection.dialect !== 'mysql',
    });
    invalidateObjectViewCache(connection.id, target.database, target.schema, target.name);
    await fetchStructure(true);
    void loadSchemaBundle(connection.id, target.database, true);
  };

  const isSqlite = connection.dialect === 'sqlite';
  const lowerQuery = searchQuery.trim().toLowerCase();
  const filteredDrafts = useMemo(
    () =>
      drafts.filter(
        (d) =>
          !lowerQuery ||
          d.name.toLowerCase().includes(lowerQuery) ||
          (d.comment ?? '').toLowerCase().includes(lowerQuery) ||
          d.dataType.toLowerCase().includes(lowerQuery)
      ),
    [drafts, lowerQuery]
  );

  const foreignKeys = useMemo(
    () =>
      originalCols
        .filter((c) => Boolean(c.foreignKey))
        .map((c) => ({
          column: c.name,
          fk: c.foreignKey!,
        })),
    [originalCols]
  );

  const fullTableDdl = useMemo(() => {
    if (originalCols.length === 0) return undefined;
    const d = connection.dialect;
    const qualified = qualifyObject(d, target.schema, target.name);
    const colLines = originalCols.map((col) => {
      const parts: string[] = [`${quoteIdent(d, col.name)} ${col.dataType}`];
      if (col.isAutoIncrement) {
        if (d === 'mssql') parts.push('IDENTITY(1,1)');
        else if (d === 'mysql') parts.push('AUTO_INCREMENT');
        else if (d === 'postgres') parts.push('GENERATED BY DEFAULT AS IDENTITY');
      }
      if (col.nullable === false) parts.push('NOT NULL');
      if (
        col.defaultValue !== undefined &&
        col.defaultValue !== null &&
        String(col.defaultValue).trim() !== ''
      ) {
        parts.push(`DEFAULT ${String(col.defaultValue).trim()}`);
      }
      return `  ${parts.join(' ')}`;
    });

    const pkConstraint = constraints.find((c) => c.kind === 'PRIMARY KEY');
    const pkCols = originalCols
      .filter((col) => col.isPrimaryKey)
      .map((col) => quoteIdent(d, col.name));
    if (pkCols.length > 0) {
      const pkPrefix = pkConstraint?.name
        ? `CONSTRAINT ${quoteIdent(d, pkConstraint.name)} `
        : '';
      colLines.push(`  ${pkPrefix}PRIMARY KEY (${pkCols.join(', ')})`);
    }

    for (const item of foreignKeys) {
      const fkPrefix = item.fk.constraintName
        ? `CONSTRAINT ${quoteIdent(d, item.fk.constraintName)} `
        : '';
      const refTbl = qualifyObject(
        d,
        item.fk.referencedSchema,
        item.fk.referencedTable
      );
      colLines.push(
        `  ${fkPrefix}FOREIGN KEY (${quoteIdent(d, item.column)}) REFERENCES ${refTbl} (${quoteIdent(d, item.fk.referencedColumn)})`
      );
    }

    for (const c of constraints) {
      if (c.kind === 'CHECK' && c.definition) {
        colLines.push(
          `  CONSTRAINT ${quoteIdent(d, c.name)} CHECK ${c.definition.startsWith('(') ? c.definition : `(${c.definition})`}`
        );
      } else if (c.kind === 'UNIQUE' && c.definition) {
        const uqCols = c.definition
          .split(',')
          .map((s) => quoteIdent(d, s.trim()))
          .join(', ');
        colLines.push(`  CONSTRAINT ${quoteIdent(d, c.name)} UNIQUE (${uqCols})`);
      }
    }

    const blocks: string[] = [
      `CREATE TABLE ${qualified} (\n${colLines.join(',\n')}\n);`,
    ];

    for (const ix of indexes) {
      if (ix.isPrimary) continue;
      const uniq = ix.isUnique ? 'UNIQUE ' : '';
      const typeWord =
        d === 'mssql' && ix.type && ix.type.toUpperCase() !== 'HEAP'
          ? `${ix.type.toUpperCase()} `
          : '';
      const ixCols = ix.columns
        .split(',')
        .map((s) => quoteIdent(d, s.trim()))
        .join(', ');
      blocks.push(
        `CREATE ${uniq}${typeWord}INDEX ${quoteIdent(d, ix.name)} ON ${qualified} (${ixCols});`
      );
    }

    for (const tr of triggers) {
      if (tr.ddl.trim()) {
        blocks.push(tr.ddl.trim());
      }
    }

    return blocks.join('\n\n');
  }, [
    connection.dialect,
    constraints,
    foreignKeys,
    indexes,
    originalCols,
    target.name,
    target.schema,
    triggers,
  ]);

  const activeCommentDraft = commentModalDraftId
    ? drafts.find((d) => d.id === commentModalDraftId) ?? null
    : null;

  const cellPad = compactDensity ? 'py-1 px-2' : 'py-2 px-2.5';
  const defaultPresets = getDefaultPresets(connection.dialect);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      {/* DBX-Style Structure Sub-Navigation Bar: DDL | Kolom | Indeks | Kunci Asing + Search & +Tambah Kolom */}
      <div
        className="flex h-10 shrink-0 items-center justify-between gap-3 border-b px-3 select-none"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex h-full items-center gap-4">
          {!readOnly && (
            <button
              type="button"
              onClick={() => setSubTab('ddl')}
              className="relative flex h-full items-center text-xs font-medium transition-colors"
              style={{
                color: subTab === 'ddl' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <span>{t.objStructTabDdl}</span>
              {subTab === 'ddl' && (
                <span
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSubTab('columns')}
            className="relative flex h-full items-center gap-1.5 text-xs font-medium transition-colors"
            style={{
              color: subTab === 'columns' ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            <span>{t.objStructTabColumns}</span>
            <span
              className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
              style={{
                backgroundColor: 'var(--bg-hover)',
                color: 'var(--text-secondary)',
              }}
            >
              {drafts.length}
            </span>
            {subTab === 'columns' && (
              <span
                className="absolute inset-x-0 bottom-0 h-[2px]"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            )}
          </button>

          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('indexes')}
                className="relative flex h-full items-center gap-1.5 text-xs font-medium transition-colors"
                style={{
                  color: subTab === 'indexes' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span>{t.objStructTabIndexes}</span>
                {indexes.length > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {indexes.length}
                  </span>
                )}
                {subTab === 'indexes' && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSubTab('foreignKeys')}
                className="relative flex h-full items-center gap-1.5 text-xs font-medium transition-colors"
                style={{
                  color:
                    subTab === 'foreignKeys' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span>{t.objStructTabForeignKeys}</span>
                {foreignKeys.length > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {foreignKeys.length}
                  </span>
                )}
                {subTab === 'foreignKeys' && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSubTab('constraints')}
                className="relative flex h-full items-center gap-1.5 text-xs font-medium transition-colors"
                style={{
                  color:
                    subTab === 'constraints' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span>{t.objStructTabConstraints}</span>
                {constraints.length > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {constraints.length}
                  </span>
                )}
                {subTab === 'constraints' && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSubTab('triggers')}
                className="relative flex h-full items-center gap-1.5 text-xs font-medium transition-colors"
                style={{
                  color:
                    subTab === 'triggers' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span>{t.objStructTabTriggers}</span>
                {triggers.length > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {triggers.length}
                  </span>
                )}
                {subTab === 'triggers' && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            </>
          )}
        </div>

        {/* Right Controls: Density (Ringkas / Lega), Search Column/Comment, + Tambah Kolom, Refresh */}
        <div className="flex items-center gap-2">
          {subTab === 'columns' && (
            <>
              <select
                aria-label="Row density"
                value={compactDensity ? 'compact' : 'comfortable'}
                onChange={(e) => setCompactDensity(e.target.value === 'compact')}
                className="h-7 rounded-md px-2 text-xs focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <option value="compact">{t.objDensityCompact}</option>
                <option value="comfortable">{t.objDensityComfortable}</option>
              </select>

              <div
                className="flex h-7 w-44 items-center gap-1.5 rounded-md px-2"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.objSearchColComment}
                  className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
            </>
          )}

          {!readOnly && (
            <button
              type="button"
              onClick={handleAddColumnAtEnd}
              className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t.objAddColumn}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void fetchStructure(true)}
            title={t.objRefresh}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <LoadingProgressBar visible={loading} />

      {/* Sub-Tab: DDL */}
      {subTab === 'ddl' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <ObjectDefinitionEditor
            connection={connection}
            target={target}
            language={language}
            theme={theme}
            readOnly
            overrideDdl={fullTableDdl}
            onDirtyChange={() => undefined}
          />
        </div>
      )}

      {/* Sub-Tab: Indexes */}
      {subTab === 'indexes' && (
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
                <th className="w-12 border-r px-3 py-2 text-center font-medium" style={{ borderColor: 'var(--border-hairline)' }}>#</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objIndexNameHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objIndexColsHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objIndexTypeHeader}</th>
                <th className="px-3 py-2 font-medium">{t.objIndexUniqueHeader}</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {loading ? (
                <DataGridSkeletonRows columnCount={4} rowCount={6} />
              ) : indexes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {t.emptyCategory}
                  </td>
                </tr>
              ) : (
                indexes.map((ix, i) => (
                  <tr
                    key={ix.name}
                    className="border-b hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="border-r px-3 py-1.5 text-center" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                      {i + 1}
                    </td>
                    <td className="border-r px-3 py-1.5 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>
                      <div className="flex items-center gap-1.5">
                        {ix.isPrimary ? (
                          <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        ) : (
                          <ListTree className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        )}
                        <span>{ix.name}</span>
                        <span
                          className="rounded px-1.5 py-0.2 text-[9.5px] font-semibold uppercase"
                          style={{
                            backgroundColor: ix.isPrimary
                              ? 'rgba(251, 191, 36, 0.16)'
                              : 'rgba(56, 189, 248, 0.14)',
                            color: ix.isPrimary ? '#fbbf24' : '#38bdf8',
                          }}
                        >
                          {ix.isPrimary ? t.objPrimaryKeyBadge : t.objIndexBadge}
                        </span>
                      </div>
                    </td>
                    <td className="border-r px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)', color: 'var(--accent-text)' }}>
                      {ix.columns}
                    </td>
                    <td className="border-r px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}>
                      {ix.type}
                    </td>
                    <td className="px-3 py-1.5">
                      {ix.isPrimary ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                          <KeyRound className="h-3 w-3" />
                          PRIMARY KEY
                        </span>
                      ) : ix.isUnique ? (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">
                          UNIQUE INDEX
                        </span>
                      ) : (
                        <span className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          INDEX (NON-UNIQUE)
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab: Foreign Keys */}
      {subTab === 'foreignKeys' && (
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
                <th className="w-12 border-r px-3 py-2 text-center font-medium" style={{ borderColor: 'var(--border-hairline)' }}>#</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objFkNameHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objFkSourceColHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objFkTargetTableHeader}</th>
                <th className="px-3 py-2 font-medium">{t.objFkTargetColHeader}</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {loading ? (
                <DataGridSkeletonRows columnCount={4} rowCount={5} />
              ) : foreignKeys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {t.emptyCategory}
                  </td>
                </tr>
              ) : (
                foreignKeys.map((item, i) => (
                  <tr
                    key={`${item.fk.constraintName}-${item.column}`}
                    className="border-b hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="border-r px-3 py-1.5 text-center" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                      {i + 1}
                    </td>
                    <td className="border-r px-3 py-1.5 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>
                      {item.fk.constraintName}
                    </td>
                    <td className="border-r px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)', color: 'var(--accent-text)' }}>
                      {item.column}
                    </td>
                    <td className="border-r px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)', color: 'var(--fk-link)' }}>
                      {item.fk.referencedSchema}.{item.fk.referencedTable}
                    </td>
                    <td className="px-3 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {item.fk.referencedColumn}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab: Constraints (View) */}
      {subTab === 'constraints' && (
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
                <th className="w-12 border-r px-3 py-2 text-center font-medium" style={{ borderColor: 'var(--border-hairline)' }}>#</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objConstraintNameHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objConstraintTypeHeader}</th>
                <th className="px-3 py-2 font-medium">{t.objConstraintDefHeader}</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {loading ? (
                <DataGridSkeletonRows columnCount={4} rowCount={5} />
              ) : constraints.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {t.emptyCategory}
                  </td>
                </tr>
              ) : (
                constraints.map((con, i) => (
                  <tr
                    key={`${con.kind}-${con.name}-${i}`}
                    className="border-b hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="border-r px-3 py-1.5 text-center" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                      {i + 1}
                    </td>
                    <td className="border-r px-3 py-1.5 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                        <span>{con.name}</span>
                      </div>
                    </td>
                    <td className="border-r px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor:
                            con.kind === 'PRIMARY KEY'
                              ? 'rgba(251, 191, 36, 0.16)'
                              : con.kind === 'FOREIGN KEY'
                                ? 'rgba(56, 189, 248, 0.16)'
                                : con.kind === 'CHECK'
                                  ? 'rgba(52, 211, 153, 0.15)'
                                  : 'var(--bg-hover)',
                          color:
                            con.kind === 'PRIMARY KEY'
                              ? '#fbbf24'
                              : con.kind === 'FOREIGN KEY'
                                ? '#38bdf8'
                                : con.kind === 'CHECK'
                                  ? '#34d399'
                                  : 'var(--text-secondary)',
                        }}
                      >
                        {con.kind}
                      </span>
                    </td>
                    <td className="px-3 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {con.definition || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab: Triggers (View) */}
      {subTab === 'triggers' && (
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
                <th className="w-12 border-r px-3 py-2 text-center font-medium" style={{ borderColor: 'var(--border-hairline)' }}>#</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objTriggerNameHeader}</th>
                <th className="border-r px-3 py-2 font-medium" style={{ borderColor: 'var(--border-hairline)' }}>{t.objTriggerStatusHeader}</th>
                <th className="px-3 py-2 font-medium">{t.objTriggerDdlHeader}</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {loading ? (
                <DataGridSkeletonRows columnCount={4} rowCount={4} />
              ) : triggers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {t.emptyCategory}
                  </td>
                </tr>
              ) : (
                triggers.map((tr, i) => {
                  const isEnabled = tr.status.toLowerCase().includes('enabled');
                  return (
                    <tr
                      key={tr.name}
                      className="border-b hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <td className="border-r px-3 py-1.5 text-center align-top" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                        {i + 1}
                      </td>
                      <td className="border-r px-3 py-1.5 align-top font-medium" style={{ borderColor: 'var(--border-hairline)' }}>
                        <div className="flex items-center gap-1.5">
                          <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span>{tr.name}</span>
                        </div>
                      </td>
                      <td className="border-r px-3 py-1.5 align-top" style={{ borderColor: 'var(--border-hairline)' }}>
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: isEnabled
                              ? 'rgba(52, 211, 153, 0.16)'
                              : 'rgba(244, 63, 94, 0.16)',
                            color: isEnabled ? '#34d399' : '#fb7185',
                          }}
                        >
                          {tr.status}
                        </span>
                      </td>
                      <td className="px-3 py-1.5">
                        <pre className="max-h-28 overflow-auto whitespace-pre-wrap text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {tr.ddl || '-'}
                        </pre>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab: Columns Spreadsheet Grid + Docked Bottom Live SQL Preview */}
      {subTab === 'columns' && (
        <>
          {!readOnly && isSqlite && (
            <div
              className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs"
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

          {(error || compileError) && (
            <div
              className="shrink-0 border-b px-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--status-err)',
              }}
            >
              {error || compileError}
            </div>
          )}

          {/* Spreadsheet Column Grid */}
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead
                className="sticky top-0 z-10"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  color: 'var(--text-secondary)',
                }}
              >
                <tr>
                  <th
                    className="w-11 border-b border-r px-2 py-2 text-center font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    #
                  </th>
                  {!readOnly && (
                    <th
                      className="w-24 border-b border-r px-2 py-2 text-center font-medium"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {t.objColActionsHeader}
                    </th>
                  )}
                  <th
                    className="min-w-44 border-b border-r px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColNameHeader}
                  </th>
                  <th
                    className="w-40 border-b border-r px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColTypeHeader}
                  </th>
                  <th
                    className="w-24 border-b border-r px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColLengthHeader}
                  </th>
                  <th
                    className="w-20 border-b border-r px-2 py-2 text-center font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColNullableHeader}
                  </th>
                  <th
                    className="w-24 border-b border-r px-2 py-2 text-center font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColPkHeader}
                  </th>
                  <th
                    className="min-w-40 border-b border-r px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColDefaultHeader}
                  </th>
                  <th
                    className="min-w-48 border-b border-r px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColCommentHeader}
                  </th>
                  <th
                    className="min-w-40 border-b px-2.5 py-2 font-medium"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {t.objColAdvancedHeader}
                  </th>
                </tr>
              </thead>

              <tbody
                className={`font-mono-tabular ${!loading && filteredDrafts.length > 0 ? 'dbvolt-rows-enter' : ''}`}
              >
                {loading ? (
                  <StructureSkeletonRows
                    readOnly={readOnly}
                    rowCount={Math.max(6, Math.min(12, filteredDrafts.length || 9))}
                  />
                ) : (
                filteredDrafts.map((col, idx) => {
                  const orig = col.originalName ? origMap.get(col.originalName) : undefined;
                  const modified = isColumnModified(col, orig);
                  const lockExistingSqliteProps = !readOnly && isSqlite && !col.isNew;

                  const parsedType = parseColumnDataType(col.dataType);
                  const supportsLen = typeSupportsLength(
                    connection.dialect,
                    parsedType.baseType
                  );
                  const baseOptions = BASE_TYPES_BY_DIALECT[connection.dialect];
                  const hasCustomBase =
                    parsedType.baseType &&
                    !baseOptions.some(
                      (opt) => opt.toLowerCase() === parsedType.baseType.toLowerCase()
                    );
                  const canToggleAutoInc =
                    !readOnly &&
                    !col.markedForDrop &&
                    (col.isNew || connection.dialect === 'mysql');

                  let rowBg: string | undefined;
                  if (col.markedForDrop) rowBg = 'rgba(248, 113, 113, 0.11)';
                  else if (col.isNew) rowBg = 'rgba(52, 211, 153, 0.08)';
                  else if (modified) rowBg = 'rgba(251, 191, 36, 0.08)';

                  return (
                    <tr
                      key={col.id}
                      className="border-b transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: rowBg,
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      {/* # / Status Badge */}
                      <td
                        className={`border-r text-center text-[11px] ${cellPad}`}
                        style={{
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {col.markedForDrop ? (
                          <span style={{ color: 'var(--status-err)' }} title={t.objDropBadge}>
                            −
                          </span>
                        ) : col.isNew ? (
                          <span style={{ color: '#34d399' }} title={t.objNewBadge}>
                            +
                          </span>
                        ) : modified ? (
                          <span style={{ color: 'var(--status-warn)' }} title={t.objModifiedBadge}>
                            •
                          </span>
                        ) : (
                          idx + 1
                        )}
                      </td>

                      {/* Left Actions: Insert Below | Duplicate | Drop/Restore */}
                      {!readOnly && (
                        <td
                          className={`border-r text-center ${cellPad}`}
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleInsertColumnBelow(col.id)}
                              title={t.objInsertColBelow}
                              className="rounded p-1 transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <ListPlus className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDuplicateColumn(col)}
                              title={t.objDuplicateCol}
                              className="rounded p-1 transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => removeOrToggleDrop(col)}
                              title={col.markedForDrop ? t.objRestoreColumn : t.objDropColumn}
                              className="rounded p-1 transition-colors hover:bg-[var(--bg-active)]"
                              style={{
                                color: col.markedForDrop
                                  ? 'var(--accent-text)'
                                  : 'var(--text-muted)',
                              }}
                            >
                              {col.markedForDrop ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5 hover:text-rose-400" />
                              )}
                            </button>
                          </div>
                        </td>
                      )}

                      {/* Column Name */}
                      <td
                        className={`border-r ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {readOnly || col.markedForDrop ? (
                          <span className={col.markedForDrop ? 'line-through opacity-55' : ''}>
                            {col.name}
                          </span>
                        ) : (
                          <input
                            type="text"
                            value={col.name}
                            onChange={(e) => updateDraft(col.id, { name: e.target.value })}
                            className="w-full rounded bg-transparent px-1 py-0.5 text-xs focus:bg-[var(--bg-control)] focus:outline-none"
                            style={{ color: 'var(--text-primary)' }}
                          />
                        )}
                      </td>

                      {/* Base Type Selector (Color-coded like DBX) */}
                      <td
                        className={`border-r ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {readOnly || col.markedForDrop || lockExistingSqliteProps ? (
                          <span
                            style={{ color: getBaseTypeColor(parsedType.baseType, isDark) }}
                          >
                            {parsedType.baseType}
                          </span>
                        ) : (
                          <select
                            value={parsedType.baseType}
                            onChange={(e) => handleBaseTypeChange(col, e.target.value)}
                            className="w-full cursor-pointer rounded bg-transparent px-1 py-0.5 text-xs focus:bg-[var(--bg-control)] focus:outline-none"
                            style={{
                              color: getBaseTypeColor(parsedType.baseType, isDark),
                            }}
                          >
                            {hasCustomBase && (
                              <option
                                value={parsedType.baseType}
                                style={{
                                  backgroundColor: 'var(--bg-popover)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {parsedType.baseType}
                              </option>
                            )}
                            {baseOptions.map((bt) => (
                              <option
                                key={bt}
                                value={bt}
                                style={{
                                  backgroundColor: 'var(--bg-popover)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {bt}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      {/* Separate Length / Precision Cell */}
                      <td
                        className={`border-r ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {readOnly ||
                        col.markedForDrop ||
                        lockExistingSqliteProps ||
                        !supportsLen ? (
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {supportsLen ? parsedType.length : ''}
                          </span>
                        ) : (
                          <input
                            type="text"
                            value={parsedType.length}
                            placeholder={defaultLengthForBaseType(
                              connection.dialect,
                              parsedType.baseType
                            )}
                            onChange={(e) => handleLengthChange(col, e.target.value)}
                            className="w-full rounded bg-transparent px-1 py-0.5 text-xs focus:bg-[var(--bg-control)] focus:outline-none"
                            style={{ color: 'var(--text-primary)' }}
                          />
                        )}
                      </td>

                      {/* Nullable */}
                      <td
                        className={`border-r text-center ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <input
                          type="checkbox"
                          disabled={
                            readOnly ||
                            Boolean(col.markedForDrop) ||
                            col.isPrimaryKey ||
                            Boolean(col.isAutoIncrement) ||
                            lockExistingSqliteProps
                          }
                          checked={col.nullable}
                          onChange={(e) => updateDraft(col.id, { nullable: e.target.checked })}
                        />
                      </td>

                      {/* Primary Key */}
                      <td
                        className={`border-r text-center ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <input
                          type="checkbox"
                          disabled={readOnly || !col.isNew || Boolean(col.markedForDrop)}
                          checked={col.isPrimaryKey}
                          onChange={(e) =>
                            updateDraft(col.id, {
                              isPrimaryKey: e.target.checked,
                              nullable: e.target.checked ? false : col.nullable,
                            })
                          }
                        />
                      </td>

                      {/* Default Value + Preset Dropdown */}
                      <td
                        className={`relative border-r ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {readOnly || col.markedForDrop || lockExistingSqliteProps ? (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {col.defaultValue || ''}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={col.defaultValue}
                              onChange={(e) =>
                                updateDraft(col.id, { defaultValue: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-xs focus:bg-[var(--bg-control)] focus:outline-none"
                              style={{ color: 'var(--text-primary)' }}
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setDefaultPresetMenuId((curr) =>
                                  curr === col.id ? null : col.id
                                );
                              }}
                              className="shrink-0 rounded p-0.5 hover:bg-[var(--bg-active)]"
                              style={{ color: 'var(--text-muted)' }}
                              aria-label="Default presets"
                            >
                              <ChevronDown className="h-3 w-3" />
                            </button>

                            {defaultPresetMenuId === col.id && (
                              <div
                                onMouseDown={(e) => e.stopPropagation()}
                                className="absolute right-1 top-full z-40 mt-1 min-w-44 rounded-xl p-1 shadow-2xl"
                                style={{
                                  backgroundColor: 'var(--bg-popover)',
                                  border: '1px solid var(--border-popover)',
                                }}
                              >
                                {defaultPresets.map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => {
                                      updateDraft(col.id, { defaultValue: preset.value });
                                      setDefaultPresetMenuId(null);
                                    }}
                                    className="block w-full rounded-lg px-2.5 py-1 text-left text-xs hover:bg-[var(--bg-hover)]"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Comment + Expand Button (⤢) */}
                      <td
                        className={`border-r ${cellPad}`}
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {readOnly || col.markedForDrop || isSqlite ? (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {col.comment || ''}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={col.comment ?? ''}
                              onChange={(e) =>
                                updateDraft(col.id, { comment: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 font-sans text-xs focus:bg-[var(--bg-control)] focus:outline-none"
                              style={{ color: 'var(--text-primary)' }}
                            />
                            <button
                              type="button"
                              onClick={() => setCommentModalDraftId(col.id)}
                              title={t.objEditCommentTitle}
                              className="shrink-0 rounded p-0.5 opacity-65 transition-opacity hover:bg-[var(--bg-active)] hover:opacity-100"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Maximize2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Advanced: Auto Increment Checkbox + FK Badge */}
                      <td className={cellPad}>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            className={`inline-flex items-center gap-1.5 font-sans text-xs ${
                              canToggleAutoInc ? 'cursor-pointer' : 'opacity-65'
                            }`}
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <input
                              type="checkbox"
                              disabled={!canToggleAutoInc}
                              checked={Boolean(col.isAutoIncrement)}
                              onChange={(e) =>
                                updateDraft(col.id, {
                                  isAutoIncrement: e.target.checked,
                                  nullable: e.target.checked ? false : col.nullable,
                                })
                              }
                            />
                            <span className="whitespace-nowrap">{t.objAutoIncrementLabel}</span>
                          </label>

                          {orig?.foreignKey && (
                            <span
                              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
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
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>

          {/* DBX-Style Docked Bottom Live SQL Preview Panel + Apply Changes Footer */}
          {!readOnly && (
            <div
              className="flex shrink-0 flex-col border-t"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {/* Preview Header Strip */}
              <div
                className="flex h-8 items-center justify-between px-3 select-none"
                style={{
                  borderBottom: previewExpanded
                    ? '1px solid var(--border-hairline)'
                    : undefined,
                }}
              >
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>{t.objSqlPreviewPanel}</span>
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPreviewExpanded((v) => !v)}
                    className="rounded p-0.5 transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label="Toggle SQL Preview"
                  >
                    {previewExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={compiledStatements.length === 0}
                    onClick={() => void handleCopyPreviewSql()}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {copiedPreview ? (
                      <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedPreview ? t.objCopiedSql : t.objCopySql}</span>
                  </button>

                  <span
                    className="min-w-5 rounded-full px-1.5 py-0.2 text-center font-mono-tabular text-[11px] font-semibold"
                    style={{
                      backgroundColor:
                        compiledStatements.length > 0
                          ? 'var(--accent-soft)'
                          : 'var(--bg-hover)',
                      color:
                        compiledStatements.length > 0
                          ? 'var(--accent-text)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {compiledStatements.length}
                  </span>
                </div>
              </div>

              {/* Live SQL Preview Body */}
              {previewExpanded && (
                <div
                  className="h-32 overflow-auto px-3.5 py-2.5"
                  style={{ backgroundColor: 'var(--bg-app)' }}
                >
                  {compiledStatements.length === 0 ? (
                    <div
                      className="flex h-full items-center justify-center text-xs select-none"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t.objNoChanges}
                    </div>
                  ) : (
                    <pre
                      className="text-xs leading-relaxed whitespace-pre-wrap select-text"
                      style={{
                        color: 'var(--accent-text)',
                        fontFamily:
                          '"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace',
                      }}
                    >
                      {compiledStatements.join('\n\n')}
                    </pre>
                  )}
                </div>
              )}

              {/* Bottom-Right Apply Changes Footer */}
              <div
                className="flex items-center justify-end gap-2 border-t px-3 py-2"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {isDirty && (
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className="flex h-7 items-center gap-1 rounded-md px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t.objDiscardChanges}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!isDirty || Boolean(compileError)}
                  onClick={() => setConfirmModalOpen(true)}
                  className="dbvolt-btn-primary flex h-7 items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{t.objApplyChangesBtn}</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Expanded Multi-line Column Comment Editor Modal */}
      {activeCommentDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setCommentModalDraftId(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl p-4 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-xs font-semibold">
                {t.objEditCommentTitle} ({activeCommentDraft.name})
              </h4>
              <button
                type="button"
                onClick={() => setCommentModalDraftId(null)}
                className="rounded p-1 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              rows={4}
              autoFocus
              value={activeCommentDraft.comment ?? ''}
              onChange={(e) =>
                updateDraft(activeCommentDraft.id, { comment: e.target.value })
              }
              className="w-full rounded-xl p-2.5 text-xs leading-relaxed focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setCommentModalDraftId(null)}
                className="dbvolt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {t.done}
              </button>
            </div>
          </div>
        </div>
      )}

      <SqlPreviewModal
        open={confirmModalOpen}
        statements={compiledStatements}
        language={language}
        nonTransactionalWarning={connection.dialect === 'mysql'}
        environment={connection.environment}
        connectionName={connection.name}
        onClose={() => setConfirmModalOpen(false)}
        onOpenInQueryTab={(sqlText) => {
          openNewTab({
            title: `alter_${target.name}.sql`,
            connectionId: connection.id,
            database: target.database,
            sql: sqlText,
          });
        }}
        onConfirmExecute={handleExecuteMutations}
      />
    </div>
  );
}
