import { formatLiteralForSet, formatLiteralForWhere } from './visual-query-builder';
import type {
  VisualAggFn,
  VisualQueryColumn,
  VisualQueryJoin,
  VisualQueryOrder,
  VisualQuerySpec,
  VisualQueryTable,
  VisualQueryWhere,
  VisualUpdateAssignment,
  VisualWhereOp,
} from './visual-query-builder';
import type { DatabaseSchemaBundle, DbDialect, SchemaBundleObject } from './types';

export interface VisualParseProblem {
  en: string;
  id: string;
}

export type VisualParseResult =
  | { ok: true; spec: VisualQuerySpec; droppedComments: boolean }
  | { ok: false; reason: VisualParseProblem };

class Unsupported extends Error {
  constructor(readonly reason: VisualParseProblem) {
    super(reason.en);
  }
}

/** The builder rewrites the whole statement, so anything it cannot show must stop the import. */
function unsupported(what: string): never {
  throw new Unsupported({
    en: `The builder cannot show this part yet: ${what}`,
    id: `Bagian ini belum bisa ditampilkan di builder: ${what}`,
  });
}

function notFound(name: string): never {
  throw new Unsupported({
    en: `Not found, or ambiguous, in this database: ${name}`,
    id: `Tidak ditemukan, atau tidak jelas, di database ini: ${name}`,
  });
}

interface Token {
  kind: 'word' | 'quoted' | 'string' | 'number' | 'symbol' | 'end';
  /** Unescaped text for identifiers and strings, source text for everything else. */
  text: string;
  upper: string;
  from: number;
  to: number;
}

const CLAUSE_WORDS = new Set(
  (
    'SELECT FROM WHERE GROUP ORDER BY HAVING LIMIT OFFSET FETCH UNION INTERSECT EXCEPT MINUS JOIN INNER LEFT ' +
    'RIGHT FULL CROSS NATURAL OUTER ON USING SET AS AND OR NOT WITH WINDOW QUALIFY FOR OPTION RETURNING OUTPUT ' +
    'INTO VALUES USE FORCE IGNORE PARTITION TABLESAMPLE SAMPLE FINAL PREWHERE PIVOT UNPIVOT STRAIGHT_JOIN ' +
    'ASOF ANTI SEMI ANY ALL GLOBAL ARRAY LATERAL APPLY'
  ).split(' ')
);

function tokenize(sql: string, dialect: DbDialect): { tokens: Token[]; hasComments: boolean } {
  const tokens: Token[] = [];
  let hasComments = false;
  let i = 0;
  const push = (kind: Token['kind'], text: string, from: number, to: number): void => {
    tokens.push({ kind, text, upper: kind === 'word' ? text.toUpperCase() : '', from, to });
  };
  const readDelimited = (close: string, backslash: boolean): string => {
    let out = '';
    let j = i + 1;
    for (;;) {
      if (j >= sql.length) unsupported(sql.slice(i, i + 30));
      if (backslash && sql[j] === '\\') unsupported(sql.slice(i, Math.min(sql.length, j + 2)));
      if (sql[j] === close) {
        if (sql[j + 1] !== close) break;
        j++;
      }
      out += sql[j++];
    }
    i = j + 1;
    return out;
  };

  while (i < sql.length) {
    const ch = sql[i];
    const from = i;
    if (/\s/.test(ch)) {
      i++;
    } else if (sql.startsWith('--', i) || (ch === '#' && dialect === 'mysql')) {
      hasComments = true;
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
    } else if (sql.startsWith('/*', i)) {
      // Optimizer hints and MySQL version comments change what the statement does
      if (sql[i + 2] === '+' || sql[i + 2] === '!') unsupported(sql.slice(i, i + 30));
      hasComments = true;
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else if (ch === "'" || (ch === '"' && dialect === 'mysql')) {
      const text = readDelimited(ch, dialect === 'mysql' || dialect === 'clickhouse');
      push('string', text, from, i);
    } else if (ch === '"' || ch === '`') {
      push('quoted', readDelimited(ch, false), from, i);
    } else if (ch === '[' && (dialect === 'mssql' || dialect === 'sqlite' || dialect === 'odbc')) {
      push('quoted', readDelimited(']', false), from, i);
    } else if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(sql[i + 1] ?? ''))) {
      i += /^[\w.]+/.exec(sql.slice(i))![0].length;
      push('number', sql.slice(from, i), from, i);
    } else {
      const word = /^[\p{L}_@#$][\p{L}\p{N}_@#$]*/u.exec(sql.slice(i, i + 256))?.[0];
      if (word) {
        i += word.length;
        push('word', word, from, i);
      } else {
        const two = sql.slice(i, i + 2);
        i += ['<>', '!=', '>=', '<=', '||', '::'].includes(two) ? 2 : 1;
        push('symbol', sql.slice(from, i), from, i);
      }
    }
  }
  push('end', '', sql.length, sql.length);
  return { tokens, hasComments };
}

