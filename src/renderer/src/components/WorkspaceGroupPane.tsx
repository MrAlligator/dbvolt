import React, { Suspense, lazy, useState } from 'react';
import { useWorkspaceStore, type EditorGroupId } from '../store/workspace-store';
import { QueryTabs } from './QueryTabs';
import { FullGridSkeleton } from './TableSkeleton';

const SqlEditor = lazy(() =>
  import('./SqlEditor').then((m) => ({ default: m.SqlEditor }))
);
const StackedResultsPane = lazy(() =>
  import('./StackedResultsPane').then((m) => ({ default: m.StackedResultsPane }))
);
const ObjectDetailPane = lazy(() =>
  import('./ObjectDetailPane').then((m) => ({ default: m.ObjectDetailPane }))
);
const SystemDiagnosticPane = lazy(() =>
  import('./SystemDiagnosticPane').then((m) => ({ default: m.SystemDiagnosticPane }))
);
const DiagramPane = lazy(() =>
  import('./DiagramPane').then((m) => ({ default: m.DiagramPane }))
);

export function WorkspaceGroupPane({
  groupId,
}: {
  groupId: EditorGroupId;
}): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabByGroup = useWorkspaceStore((s) => s.activeTabByGroup);
  const splitGroupOpen = useWorkspaceStore((s) => s.splitGroupOpen);
  const activeGroupId = useWorkspaceStore((s) => s.activeGroupId);
  const resultsMaximizedByGroup = useWorkspaceStore((s) => s.resultsMaximizedByGroup);
  const setActiveGroup = useWorkspaceStore((s) => s.setActiveGroup);

  // null = Auto-Fit Results Mode (<= 10 visible data rows, giving editor maximum breathing room)
  // number = User explicitly dragged the horizontal splitter (double-click resets to auto-fit)
  const [manualEditorRatio, setManualEditorRatio] = useState<number | null>(null);

  const activeTabId = activeTabByGroup[groupId] ?? null;
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const resultsMaximized = resultsMaximizedByGroup[groupId] ?? false;
  const isFocused = !splitGroupOpen || activeGroupId === groupId;

  const startVerticalResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent): void => {
      const rel = (ev.clientY - rect.top) / rect.height;
      setManualEditorRatio(Math.max(0.2, Math.min(0.8, rel)));
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const showResultsPane = Boolean(
    activeTab &&
      (!activeTab.tabType || activeTab.tabType === 'query') &&
      (activeTab.isRunning ||
        activeTab.result ||
        (activeTab.resultTabs && activeTab.resultTabs.length > 0)) &&
      !activeTab.resultsHidden
  );
  const isMaxResults = showResultsPane && resultsMaximized;
  const isUserResized = manualEditorRatio !== null;

  return (
    <div
      onMouseDownCapture={() => {
        if (splitGroupOpen && !isFocused) {
          setActiveGroup(groupId);
        }
      }}
      className="flex min-w-0 flex-1 flex-col overflow-hidden"
    >
      <QueryTabs groupId={groupId} />

      {activeTab ? (
        <Suspense fallback={<FullGridSkeleton />}>
          {activeTab.tabType === 'object' ? (
            <div
              key={activeTab.id}
              className="dbvolt-pane-enter flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <ObjectDetailPane tab={activeTab} />
            </div>
          ) : activeTab.tabType === 'diagnostic' ? (
            <div
              key={activeTab.id}
              className="dbvolt-pane-enter flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <SystemDiagnosticPane tab={activeTab} />
            </div>
          ) : activeTab.tabType === 'diagram' ? (
            <div
              key={activeTab.id}
              className="dbvolt-pane-enter flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <DiagramPane tab={activeTab} />
            </div>
          ) : (
            <div
              key={activeTab.id}
              className="dbvolt-pane-enter flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div
                style={
                  isMaxResults
                    ? { display: 'none' }
                    : showResultsPane && manualEditorRatio !== null
                      ? { height: `${Math.round(manualEditorRatio * 100)}%` }
                      : undefined
                }
                className={
                  showResultsPane && manualEditorRatio !== null
                    ? 'min-h-0 shrink-0'
                    : 'min-h-[140px] flex-1'
                }
              >
                <SqlEditor groupId={groupId} />
              </div>

              {showResultsPane && (
                <>
                  {!isMaxResults && (
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="Resize Editor and Results Split"
                      onMouseDown={startVerticalResize}
                      onDoubleClick={() => setManualEditorRatio(null)}
                      className="h-px shrink-0 cursor-row-resize py-[2px] transition-colors hover:bg-[var(--accent)]"
                      style={{ backgroundColor: 'var(--border-hairline)' }}
                    />
                  )}

                  <div
                    className={
                      isMaxResults || isUserResized
                        ? 'min-h-0 flex-1 overflow-hidden'
                        : 'flex min-h-0 shrink flex-col overflow-hidden'
                    }
                    style={
                      !isMaxResults && !isUserResized
                        ? { maxHeight: '62%' }
                        : undefined
                    }
                  >
                    <Suspense fallback={<FullGridSkeleton rowCount={5} />}>
                      <StackedResultsPane groupId={groupId} isUserResized={isUserResized} />
                    </Suspense>
                  </div>
                </>
              )}
            </div>
          )}
        </Suspense>
      ) : (
        <div className="flex-1" />
      )}
    </div>
  );
}
