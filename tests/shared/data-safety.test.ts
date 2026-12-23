import { describe, expect, it } from 'vitest';
import { encodeBinaryCell } from '../../src/shared/binary-cell';
import { buildImportInsertStatements, parseJsonImportText } from '../../src/shared/data-import';
import { buildTransferInsertStatements } from '../../src/shared/data-transfer';
import {
  buildDefinitionSearchQuery,
  buildDiagnosticQuery,
  buildSchemaTriggersQuery,
  type DiagnosticKind,
} from '../../src/shared/db-diagnostics';
import { formatResultSetSqlUpdate } from '../../src/shared/export-formatters';
import { buildListLinkedServersQuery } from '../../src/shared/linked-servers';
import { buildDataMutationStatements } from '../../src/shared/sql-mutations';
import { isWriteSqlStatement } from '../../src/shared/sql-safety';
import type { CellValue, DbDialect } from '../../src/shared/types';
import { formatGridDateValue } from '../../src/shared/ui-preferences';
import {
  buildVisualQuerySql,
  buildVisualUpdatePreviewSql,
  type VisualQuerySpec,
} from '../../src/shared/visual-query-builder';

const BLOB_PREVIEW = '[0xdeadbeefdeadbeef... (900 bytes)]';

describe('read-only guard', () => {
  const writes: Array<[DbDialect, string]> = [
    ['mssql', 'WITH c AS (SELECT 1 a) UPDATE users SET x = 1'],
    ['mssql', 'WITH c AS (SELECT * FROM t) DELETE c'],
    ['mssql', 'SELECT * INTO t2 FROM t'],
    ['mssql', 'DECLARE @a int = 1\nDELETE FROM users'],
    ['mssql', 'SELECT 1\nGO\nsp_rename \'a\', \'b\''],
    ['mssql', 'IF 1=1 EXEC(@sql)'],
    ['mssql', "BACKUP DATABASE x TO DISK = 'a'"],
    ['postgres', 'EXPLAIN (ANALYZE) DELETE FROM users'],
    ['postgres', 'DO $$ BEGIN DELETE FROM users; END $$'],
    ['postgres', "COPY users FROM '/x'"],
    ['postgres', 'BEGIN READ WRITE'],
    ['postgres', "SELECT E'\\''; DELETE FROM users --'"],
    ['mysql', "LOAD DATA INFILE 'x' INTO TABLE t"],
    ['mysql', '/*!50000 DELETE FROM t */'],
    ['mysql', "SELECT 1 # don't\n; DELETE FROM t"],
    ['oracle', 'BEGIN purge_all; END;'],
    ['mongodb', '{"drop":"users"}'],
    ['mongodb', '{"aggregate":"a","pipeline":[{"$out":"b"}],"cursor":{}}'],
  ];
  it.each(writes)('blocks %s: %s', (dialect, sql) => {
    expect(isWriteSqlStatement(sql, dialect)).toBe(true);
  });

  const reads: Array<[DbDialect, string]> = [
    ['mssql', 'SELECT 1'],
    ['mssql', 'SELECT * INTO #tmp FROM t; SELECT * FROM #tmp'],
    ['mssql', 'SELECT * FROM a INNER MERGE JOIN b ON a.i = b.i OPTION (MERGE JOIN)'],
    ['mssql', "DECLARE @a int = 1\nSELECT [delete], 'DROP TABLE x' FROM t -- update"],
    ['mssql', "sp_help 'dbo.users'"],
    ['postgres', '(SELECT 1) UNION (SELECT 2)'],
    ['postgres', 'SELECT $$DELETE FROM x$$, arr[1] FROM t FOR UPDATE'],
    ['postgres', 'EXPLAIN DELETE FROM users'],
    ['postgres', 'SELECT t.update, updated_at, is_delete FROM t'],
    ['mysql', 'SHOW CREATE TABLE users'],
    ['mysql', "SELECT INSERT('abc', 1, 1, 'x'), TRUNCATE(1.5, 0), REPLACE(a, 'b', 'c') FROM t"],
    ['oracle', 'SELECT * FROM dual;\n/'],
    ['sqlite', 'PRAGMA table_info(users)'],
    ['mongodb', '{"find":"users"}'],
    ['mongodb', 'db.users.find({})'],
  ];
  it.each(reads)('allows %s: %s', (dialect, sql) => {
    expect(isWriteSqlStatement(sql, dialect)).toBe(false);
  });

  it("allows the app's own metadata queries", () => {
    for (const dialect of ['mssql', 'postgres', 'mysql', 'sqlite'] as DbDialect[]) {
      expect(isWriteSqlStatement(buildSchemaTriggersQuery(dialect, 'app', 'dbo'), dialect)).toBe(false);
      expect(isWriteSqlStatement(buildDefinitionSearchQuery(dialect, 'app', 'abc'), dialect)).toBe(false);
      for (const kind of [
        'databaseOverview', 'sessions', 'locks', 'jobs', 'usersRoles', 'permissions',
        'serverProperties', 'encodings', 'collations', 'extensions', 'availableExtensions',
      ] as DiagnosticKind[]) {
        const sql = buildDiagnosticQuery({ dialect, kind, database: 'app' });
        expect(isWriteSqlStatement(sql, dialect), `${dialect} ${kind}`).toBe(false);
      }
    }
    expect(isWriteSqlStatement(buildListLinkedServersQuery('mssql'), 'mssql')).toBe(false);
  });
});