interface ColumnRef {
  tableId: string;
  column: string;
}

class Parser {
  private pos = 0;
  private readonly tables: VisualQueryTable[] = [];
  private readonly objects = new Map<string, SchemaBundleObject>();
  private readonly joins: VisualQueryJoin[] = [];
  private hasCrossJoin = false;
  /** Subqueries with an expression that has no name, so "every column" cannot be listed */
  private readonly unnamedColumns = new Set<string>();

  constructor(
    private readonly sql: string,
    private readonly tokens: Token[],
    private readonly dialect: DbDialect,
    private readonly bundle: DatabaseSchemaBundle
  ) {}

  parse(): VisualQuerySpec {
    const spec = this.eat('SELECT')
      ? this.parseSelect()
      : this.eat('UPDATE')
        ? this.parseUpdate()
        : unsupported(this.snippet());
    while (this.eatSymbol(';'));
    if (this.peek().kind !== 'end') unsupported(this.snippet());
    return spec;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private isWord(word: string, offset = 0): boolean {
    return this.peek(offset).upper === word;
  }

  private isSymbol(symbol: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.kind === 'symbol' && t.text === symbol;
  }

  private eat(...words: string[]): boolean {
    if (!words.every((w, idx) => this.isWord(w, idx))) return false;
    this.pos += words.length;
    return true;
  }

  private eatSymbol(symbol: string): boolean {
    if (!this.isSymbol(symbol)) return false;
    this.pos++;
    return true;
  }

  private expect(word: string): void {
    if (!this.eat(word)) unsupported(this.snippet());
  }

  private expectSymbol(symbol: string): void {
    if (!this.eatSymbol(symbol)) unsupported(this.snippet());
  }

  private snippet(from = this.peek().from): string {
    const text = this.sql.slice(from).replace(/\s+/g, ' ').trim();
    if (!text) return this.sql.replace(/\s+/g, ' ').trim().slice(-40);
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  }

  private isName(offset = 0): boolean {
    const t = this.peek(offset);
    return t.kind === 'quoted' || (t.kind === 'word' && !CLAUSE_WORDS.has(t.upper));
  }

  private readName(): string {
    if (!this.isName()) unsupported(this.snippet());
    return this.tokens[this.pos++].text;
  }

  private readDottedName(): string[] {
    const parts = [this.readName()];
    while (this.isSymbol('.') && !this.isSymbol('*', 1)) {
      this.pos++;
      parts.push(this.readName());
    }
    return parts;
  }

  private readWholeNumber(): number {
    const t = this.peek();
    if (t.kind !== 'number' || !/^\d+$/.test(t.text) || Number(t.text) === 0) {
      unsupported(this.snippet());
    }
    this.pos++;
    return Number(t.text);
  }

  // Tables

  private pick<T>(items: T[], name: (item: T) => string, wanted: string): T | undefined {
    const exact = items.filter((i) => name(i) === wanted);
    if (exact.length === 1) return exact[0];
    const loose = items.filter((i) => name(i).toLowerCase() === wanted.toLowerCase());
    return exact.length === 0 && loose.length === 1 ? loose[0] : undefined;
  }

  private findObject(parts: string[]): SchemaBundleObject {
    const label = parts.join('.');
    const [name, schema, database] = [...parts].reverse();
    if (parts.length > 3) notFound(label);
    if (database && database.toLowerCase() !== this.bundle.database.toLowerCase()) notFound(label);
    const all = this.bundle.objects.filter((o) => o.kind === 'table' || o.kind === 'view');
    const inSchema = (s: string): SchemaBundleObject[] =>
      all.filter((o) => o.schema.toLowerCase() === s.toLowerCase());
    if (schema) {
      return this.pick(inSchema(schema), (o) => o.name, name) ?? notFound(label);
    }
    return (
      this.pick(inSchema(this.bundle.defaultSchema), (o) => o.name, name) ??
      this.pick(all, (o) => o.name, name) ??
      notFound(label)
    );
  }

  private addTable(object: SchemaBundleObject, alias: string): VisualQueryTable {
    if (this.tables.some((t) => t.alias.toLowerCase() === alias.toLowerCase())) notFound(alias);
    const table: VisualQueryTable = {
      id: `vq-sql-${this.tables.length + 1}`,
      schema: object.schema,
      name: object.name,
      alias,
    };
    this.tables.push(table);
    this.objects.set(table.id, object);
    return table;
  }

  /** Reads (SELECT ...) alias. Its SQL is kept as written; only the output names are needed. */
  private readSubquery(): VisualQueryTable {
    const start = this.peek().from;
    this.pos++;
    const first = this.pos;
    if (!this.isWord('SELECT')) unsupported(this.snippet(start));
    let depth = 1;
    for (; depth > 0; this.pos++) {
      if (this.peek().kind === 'end') unsupported(this.snippet(start));
      if (this.isSymbol('(')) depth++;
      else if (this.isSymbol(')')) depth--;
    }
    const close = this.pos - 1;
    const sql = this.sql.slice(this.tokens[first].from, this.tokens[close].from).trimEnd();
    this.eat('AS');
    const alias = this.readName();
    if (this.isSymbol('(')) unsupported(this.snippet(start));

    const afterAlias = this.pos;
    this.pos = first + 1;
    const { names, complete } = this.readOutputNames(close, start);
    this.pos = afterAlias;

    const object = {
      schema: '',
      name: alias,
      kind: 'table',
      columns: names.map((name) => ({ name, dataType: '' })),
    } as unknown as SchemaBundleObject;
    const table = this.addTable(object, alias);
    table.subquery = { sql, columns: names };
    if (!complete) this.unnamedColumns.add(table.id);
    return table;
  }

  private readOutputNames(end: number, start: number): { names: string[]; complete: boolean } {
    if (!this.eat('DISTINCT')) this.eat('ALL');
    if (this.dialect === 'mssql' && this.eat('TOP')) {
      if (this.eatSymbol('(')) while (!this.eatSymbol(')')) this.pos++;
      else this.pos++;
      if (this.eat('WITH')) this.pos++;
    }
    const names: string[] = [];
    let complete = true;
    let itemStart = this.pos;
    let depth = 0;
    for (; this.pos <= end; this.pos++) {
      if (this.isSymbol('(')) depth++;
      else if (this.isSymbol(')') && this.pos < end) depth--;
      const listEnds = this.pos === end || (depth === 0 && this.isWord('FROM'));
      if (!listEnds && !(depth === 0 && this.isSymbol(','))) continue;

      const last = this.tokens[this.pos - 1];
      const before = this.pos - 2 >= itemStart ? this.tokens[this.pos - 2] : undefined;
      if (this.pos === itemStart || (last.kind === 'symbol' && last.text === '*')) {
        unsupported(this.snippet(start));
      }
      const isIdentifier =
        last.kind === 'quoted' ||
        (last.kind === 'word' && last.upper !== 'END' && last.upper !== 'NULL') ||
        (last.kind === 'string' && before?.upper === 'AS');
      // After an operator the last word is part of the expression, not the name of the column
      const named =
        !before || before.kind !== 'symbol' || before.text === '.' || before.text === ')';
      if (isIdentifier && named) names.push(this.foldName(last));
      else complete = false;
      if (listEnds) break;
      itemStart = this.pos + 1;
    }
    return { names, complete };
  }

  private readTable(): VisualQueryTable {
    const start = this.peek().from;
    if (this.isSymbol('(')) return this.readSubquery();
    const parts = this.readDottedName();
    // A table function or an old-style hint: name(...)
    if (this.isSymbol('(')) unsupported(this.snippet(start));
    const object = this.findObject(parts);
    let alias = object.name;
    if (this.eat('AS') || this.isName()) alias = this.readName();
    if (this.isSymbol('(')) unsupported(this.snippet(start));
    return this.addTable(object, alias);
  }

  private addJoin(joinType: VisualQueryJoin['joinType'], left: ColumnRef, right: ColumnRef): void {
    this.joins.push({
      id: `j-sql-${this.joins.length + 1}`,
      joinType,
      leftTableId: left.tableId,
      leftCol: left.column,
      rightTableId: right.tableId,
      rightCol: right.column,
    });
  }

  private readJoins(): void {
    for (;;) {
      const start = this.peek().from;
      if (this.eatSymbol(',') || this.eat('CROSS', 'JOIN')) {
        this.readTable();
        this.hasCrossJoin = true;
        continue;
      }
      let joinType: VisualQueryJoin['joinType'] = 'INNER';
      if (this.eat('LEFT')) joinType = 'LEFT';
      else if (this.eat('RIGHT')) joinType = 'RIGHT';
      else if (!this.eat('INNER') && !this.isWord('JOIN')) return;
      if (joinType !== 'INNER') this.eat('OUTER');
      if (!this.eat('JOIN')) unsupported(this.snippet(start));
      // The builder writes unconnected tables last, which would reorder this statement
      if (this.hasCrossJoin) unsupported(this.snippet(start));

      const added = this.readTable();
      this.expect('ON');
      const wrapped = this.eatSymbol('(');
      do {
        const left = this.readColumn();
        this.expectSymbol('=');
        const right = this.readColumn();
        if ((left.tableId === added.id) === (right.tableId === added.id)) {
          unsupported(this.snippet(start));
        }
        this.addJoin(joinType, left, right);
      } while (this.eat('AND'));
      if (wrapped) this.expectSymbol(')');
      if (this.isWord('AND') || this.isWord('OR')) unsupported(this.snippet(start));
    }
  }

  // Columns

  private columnIn(table: VisualQueryTable, name: string): string | undefined {
    return this.pick(this.objects.get(table.id)!.columns, (c) => c.name, name)?.name;
  }

  private findTable(parts: string[]): VisualQueryTable {
    const label = parts.join('.');
    if (parts.length === 1) {
      return this.pick(this.tables, (t) => t.alias, parts[0]) ?? notFound(label);
    }
    const object = this.findObject(parts);
    return (
      this.tables.find((t) => this.objects.get(t.id) === object && t.alias === object.name) ??
      notFound(label)
    );
  }

  private readColumn(): ColumnRef {
    const start = this.peek().from;
    const parts = this.readDottedName();
    if (this.isSymbol('(')) unsupported(this.snippet(start));
    return this.resolveColumn(parts);
  }

  private resolveColumn(parts: string[]): ColumnRef {
    const label = parts.join('.');
    const name = parts[parts.length - 1];
    if (parts.length > 1) {
      const table = this.findTable(parts.slice(0, -1));
      return { tableId: table.id, column: this.columnIn(table, name) ?? notFound(label) };
    }
    const owners = this.tables.flatMap((t) => {
      const column = this.columnIn(t, name);
      return column ? [{ tableId: t.id, column }] : [];
    });
    return owners.length === 1 ? owners[0] : notFound(label);
  }

  /** The builder quotes output names, so an unquoted one is folded the way the server would. */
  private foldName(t: Token): string {
    if (t.kind !== 'word') return t.text;
    if (this.dialect === 'postgres') return t.text.toLowerCase();
    if (this.dialect === 'oracle') return t.text.toUpperCase();
    return t.text;
  }

  private readOutputAlias(): string | undefined {
    const explicit = this.eat('AS');
    const t = this.peek();
    if (explicit && t.kind === 'string') {
      this.pos++;
      return t.text;
    }
    if (!explicit && !this.isName()) return undefined;
    this.readName();
    return this.foldName(t);
  }

  private readSelectItems(end: number): VisualQueryColumn[] {
    const items: VisualQueryColumn[] = [];
    const starred: VisualQueryTable[] = [];
    let onlyStars = true;
    const starOf = (tables: VisualQueryTable[]): void => {
      for (const t of tables) {
        starred.push(t);
        items.push(
          ...this.objects.get(t.id)!.columns.map((c) => ({ tableId: t.id, column: c.name }))
        );
      }
    };
    do {
      const itemStart = this.peek().from;
      if (this.eatSymbol('*')) {
        starOf(this.tables);
        continue;
      }
      const agg = this.peek().upper;
      if (/^(COUNT|SUM|AVG|MIN|MAX)$/.test(agg) && this.isSymbol('(', 1)) {
        this.pos += 2;
        const countsRows =
          agg === 'COUNT' &&
          (this.isSymbol('*') || this.peek().text === '1') &&
          this.isSymbol(')', 1);
        let ref: ColumnRef;
        if (countsRows) {
          this.pos++;
          ref = { tableId: this.tables[0].id, column: '*' };
        } else {
          if (!this.isName() || this.isWord('DISTINCT')) unsupported(this.snippet(itemStart));
          ref = this.readColumn();
        }
        if (!this.eatSymbol(')') || this.isWord('OVER') || this.isWord('FILTER')) {
          unsupported(this.snippet(itemStart));
        }
        onlyStars = false;
        items.push({ ...ref, agg: agg as VisualAggFn, alias: this.readOutputAlias() });
      } else {
        if (!this.isName()) unsupported(this.snippet(itemStart));
        const parts = this.readDottedName();
        if (this.eatSymbol('.')) {
          this.expectSymbol('*');
          starOf([this.findTable(parts)]);
        } else {
          if (this.isSymbol('(')) unsupported(this.snippet(itemStart));
          if (this.pos < end && !this.isSymbol(',') && !this.isWord('AS') && !this.isName()) {
            unsupported(this.snippet(itemStart));
          }
          onlyStars = false;
          items.push({ ...this.resolveColumn(parts), alias: this.readOutputAlias() });
        }
      }
      if (this.pos < end && !this.isSymbol(',')) unsupported(this.snippet(itemStart));
    } while (this.pos < end && this.eatSymbol(','));
    // No selected column at all is how the builder writes "every column"
    const everything =
      onlyStars &&
      starred.length === this.tables.length &&
      starred.every((t, idx) => t === this.tables[idx]);
    if (everything) return [];
    if (starred.some((t) => this.unnamedColumns.has(t.id))) unsupported('*');
    return items;
  }

  // Filters

  /** Shows the plain value, unless only the quoted form would generate the same SQL again. */
  private readLiteral(format: (raw: string) => string): string {
    const start = this.peek();
    // N'...' only matters for text outside the server code page
    const national =
      start.upper === 'N' && this.peek(1).kind === 'string' && this.peek(1).from === start.to;
    if (national) this.pos++;
    const negative = !national && this.eatSymbol('-');
    const t = this.peek();
    if (t.kind === 'number') {
      const text = `${negative ? '-' : ''}${t.text}`;
      if (format(text) !== text) unsupported(this.snippet(start.from));
      this.pos++;
      return text;
    }
    if (t.kind !== 'string' || negative) unsupported(this.snippet(start.from));
    // eslint-disable-next-line no-control-regex
    if (national && /[^\x00-\x7f]/.test(t.text)) unsupported(this.snippet(start.from));
    const quoted = `'${t.text.replace(/'/g, "''")}'`;
    const value = [t.text, quoted].find((candidate) => format(candidate) === quoted);
    if (value === undefined) unsupported(this.snippet(start.from));
    this.pos++;
    return value;
  }

  private readCondition(): Array<Omit<VisualQueryWhere, 'id' | 'logic'>> {
    if (this.eatSymbol('(')) {
      const inner = this.readCondition();
      this.expectSymbol(')');
      return inner;
    }
    const start = this.peek().from;
    if (!this.isName() || this.isWord('EXISTS')) unsupported(this.snippet());
    const ref = this.readColumn();
    const single = (op: VisualWhereOp, value = ''): Array<Omit<VisualQueryWhere, 'id' | 'logic'>> => [
      { ...ref, op, value },
    ];
    const literal = (op: VisualWhereOp): string =>
      this.readLiteral((raw) => formatLiteralForWhere(raw, op));

    if (this.eat('IS', 'NOT', 'NULL')) return single('IS NOT NULL');
    if (this.eat('IS', 'NULL')) return single('IS NULL');
    if (this.eat('LIKE')) {
      const value = literal('LIKE');
      if (this.isWord('ESCAPE')) unsupported(this.snippet(start));
      return single('LIKE', value);
    }
    if (this.eat('BETWEEN')) {
      const low = literal('>=');
      this.expect('AND');
      return [...single('>=', low), ...single('<=', literal('<='))];
    }
    if (this.eat('IN')) {
      this.expectSymbol('(');
      const values: string[] = [];
      do {
        values.push(
          this.readLiteral((raw) => formatLiteralForWhere(raw, 'IN').slice(1, -1))
        );
      } while (this.eatSymbol(','));
      if (!this.eatSymbol(')')) unsupported(this.snippet(start));
      return single('IN', values.join(', '));
    }
    const symbol = this.peek().text === '<>' ? '!=' : this.peek().text;
    if (this.peek().kind !== 'symbol' || !['=', '!=', '>', '<', '>=', '<='].includes(symbol)) {
      unsupported(this.snippet(start));
    }
    this.pos++;
    const op = symbol as VisualWhereOp;
    return single(op, literal(op));
  }

  /** UPDATE ... FROM has its join conditions in WHERE, next to the filters. */
  private readUpdateFromWhere(): VisualQueryWhere[] {
    if (!this.eat('WHERE')) return [];
    const wheres: VisualQueryWhere[] = [];
    do {
      const start = this.pos;
      if (this.readJoinCondition()) continue;
      this.pos = start;
      if (wheres.length === 0 && this.eatSymbol('(')) {
        const group = this.readFilters(() => this.isSymbol(')'));
        this.pos++;
        if (this.atClauseEnd() && !this.isWord('AND') && !this.isWord('OR')) return group;
        this.pos = start;
      }
      for (const c of this.readCondition()) {
        wheres.push({ ...c, id: `w-sql-${wheres.length + 1}`, logic: 'AND' });
      }
    } while (this.eat('AND'));
    if (!this.atClauseEnd() || this.isWord('OR')) unsupported(this.snippet());
    return wheres;
  }

  private readJoinCondition(): boolean {
    if (!this.isName()) return false;
    const left = this.readColumn();
    if (!this.eatSymbol('=') || !this.isName() || this.peek(1).kind === 'string') return false;
    const right = this.readColumn();
    if (left.tableId === right.tableId) return false;
    this.addJoin('INNER', left, right);
    return true;
  }

  private readWhere(): VisualQueryWhere[] {
    return this.eat('WHERE') ? this.readFilters(() => this.atClauseEnd()) : [];
  }

  private readFilters(atEnd: () => boolean): VisualQueryWhere[] {
    const wheres: VisualQueryWhere[] = [];
    let logic: 'AND' | 'OR' = 'AND';
    for (;;) {
      const start = this.peek().from;
      this.readCondition().forEach((c, idx) =>
        wheres.push({ ...c, id: `w-sql-${wheres.length + 1}`, logic: idx === 0 ? logic : 'AND' })
      );
      if (this.eat('AND')) logic = 'AND';
      else if (this.eat('OR')) logic = 'OR';
      else if (atEnd()) return wheres;
      else unsupported(this.snippet(start));
    }
  }

  private atClauseEnd(): boolean {
    const t = this.peek();
    return t.kind === 'end' || this.isSymbol(';') || CLAUSE_WORDS.has(t.upper);
  }

  // Statements

  /** Index of the first token at this nesting level that is one of the given words. */
  private findAhead(words: string[]): number {
    let depth = 0;
    for (let i = this.pos; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      if (t.kind === 'symbol' && t.text === '(') depth++;
      else if (t.kind === 'symbol' && t.text === ')') depth--;
      else if (depth === 0 && words.includes(t.upper)) return i;
    }
    return -1;
  }

  private parseSelect(): VisualQuerySpec {
    let limit: number | null = null;
    if (this.isWord('DISTINCT') || this.isWord('ALL')) unsupported(this.peek().text);
    if (this.dialect === 'mssql' && this.eat('TOP')) {
      const wrapped = this.eatSymbol('(');
      limit = this.readWholeNumber();
      if (wrapped) this.expectSymbol(')');
      if (this.isWord('PERCENT') || this.isWord('WITH')) unsupported(this.snippet());
    }

    // Columns can only be resolved once the tables are known
    const itemsAt = this.pos;
    const fromAt = this.findAhead(['FROM']);
    if (fromAt === -1) unsupported(this.snippet());
    this.pos = fromAt + 1;
    this.readTable();
    this.readJoins();
    const afterTables = this.pos;
    this.pos = itemsAt;
    const selectedColumns = this.readSelectItems(fromAt);
    if (this.pos !== fromAt) unsupported(this.snippet());
    this.pos = afterTables;

    const wheres = this.readWhere();
    this.readGroupBy(selectedColumns);
    const orders = this.readOrderBy(selectedColumns);
    limit = this.readLimit() ?? limit;

    return {
      dialect: this.dialect,
      mode: 'select',
      tables: this.tables,
      joins: this.joins,
      selectedColumns,
      wheres,
      orders,
      limit,
    };
  }

  /** The builder derives GROUP BY from the columns, so it must say exactly the same thing. */
  private readGroupBy(selected: VisualQueryColumn[]): void {
    const key = (c: ColumnRef): string => `${c.tableId}::${c.column}`;
    const start = this.peek().from;
    const grouped = new Set<string>();
    if (this.eat('GROUP', 'BY')) {
      do {
        if (!this.isName()) unsupported(this.snippet(start));
        grouped.add(key(this.readColumn()));
      } while (this.eatSymbol(','));
    }
    const derived = selected.some((c) => c.agg)
      ? new Set(selected.filter((c) => !c.agg).map(key))
      : new Set<string>();
    if (grouped.size !== derived.size || [...grouped].some((k) => !derived.has(k))) {
      unsupported(grouped.size > 0 ? this.snippet(start) : 'GROUP BY');
    }
  }

  private readOrderBy(selected: VisualQueryColumn[]): VisualQueryOrder[] {
    const orders: VisualQueryOrder[] = [];
    if (!this.eat('ORDER', 'BY')) return orders;
    do {
      const start = this.peek().from;
      if (!this.isName()) unsupported(this.snippet(start));
      const parts = this.readDottedName();
      if (this.isSymbol('(')) unsupported(this.snippet(start));
      const named =
        parts.length === 1
          ? selected.find((c) => c.alias?.toLowerCase() === parts[0].toLowerCase())
          : undefined;
      if (named?.agg) unsupported(this.snippet(start));
      const ref = named ?? this.resolveColumn(parts);
      const dir = this.eat('DESC') ? 'DESC' : 'ASC';
      if (dir === 'ASC') this.eat('ASC');
      if (!this.isSymbol(',') && !this.atClauseEnd()) unsupported(this.snippet(start));
      orders.push({
        id: `o-sql-${orders.length + 1}`,
        tableId: ref.tableId,
        column: ref.column,
        dir,
      });
    } while (this.eatSymbol(','));
    return orders;
  }

  private readLimit(): number | null {
    if (this.dialect === 'mssql') return null;
    if (this.dialect !== 'oracle' && this.eat('LIMIT')) return this.readWholeNumber();
    if (this.dialect === 'oracle' && this.isWord('FETCH')) {
      const start = this.peek().from;
      this.pos++;
      if (!this.eat('FIRST') && !this.eat('NEXT')) unsupported(this.snippet(start));
      const limit = this.readWholeNumber();
      if (!this.eat('ROWS', 'ONLY') && !this.eat('ROW', 'ONLY')) unsupported(this.snippet(start));
      return limit;
    }
    return null;
  }

  private parseUpdate(): VisualQuerySpec {
    const targetAt = this.peek().from;
    let target: VisualQueryTable;
    if (this.dialect === 'mssql') {
      const parts = this.readDottedName();
      const setAt = this.pos;
      const fromAt = this.findAhead(['FROM']);
      if (fromAt === -1) {
        const object = this.findObject(parts);
        target = this.addTable(object, object.name);
      } else {
        this.pos = fromAt + 1;
        target = this.readTable();
        this.readJoins();
        // The builder always starts FROM with the table being updated
        if (this.findTable(parts) !== target) unsupported(this.snippet(targetAt));
      }
      const afterFrom = this.pos;
      this.pos = setAt;
      const updateAssignments = this.readAssignments(target);
      if (fromAt !== -1) {
        if (this.pos !== fromAt) unsupported(this.snippet());
        this.pos = afterFrom;
      }
      return this.updateSpec(target, updateAssignments);
    }
    if (this.isSymbol('(')) unsupported(this.snippet());
    target = this.readTable();
    if (this.dialect === 'mysql') {
      this.readJoins();
      return this.updateSpec(target, this.readAssignments(target));
    }
    const setAt = this.pos;
    const fromAt = this.findAhead(['FROM']);
    if (fromAt === -1) return this.updateSpec(target, this.readAssignments(target));
    if (!['postgres', 'sqlite', 'duckdb'].includes(this.dialect)) {
      unsupported(this.snippet(this.tokens[fromAt].from));
    }
    this.pos = fromAt + 1;
    this.readTable();
    this.readJoins();
    // These joins are written as plain conditions, which only an INNER join survives
    if (this.joins.some((j) => j.joinType !== 'INNER')) {
      unsupported(this.snippet(this.tokens[fromAt].from));
    }
    const afterFrom = this.pos;
    this.pos = setAt;
    const updateAssignments = this.readAssignments(target);
    if (this.pos !== fromAt) unsupported(this.snippet());
    this.pos = afterFrom;
    return this.updateSpec(target, updateAssignments, this.readUpdateFromWhere());
  }

  private updateSpec(
    target: VisualQueryTable,
    updateAssignments: VisualUpdateAssignment[],
    wheres = this.readWhere()
  ): VisualQuerySpec {
    return {
      dialect: this.dialect,
      mode: 'update',
      tables: this.tables,
      joins: this.joins,
      selectedColumns: [],
      wheres,
      orders: [],
      limit: null,
      updateTargetTableId: target.id,
      updateAssignments,
    };
  }

  private readAssignments(target: VisualQueryTable): VisualUpdateAssignment[] {
    this.expect('SET');
    const assignments: VisualUpdateAssignment[] = [];
    do {
      const start = this.peek().from;
      const parts = this.readDottedName();
      // Only MySQL can update several tables, so elsewhere a bare name belongs to the target
      const column =
        parts.length === 1 && this.dialect !== 'mysql'
          ? { tableId: target.id, column: this.columnIn(target, parts[0]) ?? notFound(parts[0]) }
          : this.resolveColumn(parts);
      if (column.tableId !== target.id) unsupported(this.snippet(start));
      this.expectSymbol('=');
      assignments.push({
        id: `set-sql-${assignments.length + 1}`,
        targetColumn: column.column,
        ...this.readAssignedValue(),
      });
    } while (this.eatSymbol(','));
    return assignments;
  }

  private readAssignedValue(): Pick<
    VisualUpdateAssignment,
    'mode' | 'value' | 'sourceTableId' | 'sourceColumn'
  > {
    const startPos = this.pos;
    let depth = 0;
    for (; this.peek().kind !== 'end'; this.pos++) {
      if (this.isSymbol('(')) depth++;
      else if (this.isSymbol(')')) depth--;
      else if (depth === 0 && (this.isSymbol(',') || this.isSymbol(';'))) break;
      else if (
        depth === 0 &&
        ['FROM', 'WHERE', 'ORDER', 'LIMIT', 'RETURNING', 'OUTPUT', 'OPTION'].includes(this.peek().upper)
      ) {
        break;
      }
    }
    const endPos = this.pos;
    if (endPos === startPos) unsupported(this.snippet());
    const text = this.sql.slice(this.tokens[startPos].from, this.tokens[endPos - 1].to);

    const attempt = <T>(read: () => T): T | undefined => {
      this.pos = startPos;
      try {
        const value = read();
        if (this.pos === endPos) return value;
      } catch (err) {
        if (!(err instanceof Unsupported)) throw err;
      }
      this.pos = endPos;
      return undefined;
    };
    if (text.toUpperCase() === 'NULL') return { mode: 'literal', value: 'NULL' };
    const literal = attempt(() => this.readLiteral(formatLiteralForSet));
    if (literal !== undefined) return { mode: 'literal', value: literal };
    const ref = attempt(() => this.readColumn());
    if (ref) {
      return { mode: 'column', value: '', sourceTableId: ref.tableId, sourceColumn: ref.column };
    }
    return { mode: 'expression', value: text };
  }
}

export function canOpenAsVisualQuery(sql: string, dialect: DbDialect): boolean {
  return (
    dialect !== 'mongodb' &&
    /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(?:SELECT|UPDATE)\b/i.test(sql)
  );
}

/** Reads one SELECT or UPDATE into the Visual Query Builder, or says which part it cannot show. */
export function parseSqlToVisualQuery(
  sql: string,
  dialect: DbDialect,
  bundle: DatabaseSchemaBundle
): VisualParseResult {
  try {
    const { tokens, hasComments } = tokenize(sql, dialect);
    const spec = new Parser(sql, tokens, dialect, bundle).parse();
    return { ok: true, spec, droppedComments: hasComments };
  } catch (err) {
    if (err instanceof Unsupported) return { ok: false, reason: err.reason };
    throw err;
  }
}
