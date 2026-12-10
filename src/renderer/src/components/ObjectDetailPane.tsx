import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Braces,
  ChevronRight,
  Columns3,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import { qualifyObject } from '../../../shared/sql-mutations';
import type { ColumnMeta, SchemaObjectSummary } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  getWorkspaceStore,
  useWorkspaceStore,
  type ObjectDetailSection,
  type WorkspaceTab,
} from '../store/workspace-store';
import {
  buildObjectCacheKey,
  getCachedObjectData,
  getCachedObjectStructure,
  resolveSeedColumnsFromCatalog,
} from '../utils/object-view-cache';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { dialectUsesSchemas } from './explorer-tree';
import { ObjectDataGrid } from './ObjectDataGrid';
import { ObjectDefinitionEditor } from './ObjectDefinitionEditor';
import { TableStructureDesigner } from './TableStructureDesigner';

function renderKindIcon(kind: SchemaObjectSummary['kind']): React.JSX.Element {
  switch (kind) {
    case 'table':
      return <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />;
    case 'view':
      return <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: '#c084fc' }} />;
    case 'procedure':
      return <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />;
    case 'function':
      return <Braces className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />;
  }
}

export function ObjectDetailPane({ tab }: { tab: WorkspaceTab }): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const theme = useWorkspaceStore((s) => s.theme);
  const setObjectTabSection = useWorkspaceStore((s) => s.setObjectTabSection);
  const setObjectTabDirty = useWorkspaceStore((s) => s.setObjectTabDirty);
  const runExplorerObjectScript = useWorkspaceStore((s) => s.runExplorerObjectScript);

  const t = getTranslations(language);
  const target = tab.objectTarget;
  const conn = connections.find((c) => c.id === target?.connectionId) ?? null;
  const objectIdentityKey = target
    ? buildObjectCacheKey(target.connectionId, target.database, target.schema, target.name)
    : tab.id;

  const [columns, setColumns] = useState<ColumnMeta[]>(() => {
    if (!target) return [];
    const fromData = getCachedObjectData(objectIdentityKey)?.columns;
    if (fromData && fromData.length > 0) return fromData;
    const fromStruct = getCachedObjectStructure(objectIdentityKey)?.originalCols;
    if (fromStruct && fromStruct.length > 0) return fromStruct;
    const s = getWorkspaceStore().getState();
    return resolveSeedColumnsFromCatalog({
      connectionId: target.connectionId,
      database: target.database,
      schema: target.schema,
      name: target.name,
      columnsByTable: s.columnsByTable,
      schemaBundles: s.schemaBundles,
    });
  });
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [colPickerOpen, setColPickerOpen] = useState(false);
  const [colSearch, setColSearch] = useState('');
  const [pendingSection, setPendingSection] = useState<ObjectDetailSection | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const colPickerRef = useRef<HTMLDivElement | null>(null);
  const headerWidth = useElementWidth(headerRef, 960);
  const headerDensity = classifyToolbarDensity(headerWidth, {
    mediumBelow: 780,
    compactBelow: 560,
  });

  const handleDirtyChange = useCallback(
    (dirty: boolean) => {
      setObjectTabDirty(tab.id, dirty);
    },
    [setObjectTabDirty, tab.id]
  );

  const noopDirtyChange = useCallback(() => undefined, []);

  useEffect(() => {
    setHiddenColumns(new Set());
    setColPickerOpen(false);
    setColSearch('');
  }, [target?.connectionId, target?.database, target?.schema, target?.name]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent): void => {
      if (colPickerRef.current && !colPickerRef.current.contains(e.target as Node)) {
        setColPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!target || !conn) {
    return <div className="flex-1" />;
  }

  const usesSchemas = dialectUsesSchemas(conn.dialect);
  const schemaDbLabel = usesSchemas
    ? `${target.schema}@${target.database}`
    : target.database;
  const activeSection = target.activeSection;
  const isTable = target.objectKind === 'table';
  const isView = target.objectKind === 'view';
  const isRoutine =
    target.objectKind === 'procedure' || target.objectKind === 'function';

  const switchSection = (sec: ObjectDetailSection): void => {
    if (sec === activeSection) return;
    if (tab.isDirty) {
      setPendingSection(sec);
      return;
    }
    setObjectTabSection(tab.id, sec);
  };

  const toggleColumnVisible = (colName: string): void => {
    setHiddenColumns((prev) => {
      const next = new Set(prev);
      if (next.has(colName)) {
        if (next.size > 0) next.delete(colName);
      } else if (columns.length - next.size > 1) {
        // Always keep at least 1 column visible
        next.add(colName);
      }
      return next;
    });
  };

  const filteredPickerCols = columns.filter(
    (c) => !colSearch.trim() || c.name.toLowerCase().includes(colSearch.trim().toLowerCase())
  );

  const navBtnClass = (active: boolean): string =>
    `flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
      active ? '' : 'hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      aria-label="Object Detail Workspace"
    >
      {/* Row 1 DBX-Style Object Breadcrumb & Action Bar */}
      <div
        ref={headerRef}
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 select-none"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Breadcrumb: Connection / schema@database > objectName + N Columns */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
          {headerDensity === 'wide' && (
            <>
              <span className="max-w-36 truncate" style={{ color: 'var(--text-muted)' }}>
                {conn.name}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>/</span>
            </>
          )}
          {headerDensity !== 'compact' && (
            <>
              <span
                className="max-w-36 truncate font-mono-tabular"
                style={{ color: 'var(--text-secondary)' }}
              >
                {schemaDbLabel}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </>
          )}
          {renderKindIcon(target.objectKind)}
          <span
            className="truncate font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {target.name}
          </span>
          {(isTable || isView) && columns.length > 0 && headerDensity !== 'compact' && (
            <span
              className="ml-1 shrink-0 font-mono-tabular text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {columns.length} {t.objColumnsCountUnit}
            </span>
          )}
          {tab.isDirty && (
            <span
              className="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.16)',
                border: '1px solid rgba(251, 191, 36, 0.35)',
                color: 'var(--status-warn)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              <span>{t.unsavedBadge}</span>
            </span>
          )}
        </div>

        {/* Right Action Buttons: Data, Edit Structure, Columns Picker, Table Info / Definition, Open Query */}
        <div className="flex shrink-0 items-center gap-1">
          {(isTable || isView) && (
            <button
              type="button"
              title={t.objSectionData}
              aria-label={t.objSectionData}
              onClick={() => switchSection('data')}
              className={navBtnClass(activeSection === 'data')}
              style={{
                backgroundColor: activeSection === 'data' ? 'var(--accent-soft)' : undefined,
                color:
                  activeSection === 'data' ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              <Table2 className="h-3.5 w-3.5 shrink-0" />
              {headerDensity !== 'compact' && <span>{t.objSectionData}</span>}
            </button>
          )}

          {isTable && (
            <button
              type="button"
              title={t.objEditStructure}
              aria-label={t.objEditStructure}
              onClick={() =>
                switchSection(activeSection === 'structure' ? 'data' : 'structure')
              }
              className={navBtnClass(activeSection === 'structure')}
              style={{
                backgroundColor:
                  activeSection === 'structure' ? 'var(--accent-soft)' : undefined,
                color:
                  activeSection === 'structure'
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)',
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              {headerDensity !== 'compact' && <span>{t.objEditStructure}</span>}
            </button>
          )}

          {(isTable || isView) && activeSection === 'data' && (
            <div ref={colPickerRef} className="relative">
              <button
                type="button"
                title={t.objColumnsPicker}
                aria-label={t.objColumnsPicker}
                onClick={() => setColPickerOpen((v) => !v)}
                className={navBtnClass(colPickerOpen || hiddenColumns.size > 0)}
                style={{
                  backgroundColor:
                    colPickerOpen || hiddenColumns.size > 0
                      ? 'var(--accent-soft)'
                      : undefined,
                  color:
                    colPickerOpen || hiddenColumns.size > 0
                      ? 'var(--accent-text)'
                      : 'var(--text-secondary)',
                }}
              >
                <Columns3 className="h-3.5 w-3.5 shrink-0" />
                {headerDensity === 'wide' ? (
                  <span>
                    {t.objColumnsPicker}
                    {hiddenColumns.size > 0
                      ? ` (${columns.length - hiddenColumns.size}/${columns.length})`
                      : ''}
                  </span>
                ) : hiddenColumns.size > 0 ? (
                  <span className="font-mono-tabular text-[11px]">
                    ({columns.length - hiddenColumns.size}/{columns.length})
                  </span>
                ) : null}
              </button>

              {colPickerOpen && (
                <div
                  className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl p-2 shadow-2xl"
                  style={{
                    backgroundColor: 'var(--bg-popover)',
                    border: '1px solid var(--border-popover)',
                  }}
                >
                  <input
                    type="search"
                    value={colSearch}
                    onChange={(e) => setColSearch(e.target.value)}
                    placeholder={t.objSearchColumns}
                    className="mb-1.5 w-full rounded-lg px-2.5 py-1 text-xs focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />

                  <div
                    className="mb-1 flex items-center justify-between px-1 text-[11px]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setHiddenColumns(new Set())}
                      className="hover:underline"
                    >
                      {t.objSelectAllCols}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHiddenColumns(new Set());
                        setColSearch('');
                      }}
                      className="hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t.objResetCols}
                    </button>
                  </div>

                  <div className="max-h-60 space-y-0.5 overflow-y-auto">
                    {filteredPickerCols.map((col) => {
                      const visible = !hiddenColumns.has(col.name);
                      return (
                        <label
                          key={col.name}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={visible}
                              onChange={() => toggleColumnVisible(col.name)}
                            />
                            <span className="truncate font-mono-tabular">{col.name}</span>
                          </span>
                          <span
                            className="shrink-0 font-mono-tabular text-[10px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {col.dataType}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {isView && (
            <button
              type="button"
              title={t.objColumnsCountUnit}
              aria-label={t.objColumnsCountUnit}
              onClick={() => switchSection('columns')}
              className={navBtnClass(activeSection === 'columns')}
              style={{
                backgroundColor:
                  activeSection === 'columns' ? 'var(--accent-soft)' : undefined,
                color:
                  activeSection === 'columns'
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)',
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              {headerDensity !== 'compact' && <span>{t.objColumnsCountUnit}</span>}
            </button>
          )}

          {isTable ? (
            <button
              type="button"
              title={t.objTableInfoDdl}
              aria-label={t.objTableInfoDdl}
              onClick={() => switchSection(activeSection === 'ddl' ? 'data' : 'ddl')}
              className={navBtnClass(activeSection === 'ddl')}
              style={{
                backgroundColor: activeSection === 'ddl' ? 'var(--accent-soft)' : undefined,
                color:
                  activeSection === 'ddl' ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" />
              {headerDensity !== 'compact' && <span>{t.objTableInfoDdl}</span>}
            </button>
          ) : (
            <button
              type="button"
              title={t.objDefinition}
              aria-label={t.objDefinition}
              onClick={() => switchSection('definition')}
              className={navBtnClass(activeSection === 'definition')}
              style={{
                backgroundColor:
                  activeSection === 'definition' ? 'var(--accent-soft)' : undefined,
                color:
                  activeSection === 'definition'
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)',
              }}
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" />
              {headerDensity !== 'compact' && <span>{t.objDefinition}</span>}
            </button>
          )}

          <button
            type="button"
            title={`${t.objOpenInSqlTab} (${qualifyObject(conn.dialect, target.schema, target.name)})`}
            onClick={() =>
              void runExplorerObjectScript({
                connectionId: conn.id,
                database: target.database,
                schema: target.schema,
                name: target.name,
                kind: target.objectKind,
                scriptKind: isRoutine ? 'CREATE' : 'SELECT_TOP_1000',
                autoExecute: !isRoutine,
              })
            }
            className="flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Section Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {(isTable || isView) && activeSection === 'data' && (
          <ObjectDataGrid
            key={`data:${objectIdentityKey}`}
            connection={conn}
            target={target}
            language={language}
            theme={theme}
            hiddenColumns={hiddenColumns}
            onColumnsLoaded={setColumns}
            onDirtyChange={handleDirtyChange}
          />
        )}

        {isTable && activeSection === 'structure' && (
          <TableStructureDesigner
            key={`struct:${objectIdentityKey}`}
            connection={conn}
            target={target}
            language={language}
            theme={theme}
            readOnly={false}
            onColumnsUpdated={setColumns}
            onDirtyChange={handleDirtyChange}
          />
        )}

        {isView && activeSection === 'columns' && (
          <TableStructureDesigner
            key={`cols:${objectIdentityKey}`}
            connection={conn}
            target={target}
            language={language}
            theme={theme}
            readOnly
            onColumnsUpdated={setColumns}
            onDirtyChange={noopDirtyChange}
          />
        )}

        {isTable && activeSection === 'ddl' && (
          <ObjectDefinitionEditor
            key={`ddl:${objectIdentityKey}`}
            connection={conn}
            target={target}
            language={language}
            theme={theme}
            readOnly
            onDirtyChange={noopDirtyChange}
          />
        )}

        {(isView || isRoutine) && activeSection === 'definition' && (
          <ObjectDefinitionEditor
            key={`def:${objectIdentityKey}`}
            connection={conn}
            target={target}
            language={language}
            theme={theme}
            readOnly={false}
            onDirtyChange={handleDirtyChange}
          />
        )}
      </div>

      {pendingSection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-sec-title"
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'rgba(251, 191, 36, 0.14)' }}
              >
                <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
              </div>
              <div>
                <h3 id="unsaved-sec-title" className="text-sm font-semibold">
                  {t.unsavedSectionSwitchTitle} ({target.name})
                </h3>
                <p
                  className="mt-1 text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t.unsavedSectionSwitchBody}
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSection(null)}
                className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.reviewChangesBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  const dest = pendingSection;
                  setPendingSection(null);
                  setObjectTabDirty(tab.id, false);
                  setObjectTabSection(tab.id, dest);
                }}
                className="dbvolt-btn-danger rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {t.discardAndSwitchBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
