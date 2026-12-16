import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Maximize2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Workflow,
  X,
} from 'lucide-react';
import {
  buildQueryDiagramGraph,
  buildSchemaDiagramGraph,
  computeDiagramLayout,
  estimateDiagramNodeHeight,
  exportDiagramMermaid,
  getVisibleDiagramColumns,
  type DiagramGraph,
  type DiagramNode,
} from '../../../shared/diagram-builder';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore, type WorkspaceTab } from '../store/workspace-store';

const NODE_WIDTH = 248;

export function DiagramPane({ tab }: { tab: WorkspaceTab }): React.JSX.Element {
  const language = useWorkspaceStore((s) => s.language);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openObjectTab = useWorkspaceStore((s) => s.openObjectTab);
  const t = getTranslations(language);

  const target = tab.diagramTarget;
  const connId = target?.connectionId ?? tab.connectionId;
  const dbName = target?.database ?? tab.database;
  const bundleKey = connId && dbName ? `${connId}::${dbName}` : '';
  const bundle = bundleKey ? schemaBundles[bundleKey] ?? null : null;

  const [connectedOnly, setConnectedOnly] = useState(true);
  const [selectedColsOnly, setSelectedColsOnly] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const fontScale = useWorkspaceStore((s) => s.fontScale);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [colCenterOffsets, setColCenterOffsets] = useState<
    Record<string, Record<string, number>>
  >({});
  const dragStateRef = useRef<
    | { kind: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | null
  >(null);

  useEffect(() => {
    if (!connId || !dbName || bundle) return;
    let cancelled = false;
    setLoadingSchema(true);
    void loadSchemaBundle(connId, dbName).finally(() => {
      if (!cancelled) setLoadingSchema(false);
    });
    return () => {
      cancelled = true;
    };
  }, [connId, dbName, bundle, loadSchemaBundle]);

  const baseGraph: DiagramGraph = useMemo(() => {
    if (!target) {
      return { mode: 'schema', nodes: [], edges: [] };
    }
    if (target.mode === 'query') {
      return buildQueryDiagramGraph(target.sql ?? tab.sql ?? '', bundle, {
        selectedOnly: selectedColsOnly,
      });
    }
    if (target.mode === 'table' && target.table) {
      return buildSchemaDiagramGraph(bundle, {
        focusTable: {
          schema: target.schema || bundle?.defaultSchema || 'dbo',
          table: target.table,
        },
        connectedOnly,
      });
    }
    return buildSchemaDiagramGraph(bundle, {
      schemaFilter: target.schema ?? null,
      connectedOnly: false,
    });
  }, [target, tab.sql, bundle, connectedOnly, selectedColsOnly]);

  const filteredGraph: DiagramGraph = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return baseGraph;
    const kept = baseGraph.nodes.filter(
      (n) =>
        n.table.toLowerCase().includes(q) ||
        n.schema.toLowerCase().includes(q) ||
        (n.alias ?? '').toLowerCase().includes(q)
    );
    const keptIds = new Set(kept.map((n) => n.id));
    const keptEdges = baseGraph.edges.filter(
      (e) => keptIds.has(e.sourceNodeId) && keptIds.has(e.targetNodeId)
    );
    return {
      mode: baseGraph.mode,
      nodes: computeDiagramLayout(kept, keptEdges),
      edges: keptEdges,
    };
  }, [baseGraph, searchText]);

  // Reset node positions whenever the underlying diagram structure changes
  useEffect(() => {
    const nextPos: Record<string, { x: number; y: number }> = {};
    for (const n of filteredGraph.nodes) {
      nextPos[n.id] = { x: n.x, y: n.y };
    }
    setPositions(nextPos);
  }, [filteredGraph]);

  const nodesWithPos: DiagramNode[] = useMemo(() => {
    return filteredGraph.nodes.map((n) => ({
      ...n,
      x: positions[n.id]?.x ?? n.x,
      y: positions[n.id]?.y ?? n.y,
    }));
  }, [filteredGraph.nodes, positions]);

  const nodeById = useMemo(() => {
    const map = new Map<string, DiagramNode>();
    for (const n of nodesWithPos) map.set(n.id, n);
    return map;
  }, [nodesWithPos]);

  useLayoutEffect(() => {
    const nextOffsets: Record<string, Record<string, number>> = {};
    for (const node of filteredGraph.nodes) {
      const cardEl = nodeCardRefs.current[node.id];
      if (!cardEl) continue;
      const cardRect = cardEl.getBoundingClientRect();
      if (cardRect.height <= 0) continue;
      const scale = zoom > 0 ? zoom : 1;
      const colMap: Record<string, number> = {};
      const rowEls = cardEl.querySelectorAll<HTMLElement>('[data-col-name]');
      rowEls.forEach((rowEl) => {
        const colName = rowEl.dataset.colName;
        if (!colName) return;
        const rowRect = rowEl.getBoundingClientRect();
        colMap[colName.toLowerCase()] =
          (rowRect.top - cardRect.top + rowRect.height / 2) / scale;
      });
      nextOffsets[node.id] = colMap;
    }
    setColCenterOffsets(nextOffsets);
  }, [filteredGraph, fontScale, zoom]);

  const getColumnAnchorY = (node: DiagramNode, columnName: string): number => {
    const measured = colCenterOffsets[node.id]?.[columnName.toLowerCase()];
    if (typeof measured === 'number' && Number.isFinite(measured)) {
      return node.y + measured;
    }
    const visibleCols = getVisibleDiagramColumns(node);
    const idx = Math.max(
      0,
      visibleCols.findIndex((c) => c.name.toLowerCase() === columnName.toLowerCase())
    );
    return node.y + 42 + idx * 24 + 12;
  };

  const relatedNodeIds = useMemo(() => {
    if (!hoveredNodeId && !hoveredEdgeId) return null;
    const set = new Set<string>();
    if (hoveredNodeId) {
      set.add(hoveredNodeId);
      for (const e of filteredGraph.edges) {
        if (e.sourceNodeId === hoveredNodeId) set.add(e.targetNodeId);
        if (e.targetNodeId === hoveredNodeId) set.add(e.sourceNodeId);
      }
    }
    if (hoveredEdgeId) {
      const edge = filteredGraph.edges.find((e) => e.id === hoveredEdgeId);
      if (edge) {
        set.add(edge.sourceNodeId);
        set.add(edge.targetNodeId);
      }
    }
    return set;
  }, [hoveredNodeId, hoveredEdgeId, filteredGraph.edges]);

  const fitView = (): void => {
    const el = canvasRef.current;
    if (!el || nodesWithPos.length === 0) {
      setZoom(1);
      setPan({ x: 24, y: 24 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodesWithPos) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + estimateDiagramNodeHeight(n));
    }
    const width = Math.max(1, maxX - minX + 80);
    const height = Math.max(1, maxY - minY + 80);
    const rect = el.getBoundingClientRect();
    const nextZoom = Math.max(0.35, Math.min(1.15, Math.min(rect.width / width, rect.height / height)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom),
    });
  };

  const resetLayout = (): void => {
    const nextPos: Record<string, { x: number; y: number }> = {};
    for (const n of filteredGraph.nodes) {
      nextPos[n.id] = { x: n.x, y: n.y };
    }
    setPositions(nextPos);
    setZoom(1);
    setPan({ x: 24, y: 24 });
  };

  const tidyLayout = (): void => {
    const laidOut = computeDiagramLayout(filteredGraph.nodes, filteredGraph.edges);
    const nextPos: Record<string, { x: number; y: number }> = {};
    for (const n of laidOut) {
      nextPos[n.id] = { x: n.x, y: n.y };
    }
    setPositions(nextPos);
    requestAnimationFrame(() => {
      fitView();
    });
  };

  const handleMouseMove = (e: React.MouseEvent): void => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (drag.kind === 'node') {
      const dx = (e.clientX - drag.startX) / zoom;
      const dy = (e.clientY - drag.startY) / zoom;
      setPositions((prev) => ({
        ...prev,
        [drag.nodeId]: {
          x: Math.round(drag.origX + dx),
          y: Math.round(drag.origY + dy),
        },
      }));
    } else {
      setPan({
        x: drag.origPanX + (e.clientX - drag.startX),
        y: drag.origPanY + (e.clientY - drag.startY),
      });
    }
  };

  const stopDrag = (): void => {
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent): void => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    setZoom((z) => Math.max(0.3, Math.min(2, Number((z + delta).toFixed(2)))));
  };

  const handleCopyMermaid = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(exportDiagramMermaid(filteredGraph));
      setCopiedMermaid(true);
      window.setTimeout(() => setCopiedMermaid(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleExportSvg = (): void => {
    if (nodesWithPos.length === 0) return;
    let maxX = 800;
    let maxY = 600;
    for (const n of nodesWithPos) {
      maxX = Math.max(maxX, n.x + NODE_WIDTH + 80);
      maxY = Math.max(maxY, n.y + estimateDiagramNodeHeight(n) + 80);
    }
    const escapeXml = (s: string): string =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const edgePaths = filteredGraph.edges
      .map((edge) => {
        const src = nodeById.get(edge.sourceNodeId);
        const tgt = nodeById.get(edge.targetNodeId);
        if (!src || !tgt) return '';
        const x1 = src.x + (src.x <= tgt.x ? NODE_WIDTH : 0);
        const y1 = getColumnAnchorY(src, edge.sourceColumn);
        const x2 = tgt.x + (src.x <= tgt.x ? 0 : NODE_WIDTH);
        const y2 = getColumnAnchorY(tgt, edge.targetColumn);
        const cx = (x1 + x2) / 2;
        return `<path d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" fill="none" stroke="#38bdf8" stroke-width="1.8" />`;
      })
      .join('\n');

    const nodeBoxes = nodesWithPos
      .map((n) => {
        const h = estimateDiagramNodeHeight(n);
        const colsSvg = getVisibleDiagramColumns(n)
          .map(
            (c, idx) =>
              `<text x="${n.x + 12}" y="${n.y + 52 + idx * 24}" fill="#cbd5e1" font-size="11" font-family="monospace">${escapeXml(c.name)} (${escapeXml(c.dataType)})</text>`
          )
          .join('\n');
        return `<rect x="${n.x}" y="${n.y}" width="${NODE_WIDTH}" height="${h}" rx="10" fill="#0f172a" stroke="#334155" stroke-width="1.5" />
<text x="${n.x + 12}" y="${n.y + 24}" fill="#f8fafc" font-size="12" font-weight="600" font-family="sans-serif">${escapeXml(n.schema)}.${escapeXml(n.table)}</text>
${colsSvg}`;
      })
      .join('\n');

    const svgDoc = `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}">
<rect width="100%" height="100%" fill="#090d16" />
${edgePaths}
${nodeBoxes}
</svg>`;
    const blob = new Blob([svgDoc], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(tab.title || 'diagram').replace(/[^a-z0-9_-]+/gi, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      {/* Diagram Toolbar */}
      <div
        className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-text)',
            }}
          >
            <Workflow className="h-3.5 w-3.5" />
            <span>
              {nodesWithPos.length} tables · {filteredGraph.edges.length} links
            </span>
          </span>

          {target?.mode === 'table' && (
            <div
              className="flex items-center rounded-md p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <button
                type="button"
                onClick={() => setConnectedOnly(true)}
                className="rounded px-2 py-0.5 font-medium transition-colors"
                style={{
                  backgroundColor: connectedOnly ? 'var(--bg-elevated)' : 'transparent',
                  color: connectedOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.diagramConnectedOnly}
              </button>
              <button
                type="button"
                onClick={() => setConnectedOnly(false)}
                className="rounded px-2 py-0.5 font-medium transition-colors"
                style={{
                  backgroundColor: !connectedOnly ? 'var(--bg-elevated)' : 'transparent',
                  color: !connectedOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.diagramAllSchemaTables}
              </button>
            </div>
          )}

          {target?.mode === 'query' && (
            <div
              className="flex items-center rounded-md p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedColsOnly(true)}
                className="rounded px-2 py-0.5 font-medium transition-colors"
                style={{
                  backgroundColor: selectedColsOnly ? 'var(--bg-elevated)' : 'transparent',
                  color: selectedColsOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.diagramSelectedColsOnly}
              </button>
              <button
                type="button"
                onClick={() => setSelectedColsOnly(false)}
                className="rounded px-2 py-0.5 font-medium transition-colors"
                style={{
                  backgroundColor: !selectedColsOnly ? 'var(--bg-elevated)' : 'transparent',
                  color: !selectedColsOnly ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.diagramAllColumns}
              </button>
            </div>
          )}

          <div
            className="flex h-7 items-center gap-1.5 rounded-md px-2"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t.diagramSearchPlaceholder}
              className="w-32 bg-transparent text-[11.5px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="rounded p-0.5 hover:bg-white/10"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {connId && dbName && (
            <button
              type="button"
              disabled={loadingSchema}
              onClick={() => {
                setLoadingSchema(true);
                void loadSchemaBundle(connId, dbName, true).finally(() =>
                  setLoadingSchema(false)
                );
              }}
              title={t.objRefresh}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <RefreshCw className={`h-3 w-3 ${loadingSchema ? 'animate-spin' : ''}`} />
            </button>
          )}

          <div
            className="flex h-7 items-center rounded-md"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.3, Number((z - 0.1).toFixed(2))))}
              className="px-1.5 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Minus className="h-3 w-3" />
            </button>
            <span
              className="px-1.5 font-mono-tabular text-[11px]"
              style={{ color: 'var(--text-primary)' }}
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))}
              className="px-1.5 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={tidyLayout}
            title={language === 'id' ? 'Rapikan tata letak relasi' : 'Tidy relation layout'}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              border: '1px solid var(--btn-primary-border)',
              color: 'var(--accent-text)',
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span>{language === 'id' ? 'Rapikan' : 'Tidy'}</span>
          </button>

          <button
            type="button"
            onClick={fitView}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <Maximize2 className="h-3 w-3" />
            <span>{t.diagramFitView}</span>
          </button>

          <button
            type="button"
            onClick={resetLayout}
            title={t.diagramResetLayout}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopyMermaid()}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: copiedMermaid ? 'var(--status-ok)' : 'var(--text-secondary)',
            }}
          >
            {copiedMermaid ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copiedMermaid ? t.copiedToast : t.diagramCopyMermaid}</span>
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <Download className="h-3 w-3" />
            <span>{t.diagramExportSvg}</span>
          </button>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div
        ref={canvasRef}
        onWheel={handleWheel}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          dragStateRef.current = {
            kind: 'pan',
            startX: e.clientX,
            startY: e.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
          };
        }}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDrag}
        onMouseLeave={stopDrag}
        className="relative min-h-0 flex-1 cursor-grab overflow-hidden select-none active:cursor-grabbing"
        style={{
          backgroundImage:
            'radial-gradient(circle, var(--border-hairline) 1px, transparent 1px)',
          backgroundSize: `${Math.round(22 * zoom)}px ${Math.round(22 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {nodesWithPos.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <Workflow className="mb-2 h-8 w-8 opacity-40" style={{ color: 'var(--text-muted)' }} />
            <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {t.diagramNoTablesTitle}
            </div>
            <p className="mt-1 max-w-md text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.diagramNoTablesHint}
            </p>
          </div>
        ) : (
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
              position: 'absolute',
              inset: 0,
            }}
          >
            {/* Relationship Edges SVG Overlay */}
            <svg
              className="pointer-events-none overflow-visible"
              style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1 }}
            >
              {filteredGraph.edges.map((edge) => {
                const src = nodeById.get(edge.sourceNodeId);
                const tgt = nodeById.get(edge.targetNodeId);
                if (!src || !tgt) return null;

                const srcCenterX = src.x + NODE_WIDTH / 2;
                const tgtCenterX = tgt.x + NODE_WIDTH / 2;
                const goRight = srcCenterX <= tgtCenterX;
                const x1 = goRight ? src.x + NODE_WIDTH : src.x;
                const x2 = goRight ? tgt.x : tgt.x + NODE_WIDTH;

                const y1 = getColumnAnchorY(src, edge.sourceColumn);
                const y2 = getColumnAnchorY(tgt, edge.targetColumn);
                const offset = Math.max(48, Math.abs(x2 - x1) * 0.45);
                const c1x = goRight ? x1 + offset : x1 - offset;
                const c2x = goRight ? x2 - offset : x2 + offset;

                const isHighlighted =
                  hoveredEdgeId === edge.id ||
                  hoveredNodeId === edge.sourceNodeId ||
                  hoveredNodeId === edge.targetNodeId;
                const isDimmed =
                  relatedNodeIds !== null &&
                  !relatedNodeIds.has(edge.sourceNodeId) &&
                  !relatedNodeIds.has(edge.targetNodeId);

                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;

                return (
                  <g
                    key={edge.id}
                    className="pointer-events-auto cursor-pointer"
                    style={{ opacity: isDimmed ? 0.2 : 1 }}
                    onMouseEnter={() => setHoveredEdgeId(edge.id)}
                    onMouseLeave={() => setHoveredEdgeId(null)}
                  >
                    <path
                      d={`M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={
                        isHighlighted
                          ? 'var(--accent)'
                          : edge.kind === 'join'
                            ? '#38bdf8'
                            : '#94a3b8'
                      }
                      strokeWidth={isHighlighted ? 2.5 : 1.6}
                      strokeDasharray={edge.kind === 'join' ? undefined : '0'}
                    />
                    <circle
                      cx={x1}
                      cy={y1}
                      r={3.5}
                      fill={edge.kind === 'join' ? '#38bdf8' : '#fbbf24'}
                    />
                    <circle cx={x2} cy={y2} r={3.5} fill="#34d399" />
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect
                        x={-68}
                        y={-10}
                        width={136}
                        height={20}
                        rx={6}
                        fill="var(--bg-popover)"
                        stroke={isHighlighted ? 'var(--accent)' : 'var(--border-hairline)'}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--text-secondary)"
                        fontSize={10}
                        fontFamily="monospace"
                      >
                        {edge.label.length > 21 ? `${edge.label.slice(0, 19)}..` : edge.label}
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>

            {/* Draggable Table Cards */}
            {nodesWithPos.map((node) => {
              const isDimmed =
                relatedNodeIds !== null && !relatedNodeIds.has(node.id);
              const visibleCols = getVisibleDiagramColumns(node);
              const extraCols = Math.max(0, node.columns.length - visibleCols.length);

              return (
                <div
                  key={node.id}
                  ref={(el) => {
                    nodeCardRefs.current[node.id] = el;
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    if (e.button !== 0) return;
                    dragStateRef.current = {
                      kind: 'node',
                      nodeId: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    };
                  }}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  className="absolute overflow-hidden rounded-xl shadow-xl transition-opacity"
                  style={{
                    left: `${node.x}px`,
                    top: `${node.y}px`,
                    width: `${NODE_WIDTH}px`,
                    opacity: isDimmed ? 0.35 : 1,
                    backgroundColor: 'var(--bg-panel)',
                    border: `1.5px solid ${
                      node.isFocal
                        ? 'var(--accent)'
                        : hoveredNodeId === node.id
                          ? 'var(--btn-primary-border)'
                          : 'var(--border-popover)'
                    }`,
                  }}
                >
                  {/* Card Header */}
                  <div
                    className="flex cursor-move items-center justify-between gap-2 border-b px-3 py-2"
                    style={{
                      backgroundColor: node.isFocal
                        ? 'var(--accent-soft)'
                        : 'var(--bg-elevated)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Table2
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--accent-text)' }}
                      />
                      <div className="min-w-0">
                        <div
                          className="truncate text-[12px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                          title={`${node.schema}.${node.table}`}
                        >
                          {node.schema}.{node.table}
                        </div>
                      </div>
                      {node.alias && (
                        <span
                          className="rounded px-1 font-mono text-[10px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            color: '#38bdf8',
                          }}
                        >
                          {node.alias}
                        </span>
                      )}
                    </div>

                    {connId && dbName && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() =>
                          openObjectTab({
                            connectionId: connId,
                            database: dbName,
                            schema: node.schema,
                            name: node.table,
                            objectKind: node.kind,
                          })
                        }
                        title={t.diagramOpenTable}
                        className="rounded p-1 transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Columns List */}
                  <div className="divide-y divide-white/5 py-1 text-[11px]">
                    {visibleCols.map((col) => {
                      const isJoinCol = node.highlightedColumns.some(
                        (hc) => hc.toLowerCase() === col.name.toLowerCase()
                      );
                      return (
                        <div
                          key={col.name}
                          data-col-name={col.name}
                          className="flex h-6 items-center justify-between gap-2 px-3"
                          style={{
                            backgroundColor: isJoinCol ? 'var(--accent-soft)' : undefined,
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {col.isPrimaryKey ? (
                              <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                            ) : col.isForeignKey ? (
                              <Link2 className="h-3 w-3 shrink-0 text-sky-400" />
                            ) : (
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500/50" />
                            )}
                            <span
                              className={`truncate font-mono ${isJoinCol ? 'font-semibold' : ''}`}
                              style={{
                                color: isJoinCol
                                  ? 'var(--accent-text)'
                                  : 'var(--text-primary)',
                              }}
                            >
                              {col.name}
                            </span>
                          </div>
                          <span
                            className="shrink-0 font-mono text-[10px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {col.dataType}
                          </span>
                        </div>
                      );
                    })}
                    {extraCols > 0 && (
                      <div
                        className="px-3 py-1 text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        +{extraCols} more columns
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