describe('Visual Query Builder safety', () => {
  const spec = (dialect: DbDialect, over: Partial<VisualQuerySpec> = {}): VisualQuerySpec => ({
    dialect,
    mode: 'update',
    tables: [
      { id: '1', schema: 'public', name: 'orders', alias: 'o' },
      { id: '2', schema: 'public', name: 'customers', alias: 'c' },
    ],
    joins: [
      { id: 'j', joinType: 'LEFT', leftTableId: '1', leftCol: 'cid', rightTableId: '2', rightCol: 'id' },
    ],
    selectedColumns: [],
    orders: [],
    limit: 10,
    updateAssignments: [{ id: 'a', targetColumn: 'code', mode: 'literal', value: '007' }],
    wheres: [
      { id: 'w1', tableId: '1', column: 'a', op: '=', value: '1', logic: 'AND' },
      { id: 'w2', tableId: '1', column: 'b', op: '=', value: '2', logic: 'OR' },
    ],
    ...over,
  });

  it('keeps OR filters inside the join condition of UPDATE ... FROM', () => {
    const sql = buildVisualQuerySql(spec('postgres')).replace(/\s+/g, ' ');
    expect(sql).toContain('WHERE "o"."cid" = "c"."id" AND ("o"."a" = 1 OR "o"."b" = 2);');
    expect(sql).toContain(`"code" = '007'`);
  });

  it('previews the same rows the UPDATE changes', () => {
    expect(buildVisualUpdatePreviewSql(spec('postgres'))).toContain('INNER JOIN');
    expect(buildVisualUpdatePreviewSql(spec('mysql'))).toContain('LEFT JOIN');
    expect(buildVisualUpdatePreviewSql(spec('oracle'))).toContain('FETCH FIRST 100 ROWS ONLY');
  });

  it('skips unfinished filters and escapes embedded quotes', () => {
    const base = spec('postgres').wheres;
    const sql = buildVisualQuerySql(
      spec('postgres', {
        mode: 'select',
        wheres: [{ ...base[0], column: '' }, { ...base[1], value: "'x' OR '1'='1'" }],
      })
    );
    expect(sql).toContain(`WHERE "o"."b" = '''x'' OR ''1''=''1'''`);
  });
});

describe('literals written to a database', () => {
  const insert = (targetDialect: DbDialect, value: CellValue, targetTable = 't'): string =>
    buildTransferInsertStatements({
      targetDialect,
      targetSchema: 's',
      targetTable,
      targetColumns: ['p'],
      rows: [[value]],
    })[0];

  it('escapes backslashes in MySQL and keeps Unicode in SQL Server', () => {
    expect(insert('mysql', 'C:\\new\\')).toContain(`('C:\\\\new\\\\')`);
    expect(insert('mssql', '日本')).toContain(`(N'日本')`);
    expect(insert('mssql', 1, 'a.b')).toContain('[s].[a.b]');
  });

  it('writes complete binary data per dialect and refuses shortened previews', () => {
    const cell = encodeBinaryCell('00ff');
    expect(insert('mssql', cell)).toContain('(0x00ff)');
    expect(insert('mysql', cell)).toContain(`(X'00ff')`);
    expect(insert('postgres', cell)).toContain(`('\\x00ff'::bytea)`);
    expect(() => insert('mysql', BLOB_PREVIEW)).toThrow(/binary/i);
  });

  it('never writes a binary preview from the grid', () => {
    expect(() =>
      buildDataMutationStatements({
        dialect: 'mssql',
        schema: 'dbo',
        table: 't',
        columns: [{ name: 'id', dataType: 'int', isPrimaryKey: true }, { name: 'b', dataType: 'varbinary' }],
        inserts: [{ valuesByCol: { id: 1, b: BLOB_PREVIEW } }],
        updates: [],
        deletes: [],
      })
    ).toThrow(/"b"/);
    const update = formatResultSetSqlUpdate(
      {
        index: 0,
        columns: [{ name: 'id', dataType: 'int', isPrimaryKey: true }, { name: 'b', dataType: 'blob' }, { name: 'n', dataType: 'int' }],
        rows: [[1, BLOB_PREVIEW, 2]],
        truncated: false,
        elapsedMs: 0,
      },
      { dialect: 'mysql', tableName: 't' }
    );
    expect(update).toBe('UPDATE `t` SET `n` = 2 WHERE `id` = 1;');
  });

  it('imports large numbers without rounding', () => {
    const build = (headers: string[], rows: CellValue[][]): string =>
      buildImportInsertStatements({
        dialect: 'postgres',
        schema: 'p',
        table: 't',
        targetColumns: [{ name: 'id', dataType: 'numeric' }],
        mappings: [{ sourceCol: 'id', targetCol: 'id', enabled: true }],
        sourceHeaders: headers,
        sourceRows: rows,
      })[0];
    expect(build(['id'], [['12345678901234567890']])).toContain(`('12345678901234567890')`);
    expect(build(['id'], [['42']])).toContain('(42)');
    const json = parseJsonImportText('[{"id": 12345678901234567890}]');
    expect(build(json.headers, json.rows)).toContain('12345678901234567890');
  });

  it('shows a bare date as the same day in every time zone', () => {
    const before = process.env.TZ;
    try {
      for (const tz of ['Asia/Jakarta', 'America/New_York']) {
        process.env.TZ = tz;
        expect(formatGridDateValue('2024-01-15', 'iso')).toBe('2024-01-15');
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});
