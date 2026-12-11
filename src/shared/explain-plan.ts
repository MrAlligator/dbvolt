import type { CellValue, DbDialect } from './types';

export interface ExplainPlanNode {
  id: string;
  operator: string;
  relation?: string;
  estimatedRows?: number;
  estimatedCost?: number;
  detail?: string;
  isScanWarning?: boolean;
  children: ExplainPlanNode[];
}

export interface ExplainPlanResult {
  dialect: DbDialect;
  nodes: ExplainPlanNode[];
  rawText: string;
  elapsedMs: number;
}

export interface TabularExplainInput {
  columns: string[];
  rows: CellValue[][];
}

function isScanWarningOperator(op: string): boolean {
  const lower = op.toLowerCase();
  return (
    lower.includes('seq scan') ||
    lower.includes('table scan') ||
    lower.includes('index scan') ||
    (lower.startsWith('scan ') && !lower.includes('using index') && !lower.includes('using primary'))
  );
}

function parsePgPlanNode(raw: Record<string, unknown>, idx: number): ExplainPlanNode {
  const op = String(raw['Node Type'] ?? 'Step');
  const relation = raw['Relation Name'] ? String(raw['Relation Name']) : undefined;
  const indexName = raw['Index Name'] ? String(raw['Index Name']) : undefined;
  const filter = raw['Filter'] ? String(raw['Filter']) : undefined;
  const joinType = raw['Join Type'] ? String(raw['Join Type']) : undefined;
  const cost = typeof raw['Total Cost'] === 'number' ? raw['Total Cost'] : undefined;
  const rows = typeof raw['Plan Rows'] === 'number' ? raw['Plan Rows'] : undefined;

  const detailParts: string[] = [];
  if (joinType) detailParts.push(`Join: ${joinType}`);
  if (indexName) detailParts.push(`Index: ${indexName}`);
  if (filter) detailParts.push(`Filter: ${filter}`);

  const childPlans = Array.isArray(raw['Plans'])
    ? (raw['Plans'] as Array<Record<string, unknown>>).map((c, cIdx) =>
        parsePgPlanNode(c, idx * 10 + cIdx + 1)
      )
    : [];

  return {
    id: `pg-${idx}`,
    operator: op,
    relation,
    estimatedRows: rows,
    estimatedCost: cost,
    detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
    isScanWarning: op.toLowerCase() === 'seq scan',
    children: childPlans,
  };
}

function parseMssqlShowPlanXml(xml: string): ExplainPlanNode[] {
  const nodes: ExplainPlanNode[] = [];
  const relOpRegex = /<RelOp\b([^>]*)>([\s\S]*?)(?=<RelOp\b|<\/QueryPlan>|$)/gi;
  const attrVal = (attrs: string, key: string): string | undefined => {
    const m = new RegExp(`${key}="([^"]*)"`, 'i').exec(attrs);
    return m ? m[1] : undefined;
  };

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = relOpRegex.exec(xml)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const physicalOp = attrVal(attrs, 'PhysicalOp') || attrVal(attrs, 'LogicalOp') || 'Operator';
    const nodeId = attrVal(attrs, 'NodeId') || String(idx++);
    const estRowsStr = attrVal(attrs, 'EstimateRows');
    const estCostStr = attrVal(attrs, 'EstimatedTotalSubtreeCost');
    const tableMatch = /<Object\b[^>]*Table="([^"]+)"(?:[^>]*Index="([^"]+)")?/i.exec(body);
    const schemaMatch = /<Object\b[^>]*Schema="([^"]+)"/i.exec(body);

    const tableName = tableMatch?.[1]?.replace(/[[\]]/g, '');
    const schemaName = schemaMatch?.[1]?.replace(/[[\]]/g, '');
    const indexName = tableMatch?.[2]?.replace(/[[\]]/g, '');
    const relation = tableName
      ? schemaName
        ? `${schemaName}.${tableName}`
        : tableName
      : undefined;

    const lowerOp = physicalOp.toLowerCase();
    const isWarn =
      lowerOp.includes('table scan') ||
      lowerOp.includes('clustered index scan') ||
      (lowerOp.includes('index scan') && !lowerOp.includes('seek'));

    nodes.push({
      id: `mssql-${nodeId}`,
      operator: physicalOp,
      relation,
      estimatedRows: estRowsStr ? Number(estRowsStr) : undefined,
      estimatedCost: estCostStr ? Number(estCostStr) : undefined,
      detail: indexName ? `Index: ${indexName}` : undefined,
      isScanWarning: isWarn,
      children: [],
    });
  }

  return nodes;
}

