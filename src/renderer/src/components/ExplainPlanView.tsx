import React, { useState } from 'react';
import { AlertTriangle, Code2, Cpu, GitBranch } from 'lucide-react';
import type { ExplainPlanNode, ExplainPlanResult } from '../../../shared/explain-plan';
import type { TranslationDictionary } from '../i18n/translations';

function PlanNodeRow({
  node,
  depth,
  t,
}: {
  node: ExplainPlanNode;
  depth: number;
  t: TranslationDictionary;
}): React.JSX.Element {
  return (
    <div className="space-y-1.5">
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2"
        style={{
          marginLeft: `${depth * 20}px`,
          backgroundColor: node.isScanWarning
            ? 'rgba(251, 191, 36, 0.08)'
            : 'var(--bg-panel)',
          border: `1px solid ${
            node.isScanWarning ? 'rgba(251, 191, 36, 0.45)' : 'var(--border-hairline)'
          }`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {node.isScanWarning ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          ) : (
            <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              <span style={{ color: 'var(--text-primary)' }}>{node.operator}</span>
              {node.relation && (
                <span
                  className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    color: '#38bdf8',
                  }}
                >
                  {node.relation}
                </span>
              )}
              {node.isScanWarning && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: 'rgba(251, 191, 36, 0.16)',
                    color: '#fbbf24',
                  }}
                >
                  {t.explainScanWarning}
                </span>
              )}
            </div>
            {node.detail && (
              <div
                className="mt-0.5 truncate font-mono text-[10.5px]"
                style={{ color: 'var(--text-muted)' }}
                title={node.detail}
              >
                {node.detail}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono-tabular text-[11px]">
          {node.estimatedRows !== undefined && (
            <span
              className="rounded px-1.5 py-0.5"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--text-secondary)',
              }}
            >
              rows: {node.estimatedRows}
            </span>
          )}
          {node.estimatedCost !== undefined && (
            <span
              className="rounded px-1.5 py-0.5"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--accent-text)',
              }}
            >
              cost: {node.estimatedCost.toFixed(2)}
            </span>
          )}
        </div>
      </div>

      {node.children.map((child) => (
        <PlanNodeRow key={child.id} node={child} depth={depth + 1} t={t} />
      ))}
    </div>
  );
}

export function ExplainPlanView({
  plan,
  t,
}: {
  plan: ExplainPlanResult;
  t: TranslationDictionary;
}): React.JSX.Element {
  const [showRaw, setShowRaw] = useState(false);

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-text)',
            }}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>
              {plan.dialect.toUpperCase()} · {plan.elapsedMs} ms
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowRaw((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: showRaw ? 'var(--accent-soft)' : 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: showRaw ? 'var(--accent-text)' : 'var(--text-secondary)',
          }}
        >
          <Code2 className="h-3.5 w-3.5" />
          <span>{t.explainRawToggle}</span>
        </button>
      </div>

      {showRaw ? (
        <pre
          className="overflow-x-auto rounded-xl p-3 font-mono text-[11.5px] leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          {plan.rawText}
        </pre>
      ) : plan.nodes.length === 0 ? (
        <div className="p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
          {t.explainNoPlan}
        </div>
      ) : (
        <div className="space-y-1.5">
          {plan.nodes.map((node) => (
            <PlanNodeRow key={node.id} node={node} depth={0} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
