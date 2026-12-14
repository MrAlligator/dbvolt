import type { ColumnMeta, DatabaseSchemaBundle, SchemaBundleObject } from './types';

export interface DiagramColumn {
  name: string;
  dataType: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  nullable?: boolean;
}

export interface DiagramNode {
  id: string;
  schema: string;
  table: string;
  alias?: string;
  kind: 'table' | 'view';
  columns: DiagramColumn[];
  highlightedColumns: string[];
  isFocal?: boolean;
  x: number;
  y: number;
}

export interface DiagramEdge {
  id: string;
  sourceNodeId: string;
  sourceColumn: string;
  targetNodeId: string;
  targetColumn: string;
  label: string;
  kind: 'fk' | 'join';
}

export interface DiagramGraph {
  mode: 'schema' | 'table' | 'query';
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface ParsedJoinTable {
  schema: string | null;
  table: string;
  alias: string | null;
  joinType: string;
}

export interface ParsedJoinCondition {
  leftRef: string;
  leftCol: string;
  rightRef: string;
  rightCol: string;
  joinType: string;
}

const NON_ALIAS_KEYWORDS = new Set([
  'ON',
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'OUTER',
  'GROUP',
  'ORDER',
  'HAVING',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'SET',
  'VALUES',
  'USING',
  'WITH',
  'NOLOCK',
  'FOR',
]);

function stripSqlCommentsAndLiterals(sql: string): string {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment --
    if (ch === '-' && next === '-') {
      while (i < len && sql[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) {
        out += sql[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Single-quoted string literal '...'
    if (ch === "'") {
      out += ' ';
      i++;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += '  ';
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          out += ' ';
          i++;
          break;
        }
        out += sql[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function unquoteIdent(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`')) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseQualifiedTableName(rawPath: string): { schema: string | null; table: string } {
  const parts = rawPath
    .split('.')
    .map((p) => unquoteIdent(p))
    .filter((p) => p.length > 0);
  if (parts.length === 1) {
    return { schema: null, table: parts[0] };
  }
  return {
    schema: parts[parts.length - 2] ?? null,
    table: parts[parts.length - 1] ?? rawPath,
  };
}

export function parseSqlJoinGraph(sql: string): {
  tables: ParsedJoinTable[];
  joins: ParsedJoinCondition[];
} {
  const clean = stripSqlCommentsAndLiterals(sql);
  const tables: ParsedJoinTable[] = [];
  const joins: ParsedJoinCondition[] = [];

  const identPart = String.raw`(?:\[[^\]]+\]|"[^"]+"|` + '`[^`]+`' + String.raw`|[A-Za-z_][A-Za-z0-9_$#]*)`;
  const tablePath = `${identPart}(?:\\.${identPart}){0,2}`;
  const clauseRegex = new RegExp(
    `\\b(FROM|(?:(?:INNER|LEFT|RIGHT|FULL|CROSS)\\s+(?:OUTER\\s+)?)?JOIN)\\s+(${tablePath})(?:\\s+(?:AS\\s+)?(${identPart}))?`,
    'gi'
  );

  const clauseMatches: Array<{
    index: number;
    endIndex: number;
    keyword: string;
    tablePath: string;
    alias: string | null;
  }> = [];

  let match: RegExpExecArray | null;
  while ((match = clauseRegex.exec(clean)) !== null) {
    const keyword = match[1].replace(/\s+/g, ' ').toUpperCase();
    const rawTable = match[2];
    const rawAlias = match[3] ? unquoteIdent(match[3]) : null;
    const alias =
      rawAlias && !NON_ALIAS_KEYWORDS.has(rawAlias.toUpperCase()) ? rawAlias : null;

    clauseMatches.push({
      index: match.index,
      endIndex: match.index + match[0].length,
      keyword,
      tablePath: rawTable,
      alias,
    });

    const parsedName = parseQualifiedTableName(rawTable);
    tables.push({
      schema: parsedName.schema,
      table: parsedName.table,
      alias,
      joinType: keyword,
    });
  }

  const eqRegex = new RegExp(
    `(${identPart})\\.(${identPart})\\s*=\\s*(${identPart})\\.(${identPart})`,
    'g'
  );

  for (let i = 0; i < clauseMatches.length; i++) {
    const curr = clauseMatches[i];
    if (!curr.keyword.includes('JOIN')) continue;
    const nextIdx =
      i + 1 < clauseMatches.length ? clauseMatches[i + 1].index : clean.length;
    const segment = clean.slice(curr.endIndex, nextIdx);
    const onMatch = /\bON\b([\s\S]*?)(?:\b(?:WHERE|GROUP|ORDER|HAVING|UNION|LIMIT|OFFSET)\b|;|$)/i.exec(
      segment
    );
    if (!onMatch) continue;
    const onBody = onMatch[1];

    let eq: RegExpExecArray | null;
    eqRegex.lastIndex = 0;
    while ((eq = eqRegex.exec(onBody)) !== null) {
      joins.push({
        leftRef: unquoteIdent(eq[1]),
        leftCol: unquoteIdent(eq[2]),
        rightRef: unquoteIdent(eq[3]),
        rightCol: unquoteIdent(eq[4]),
        joinType: curr.keyword,
      });
    }
  }

  return { tables, joins };
}

function makeNodeId(schema: string, table: string, suffix?: string): string {
  const base = `${schema.toLowerCase()}.${table.toLowerCase()}`;
  return suffix ? `${base}::${suffix}` : base;
}

function toDiagramColumns(cols: ColumnMeta[]): DiagramColumn[] {
  return cols.map((c) => ({
    name: c.name,
    dataType: c.dataType,
    isPrimaryKey: Boolean(c.isPrimaryKey),
    isForeignKey: Boolean(c.foreignKey),
    nullable: c.nullable,
  }));
}

export function buildSchemaDiagramGraph(
  bundle: DatabaseSchemaBundle | null | undefined,
  opts?: {
    focusTable?: { schema: string; table: string } | null;
    schemaFilter?: string | null;
    connectedOnly?: boolean;
  }
): DiagramGraph {
  if (!bundle) {
    return { mode: opts?.focusTable ? 'table' : 'schema', nodes: [], edges: [] };
  }

  const objects = bundle.objects.filter(
    (obj) =>
      obj.kind === 'table' ||
      (opts?.focusTable &&
        obj.schema.toLowerCase() === opts.focusTable.schema.toLowerCase() &&
        obj.name.toLowerCase() === opts.focusTable.table.toLowerCase())
  );

  const objectByKey = new Map<string, SchemaBundleObject>();
  for (const obj of objects) {
    objectByKey.set(makeNodeId(obj.schema, obj.name), obj);
  }

  const focusKey = opts?.focusTable
    ? makeNodeId(opts.focusTable.schema, opts.focusTable.table)
    : null;

  const selectedKeys = new Set<string>();
  if (focusKey && opts?.connectedOnly) {
    if (objectByKey.has(focusKey)) {
      selectedKeys.add(focusKey);
    }
    for (const obj of objects) {
      const objKey = makeNodeId(obj.schema, obj.name);
      for (const col of obj.columns) {
        if (!col.foreignKey) continue;
        const refKey = makeNodeId(
          col.foreignKey.referencedSchema || bundle.defaultSchema,
          col.foreignKey.referencedTable
        );
        if (objKey === focusKey && objectByKey.has(refKey)) {
          selectedKeys.add(refKey);
        }
        if (refKey === focusKey) {
          selectedKeys.add(objKey);
        }
      }
    }
  } else {
    for (const obj of objects) {
      if (
        opts?.schemaFilter &&
        obj.schema.toLowerCase() !== opts.schemaFilter.toLowerCase()
      ) {
        continue;
      }
      selectedKeys.add(makeNodeId(obj.schema, obj.name));
    }
  }

  const nodes: DiagramNode[] = [];
  const edges: DiagramEdge[] = [];
  const edgeSeen = new Set<string>();

  for (const key of selectedKeys) {
    const obj = objectByKey.get(key);
    if (!obj) continue;
    nodes.push({
      id: key,
      schema: obj.schema,
      table: obj.name,
      kind: obj.kind === 'view' ? 'view' : 'table',
      columns: toDiagramColumns(obj.columns),
      highlightedColumns: [],
      isFocal: focusKey === key,
      x: 0,
      y: 0,
    });
  }

  for (const key of selectedKeys) {
    const obj = objectByKey.get(key);
    if (!obj) continue;
    for (const col of obj.columns) {
      if (!col.foreignKey) continue;
      const targetKey = makeNodeId(
        col.foreignKey.referencedSchema || bundle.defaultSchema,
        col.foreignKey.referencedTable
      );
      if (!selectedKeys.has(targetKey)) continue;
      const edgeId = `${key}.${col.name}->${targetKey}.${col.foreignKey.referencedColumn}`;
      if (edgeSeen.has(edgeId)) continue;
      edgeSeen.add(edgeId);
      edges.push({
        id: edgeId,
        sourceNodeId: key,
        sourceColumn: col.name,
        targetNodeId: targetKey,
        targetColumn: col.foreignKey.referencedColumn,
        label: col.foreignKey.constraintName || `${col.name} -> ${col.foreignKey.referencedColumn}`,
        kind: 'fk',
      });
    }
  }

  const laidOut = computeDiagramLayout(nodes, edges);
  return {
    mode: opts?.focusTable ? 'table' : 'schema',
    nodes: laidOut,
    edges,
  };
}

export function parseSelectProjection(sql: string): {
  hasGlobalStar: boolean;
  starRefs: Set<string>;
  qualifiedCols: Array<{ ref: string; col: string }>;
  unqualifiedCols: Set<string>;
} {
  const clean = stripSqlCommentsAndLiterals(sql);
  const selectMatch = /\bSELECT\s+(?:TOP\s+(?:\(\s*\d+\s*\)|\d+)\s+(?:PERCENT\s+)?|DISTINCT\s+)?([\s\S]*?)\bFROM\b/i.exec(
    clean
  );
  const starRefs = new Set<string>();
  const qualifiedCols: Array<{ ref: string; col: string }> = [];
  const unqualifiedCols = new Set<string>();
  let hasGlobalStar = false;

  if (!selectMatch) {
    return { hasGlobalStar: true, starRefs, qualifiedCols, unqualifiedCols };
  }

  const body = selectMatch[1];
  // Split top-level commas (ignore commas inside function calls like COALESCE(a.x, b.y))
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) {
      items.push(body.slice(start, i));
      start = i + 1;
    }
  }
  items.push(body.slice(start));

  const identPart = String.raw`(?:\[[^\]]+\]|"[^"]+"|` + '`[^`]+`' + String.raw`|[A-Za-z_][A-Za-z0-9_$#]*)`;
  const qualStarRe = new RegExp(`(${identPart})\\.\\*`);
  const qualColRe = new RegExp(`(${identPart})\\.(${identPart})`, 'g');
  const bareIdentRe = new RegExp(`^(${identPart})(?:\\s+AS\\s+${identPart}|\\s+${identPart})?$`, 'i');

  for (const rawItem of items) {
    const expr = rawItem.trim();
    if (!expr) continue;
    if (expr === '*') {
      hasGlobalStar = true;
      continue;
    }
    const qs = qualStarRe.exec(expr);
    if (qs) {
      starRefs.add(unquoteIdent(qs[1]).toLowerCase());
      continue;
    }
    let foundQual = false;
    qualColRe.lastIndex = 0;
    let qc: RegExpExecArray | null;
    while ((qc = qualColRe.exec(expr)) !== null) {
      foundQual = true;
      qualifiedCols.push({
        ref: unquoteIdent(qc[1]).toLowerCase(),
        col: unquoteIdent(qc[2]).toLowerCase(),
      });
    }
    if (!foundQual) {
      const bare = bareIdentRe.exec(expr);
      if (bare) {
        unqualifiedCols.add(unquoteIdent(bare[1]).toLowerCase());
      }
    }
  }

  return { hasGlobalStar, starRefs, qualifiedCols, unqualifiedCols };
}

export function buildQueryDiagramGraph(
  sql: string,
  bundle: DatabaseSchemaBundle | null | undefined,
  opts?: { selectedOnly?: boolean }
): DiagramGraph {
  const parsed = parseSqlJoinGraph(sql);
  if (parsed.tables.length === 0) {
    return { mode: 'query', nodes: [], edges: [] };
  }

  const defaultSchema = bundle?.defaultSchema ?? 'dbo';
  const nodes: DiagramNode[] = [];
  const refLookup = new Map<string, DiagramNode>();

  parsed.tables.forEach((pt, idx) => {
    const matchedObj = bundle?.objects.find((obj) => {
      const sameTable = obj.name.toLowerCase() === pt.table.toLowerCase();
      if (!sameTable) return false;
      if (pt.schema) {
        return obj.schema.toLowerCase() === pt.schema.toLowerCase();
      }
      return true;
    });

    const schemaName = pt.schema || matchedObj?.schema || defaultSchema;
    const nodeId = makeNodeId(schemaName, pt.table, pt.alias || String(idx));
    const node: DiagramNode = {
      id: nodeId,
      schema: schemaName,
      table: matchedObj?.name ?? pt.table,
      alias: pt.alias ?? undefined,
      kind: matchedObj?.kind === 'view' ? 'view' : 'table',
      columns: matchedObj ? toDiagramColumns(matchedObj.columns) : [],
      highlightedColumns: [],
      isFocal: idx === 0,
      x: 0,
      y: 0,
    };

    nodes.push(node);
    if (pt.alias) {
      refLookup.set(pt.alias.toLowerCase(), node);
    }
    if (!refLookup.has(pt.table.toLowerCase())) {
      refLookup.set(pt.table.toLowerCase(), node);
    }
  });

  const edges: DiagramEdge[] = [];
  const edgeSeen = new Set<string>();

  const ensureColumnOnNode = (node: DiagramNode, colName: string): void => {
    if (!node.highlightedColumns.includes(colName)) {
      node.highlightedColumns.push(colName);
    }
    if (!node.columns.some((c) => c.name.toLowerCase() === colName.toLowerCase())) {
      node.columns.push({ name: colName, dataType: 'column' });
    }
  };

  for (const j of parsed.joins) {
    const leftNode = refLookup.get(j.leftRef.toLowerCase());
    const rightNode = refLookup.get(j.rightRef.toLowerCase());
    if (!leftNode || !rightNode) continue;

    ensureColumnOnNode(leftNode, j.leftCol);
    ensureColumnOnNode(rightNode, j.rightCol);

    const edgeId = `${leftNode.id}.${j.leftCol}=${rightNode.id}.${j.rightCol}`;
    if (edgeSeen.has(edgeId)) continue;
    edgeSeen.add(edgeId);

    edges.push({
      id: edgeId,
      sourceNodeId: leftNode.id,
      sourceColumn: j.leftCol,
      targetNodeId: rightNode.id,
      targetColumn: j.rightCol,
      label: `${j.joinType}: ${j.leftCol} = ${j.rightCol}`,
      kind: 'join',
    });
  }

  if (opts?.selectedOnly) {
    const proj = parseSelectProjection(sql);
    if (!proj.hasGlobalStar) {
      for (const node of nodes) {
        const aliasKey = node.alias?.toLowerCase();
        const tableKey = node.table.toLowerCase();
        const hasNodeStar =
          (aliasKey ? proj.starRefs.has(aliasKey) : false) ||
          proj.starRefs.has(tableKey);
        if (hasNodeStar) continue;

        const keptNames = new Set<string>(
          node.highlightedColumns.map((c) => c.toLowerCase())
        );
        for (const qc of proj.qualifiedCols) {
          if (qc.ref === aliasKey || qc.ref === tableKey) {
            keptNames.add(qc.col);
          }
        }
        for (const uc of proj.unqualifiedCols) {
          if (node.columns.some((c) => c.name.toLowerCase() === uc)) {
            keptNames.add(uc);
          }
        }
        if (keptNames.size > 0) {
          node.columns = node.columns.filter((c) =>
            keptNames.has(c.name.toLowerCase())
          );
        }
      }
    }
  }

  return {
    mode: 'query',
    nodes: computeDiagramLayout(nodes, edges),
    edges,
  };
}

export function getVisibleDiagramColumns(
  node: DiagramNode,
  maxCols = 12
): DiagramColumn[] {
  if (node.columns.length <= maxCols) return node.columns;
  const highlightedSet = new Set(node.highlightedColumns.map((c) => c.toLowerCase()));
  const head = node.columns.slice(0, maxCols);
  const headNames = new Set(head.map((c) => c.name.toLowerCase()));
  const extraHighlighted = node.columns.filter(
    (c) => highlightedSet.has(c.name.toLowerCase()) && !headNames.has(c.name.toLowerCase())
  );
  return [...head, ...extraHighlighted];
}

export function estimateDiagramNodeHeight(node: DiagramNode): number {
  const visibleCols = Math.max(1, getVisibleDiagramColumns(node).length);
  const hasExtra = node.columns.length > visibleCols;
  return 42 + visibleCols * 24 + (hasExtra ? 22 : 8);
}

export function computeDiagramLayout(
  nodes: DiagramNode[],
  edges: DiagramEdge[]
): DiagramNode[] {
  if (nodes.length === 0) return [];

  const cloned = nodes.map((n) => ({ ...n }));
  const colGap = 320;
  const rowGap = 44;
  const startX = 60;
  const startY = 60;

  const focal = cloned.find((n) => n.isFocal);
  if (focal && cloned.length > 1) {
    // Layered 3-column layout around focal node when edges exist
    const leftIds = new Set<string>();
    const rightIds = new Set<string>();

    for (const edge of edges) {
      if (edge.sourceNodeId === focal.id && edge.targetNodeId !== focal.id) {
        rightIds.add(edge.targetNodeId);
      } else if (edge.targetNodeId === focal.id && edge.sourceNodeId !== focal.id) {
        leftIds.add(edge.sourceNodeId);
      }
    }

    const unassigned = cloned.filter(
      (n) => n.id !== focal.id && !leftIds.has(n.id) && !rightIds.has(n.id)
    );
    unassigned.forEach((n, idx) => {
      if (idx % 2 === 0) rightIds.add(n.id);
      else leftIds.add(n.id);
    });

    const leftNodes = cloned.filter((n) => leftIds.has(n.id) && !rightIds.has(n.id));
    const rightNodes = cloned.filter((n) => rightIds.has(n.id));

    const columns: DiagramNode[][] =
      leftNodes.length > 0
        ? [leftNodes, [focal], rightNodes]
        : [[focal], rightNodes];

    columns.forEach((colNodes, colIdx) => {
      let currY = startY;
      for (const n of colNodes) {
        n.x = startX + colIdx * colGap;
        n.y = currY;
        currY += estimateDiagramNodeHeight(n) + rowGap;
      }
    });

    return cloned;
  }

  // Multi-column grid layout for schema-wide diagrams
  const numCols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(cloned.length))));
  const colHeights = new Array<number>(numCols).fill(startY);

  for (const node of cloned) {
    let minCol = 0;
    for (let c = 1; c < numCols; c++) {
      if (colHeights[c] < colHeights[minCol]) {
        minCol = c;
      }
    }
    node.x = startX + minCol * colGap;
    node.y = colHeights[minCol];
    colHeights[minCol] += estimateDiagramNodeHeight(node) + rowGap;
  }

  return cloned;
}

function safeMermaidEntity(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, '_');
}

