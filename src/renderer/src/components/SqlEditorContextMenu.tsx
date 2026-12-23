import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkPlus,
  CaseUpper,
  ChevronRight,
  ClipboardPaste,
  Code2,
  Copy,
  FilePlus2,
  GitBranch,
  GitCompareArrows,
  Hash,
  MessageSquareCode,
  Play,
  PlusSquare,
  Scissors,
  Sparkles,
  TableProperties,
  Workflow,
} from 'lucide-react';
import { convertSqlToCode, type SqlCodeTarget } from '../../../shared/sql-to-code';
import type { TranslationDictionary } from '../i18n/translations';

export interface SqlEditorContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  hasSelection: boolean;
  canRun: boolean;
  targetSql: string;
  t: TranslationDictionary;
  onClose: () => void;
  onRunSmart: () => void;
  onRunInNewResultTab: () => void;
  onRunMultiDb: () => void;
  onRunRowCount: () => void;
  onShowDiagram: () => void;
  canOpenInBuilder: boolean;
  onOpenInBuilder: () => void;
  onExplainPlan: () => void;
  onAskAi: () => void;
  onCut: () => void;
  onCopyRaw: () => void;
  onCopyAsCode: (target: SqlCodeTarget, generated: string) => void;
  onPaste: () => void;
  onFormat: () => void;
  onToggleComment: () => void;
  onUppercaseKeywords: () => void;
  onOpenInNewTab: () => void;
  onSaveToVault: () => void;
}