export function normalizeExplainResult(
  dialect: DbDialect,
  payload: string | TabularExplainInput,
  elapsedMs = 0
): ExplainPlanResult {
  if (dialect === 'postgres' && typeof payload === 'string') {
    try {
      const parsed = JSON.parse(payload) as Array<{ Plan?: Record<string, unknown> }>;
      const nodes = parsed
        .map((entry, idx) => (entry.Plan ? parsePgPlanNode(entry.Plan, idx) : null))
        .filter((n): n is ExplainPlanNode => n !== null);
      return {
        dialect,
        nodes,
        rawText: JSON.stringify(parsed, null, 2),
        elapsedMs,
      };
    } catch {
      return {
        dialect,
        nodes: [{ id: 'pg-raw', operator: 'Explain Output', detail: payload, children: [] }],
        rawText: payload,
        elapsedMs,
      };
    }
  }

  if (dialect === 'mssql' && typeof payload === 'string') {
    const nodes = parseMssqlShowPlanXml(payload);
    return {
      dialect,
      nodes:
        nodes.length > 0
          ? nodes
          : [{ id: 'mssql-raw', operator: 'ShowPlan Output', detail: payload.slice(0, 300), children: [] }],
      rawText: payload,
      elapsedMs,
    };
  }

  if (typeof payload !== 'string') {
    const lowerCols = payload.columns.map((c) => c.toLowerCase());

    if (dialect === 'sqlite') {
      const idIdx = lowerCols.indexOf('id');
      const parentIdx = lowerCols.indexOf('parent');
      const detailIdx = lowerCols.indexOf('detail');
      const nodeMap = new Map<string, ExplainPlanNode>();
      const roots: ExplainPlanNode[] = [];

      payload.rows.forEach((row, rIdx) => {
        const id = String(idIdx >= 0 ? row[idIdx] ?? rIdx : rIdx);
        const parentId = String(parentIdx >= 0 ? row[parentIdx] ?? 0 : 0);
        const detail = String(detailIdx >= 0 ? row[detailIdx] ?? '' : row.join(' '));
        const node: ExplainPlanNode = {
          id: `sqlite-${id}`,
          operator: detail,
          isScanWarning: isScanWarningOperator(detail),
          children: [],
        };
        nodeMap.set(id, node);
        const parent = nodeMap.get(parentId);
        if (parent && parentId !== id) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      });

      return {
        dialect,
        nodes: roots,
        rawText: payload.rows.map((r) => r.join(' | ')).join('\n'),
        elapsedMs,
      };
    }

    // MySQL tabular EXPLAIN
    const tableIdx = lowerCols.indexOf('table');
    const typeIdx = lowerCols.indexOf('type');
    const keyIdx = lowerCols.indexOf('key');
    const rowsIdx = lowerCols.indexOf('rows');
    const extraIdx = lowerCols.indexOf('extra');
    const selectTypeIdx = lowerCols.indexOf('select_type');

    const nodes: ExplainPlanNode[] = payload.rows.map((row, idx) => {
      const accessType = String(typeIdx >= 0 ? row[typeIdx] ?? '' : '');
      const table = tableIdx >= 0 && row[tableIdx] ? String(row[tableIdx]) : undefined;
      const key = keyIdx >= 0 && row[keyIdx] ? String(row[keyIdx]) : undefined;
      const estRows =
        rowsIdx >= 0 && row[rowsIdx] !== null ? Number(row[rowsIdx]) : undefined;
      const extra = extraIdx >= 0 && row[extraIdx] ? String(row[extraIdx]) : undefined;
      const selType =
        selectTypeIdx >= 0 && row[selectTypeIdx] ? String(row[selectTypeIdx]) : 'EXPLAIN';

      const detailParts: string[] = [];
      if (accessType) detailParts.push(`Access: ${accessType}`);
      if (key) detailParts.push(`Key: ${key}`);
      if (extra) detailParts.push(extra);

      return {
        id: `mysql-${idx}`,
        operator: `${selType} (${accessType || 'plan'})`,
        relation: table,
        estimatedRows: Number.isFinite(estRows) ? estRows : undefined,
        detail: detailParts.join(' · ') || undefined,
        isScanWarning: accessType.toUpperCase() === 'ALL',
        children: [],
      };
    });

    return {
      dialect,
      nodes,
      rawText: [
        payload.columns.join('\t'),
        ...payload.rows.map((r) => r.map((v) => (v === null ? 'NULL' : String(v))).join('\t')),
      ].join('\n'),
      elapsedMs,
    };
  }

  return {
    dialect,
    nodes: [{ id: 'raw-0', operator: 'Explain Plan', detail: payload, children: [] }],
    rawText: payload,
    elapsedMs,
  };
}