export function exportDiagramMermaid(graph: DiagramGraph): string {
  const lines: string[] = ['erDiagram'];
  const nodeMap = new Map<string, DiagramNode>();
  for (const n of graph.nodes) {
    nodeMap.set(n.id, n);
  }

  for (const edge of graph.edges) {
    const src = nodeMap.get(edge.sourceNodeId);
    const tgt = nodeMap.get(edge.targetNodeId);
    if (!src || !tgt) continue;
    const rel = edge.kind === 'fk' ? '}o--||' : '||--||';
    lines.push(
      `  ${safeMermaidEntity(src.table)} ${rel} ${safeMermaidEntity(tgt.table)} : "${edge.sourceColumn} = ${edge.targetColumn}"`
    );
  }

  for (const node of graph.nodes) {
    const entity = safeMermaidEntity(node.table);
    lines.push(`  ${entity} {`);
    for (const col of node.columns.slice(0, 20)) {
      const cleanType = (col.dataType || 'varchar').replace(/\s+/g, '_').replace(/[^A-Za-z0-9_()]/g, '');
      const keyTag = col.isPrimaryKey ? ' PK' : col.isForeignKey ? ' FK' : '';
      lines.push(`    ${cleanType || 'any'} ${safeMermaidEntity(col.name)}${keyTag}`);
    }
    lines.push('  }');
  }

  return lines.join('\n');
}