export function SqlEditorContextMenu({
  open,
  x,
  y,
  hasSelection,
  canRun,
  targetSql,
  t,
  onClose,
  onRunSmart,
  onRunInNewResultTab,
  onRunMultiDb,
  onRunRowCount,
  onShowDiagram,
  canOpenInBuilder,
  onOpenInBuilder,
  onExplainPlan,
  onAskAi,
  onCut,
  onCopyRaw,
  onCopyAsCode,
  onPaste,
  onFormat,
  onToggleComment,
  onUppercaseKeywords,
  onOpenInNewTab,
  onSaveToVault,
}: SqlEditorContextMenuProps): React.JSX.Element | null {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const subTriggerRef = useRef<HTMLDivElement | null>(null);
  const subMenuRef = useRef<HTMLDivElement | null>(null);
  const [codeSubOpen, setCodeSubOpen] = useState(false);
  const [hoveredTarget, setHoveredTarget] = useState<SqlCodeTarget>('laravel');
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [subPos, setSubPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useEffect(() => {
    if (!open) {
      setCodeSubOpen(false);
      return;
    }
    setHoveredTarget('laravel');
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      const inMain = Boolean(menuRef.current?.contains(target));
      const inSub = Boolean(subMenuRef.current?.contains(target));
      if (!inMain && !inSub) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [open, onClose]);

  const menuWidth = 264;
  const subWidth = 278;

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setMenuPos({
      left: Math.max(8, Math.min(x, maxLeft)),
      top: Math.max(8, Math.min(y, maxTop)),
    });
  }, [open, x, y]);

  useLayoutEffect(() => {
    if (!open || !codeSubOpen || !subTriggerRef.current || !subMenuRef.current) return;
    const triggerRect = subTriggerRef.current.getBoundingClientRect();
    const subRect = subMenuRef.current.getBoundingClientRect();
    const opensLeft = triggerRect.right + 4 + subRect.width > window.innerWidth - 8;
    const rawLeft = opensLeft ? triggerRect.left - subRect.width - 4 : triggerRect.right + 4;
    const maxLeft = Math.max(8, window.innerWidth - subRect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - subRect.height - 8);
    setSubPos({
      left: Math.max(8, Math.min(rawLeft, maxLeft)),
      top: Math.max(8, Math.min(triggerRect.top, maxTop)),
    });
  }, [open, codeSubOpen, menuPos, hoveredTarget]);

  const hasTargetSql = targetSql.trim().length > 0;
  const canCountRows = useMemo(
    () => /^\s*(?:--[^\r\n]*\r?\n|\s|\/\*[\s\S]*?\*\/)*(?:SELECT|WITH)\b/i.test(targetSql),
    [targetSql]
  );

  const previewSnippet = useMemo(() => {
    if (!open || !codeSubOpen || !hasTargetSql) return '';
    return convertSqlToCode(targetSql, hoveredTarget);
  }, [codeSubOpen, hasTargetSql, hoveredTarget, open, targetSql]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const codeOptions: Array<{ id: SqlCodeTarget; label: string; badge: string }> = [
    { id: 'laravel', label: t.editorCtxCodeLaravel, badge: 'PHP' },
    { id: 'ci3', label: t.editorCtxCodeCi3, badge: 'CI3' },
    { id: 'ci4', label: t.editorCtxCodeCi4, badge: 'CI4' },
    { id: 'knex', label: t.editorCtxCodeKnex, badge: 'TS/JS' },
    { id: 'pdo', label: t.editorCtxCodePdo, badge: 'PDO' },
    { id: 'prisma', label: t.editorCtxCodePrisma, badge: 'TS' },
    { id: 'oneline', label: t.editorCtxCodeOneLine, badge: 'SQL' },
  ];

  const runAndClose = (fn: () => void): void => {
    onClose();
    fn();
  };

  const itemClass =
    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40';

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="SQL Editor Context Menu"
      onContextMenu={(e) => e.preventDefault()}
      className="dbvolt-pane-enter fixed z-[110] max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl p-1.5 shadow-2xl select-none"
      style={{
        left: `${menuPos.left}px`,
        top: `${menuPos.top}px`,
        width: `${menuWidth}px`,
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
        color: 'var(--text-primary)',
      }}
    >
      {/* 1. Execution Group */}
      <button
        type="button"
        role="menuitem"
        disabled={!canRun || !hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onRunSmart)}
        className={itemClass}
      >
        <span className="flex items-center gap-2 font-medium">
          <Play className="h-3.5 w-3.5 fill-current" style={{ color: 'var(--btn-run-fg)' }} />
          <span>{hasSelection ? t.runSelection : t.runCurrentQuery}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          F5
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!canRun || !hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onRunInNewResultTab)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <PlusSquare className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span>{t.runInNewResultTab}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+\
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onRunMultiDb)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <GitCompareArrows className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate">{t.multiDbRunBtn}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!canRun || !canCountRows}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onRunRowCount)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Hash className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
          <span className="truncate">{t.editorCtxCountRows}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onShowDiagram)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Workflow className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />
          <span className="truncate">{t.showDiagramMenu}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!canOpenInBuilder}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onOpenInBuilder)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <TableProperties className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate">{t.editorCtxOpenInBuilder}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!canRun || !hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onExplainPlan)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <GitBranch className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate">{t.explainTab}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onAskAi)}
        className={itemClass}
      >
        <span className="flex items-center justify-between gap-2 w-full">
          <span className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
            <span className="truncate">{t.aiAskBtn}</span>
          </span>
          <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            Ctrl+K
          </kbd>
        </span>
      </button>

      <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* 2. Clipboard & Framework Query Builder Group */}
      <button
        type="button"
        role="menuitem"
        disabled={!hasSelection}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onCut)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Scissors className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.editorCtxCut}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+X
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onCopyRaw)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Copy className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.editorCtxCopy}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+C
        </kbd>
      </button>

      {/* Copy as Query Builder / Code Submenu Trigger */}
      <div
        ref={subTriggerRef}
        className="relative"
        onMouseEnter={() => {
          if (hasTargetSql) setCodeSubOpen(true);
        }}
      >
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={codeSubOpen}
          disabled={!hasTargetSql}
          onClick={() => {
            if (hasTargetSql) setCodeSubOpen((v) => !v);
          }}
          className={itemClass}
          style={{
            backgroundColor: codeSubOpen ? 'var(--accent-soft)' : undefined,
          }}
        >
          <span className="flex items-center gap-2 font-medium">
            <Code2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            <span className="truncate">{t.editorCtxCopyAsCodeMenu}</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
        </button>

        {codeSubOpen && hasTargetSql && (
          <div
            ref={subMenuRef}
            role="menu"
            className="dbvolt-pane-enter fixed z-[115] max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl p-1.5 shadow-2xl"
            style={{
              width: `${subWidth}px`,
              left: `${subPos.left}px`,
              top: `${subPos.top}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            {codeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="menuitem"
                onMouseEnter={() => setHoveredTarget(opt.id)}
                onFocus={() => setHoveredTarget(opt.id)}
                onClick={() => {
                  const code = convertSqlToCode(targetSql, opt.id);
                  onClose();
                  onCopyAsCode(opt.id, code);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="truncate">{opt.label}</span>
                <span
                  className="shrink-0 rounded px-1.5 py-0.2 font-mono-tabular text-[9.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--accent-text)',
                  }}
                >
                  {opt.badge}
                </span>
              </button>
            ))}

            {previewSnippet && (
              <div
                className="mt-1.5 overflow-hidden rounded-lg p-2 font-mono-tabular text-[10.5px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <pre className="max-h-28 overflow-hidden whitespace-pre-wrap break-all">
                  {previewSnippet.slice(0, 320)}
                  {previewSnippet.length > 320 ? '…' : ''}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onPaste)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <ClipboardPaste className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.editorCtxPaste}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+V
        </kbd>
      </button>

      <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* 3. Format & Transform Group */}
      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onFormat)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span>{hasSelection ? t.editorCtxFormatSelection : t.formatSqlBtn}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+Shift+F
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onToggleComment)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <MessageSquareCode className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.editorCtxToggleComment}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+/
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onUppercaseKeywords)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <CaseUpper className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.editorCtxUppercaseKeywords}</span>
        </span>
      </button>

      <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* 4. Extract & Save to Vault Group */}
      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onOpenInNewTab)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
          <span className="truncate">{t.editorCtxOpenSelectionInTab}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!hasTargetSql}
        onMouseEnter={() => setCodeSubOpen(false)}
        onClick={() => runAndClose(onSaveToVault)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <BookmarkPlus className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate">{t.editorCtxSaveSelectionToVault}</span>
        </span>
      </button>
    </div>,
    document.body
  );
}
