import { describe, expect, it } from 'vitest';
import { mapErrorLine, splitSqlBatches } from '../../src/main/sql/batch-lexer';

describe('splitSqlBatches', () => {
  it('keeps T-SQL TRY...CATCH and CREATE PROCEDURE intact across semicolons and splits only on standalone GO / GO N', () => {
    const sql = [
      'CREATE OR ALTER PROC dbo.Test AS',
      'BEGIN',
      '  BEGIN TRY',
      "    SELECT 'READY GO' AS msg, [GO] FROM dbo.GO_Log; -- GO in comment",
      '    /* multi-line',
      '       GO',
      '    */',
      '  END TRY',
      '  BEGIN CATCH',
      '    THROW;',
      '  END CATCH',
      'END',
      'GO',
      'EXEC dbo.Test;',
      'GO 3',
    ].join('\n');

    const batches = splitSqlBatches(sql, 'mssql', 10);
    expect(batches).toHaveLength(2);
    expect(batches[0].startLine).toBe(10);
    expect(batches[0].repeatCount).toBe(1);
    expect(batches[0].text).toContain('END CATCH');
    expect(batches[0].text).not.toMatch(/^GO$/m);

    expect(batches[1]).toEqual({
      text: 'EXEC dbo.Test;',
      startLine: 23,
      repeatCount: 3,
    });
  });

  it('does not split on inline GO substrings such as CATEGORY or GOTO', () => {
    const sql = [
      'DECLARE @x INT = 1;',
      'IF @x = 1 GOTO DoneLabel;',
      'SELECT CATEGORY FROM dbo.Items;',
      'DoneLabel:',
      'SELECT @x;',
    ].join('\n');

    const batches = splitSqlBatches(sql, 'mssql', 1);
    expect(batches).toHaveLength(1);
    expect(batches[0].text).toContain('GOTO DoneLabel;');
  });

  it('preserves PostgreSQL dollar-quoted function bodies and splits trailing statements accurately', () => {
    const pgSql = [
      'CREATE OR REPLACE FUNCTION add_one(x int) RETURNS int AS $body$',
      'BEGIN',
      '  RETURN x + 1;',
      'END;',
      '$body$ LANGUAGE plpgsql;',
      'SELECT add_one(41);',
    ].join('\n');

    const batches = splitSqlBatches(pgSql, 'postgres', 42);
    expect(batches).toHaveLength(2);
    expect(batches[0].startLine).toBe(42);
    expect(batches[0].text).toContain('RETURN x + 1;');
    expect(batches[1]).toEqual({
      text: 'SELECT add_one(41);',
      startLine: 47,
      repeatCount: 1,
    });
  });

  it('preserves BEGIN ... END compound trigger/procedure blocks in SQLite and MySQL', () => {
    const sqliteTrigger = [
      'CREATE TRIGGER tr_audit AFTER INSERT ON users',
      'BEGIN',
      "  INSERT INTO audit_log(action) VALUES ('created');",
      "  UPDATE stats SET count = count + 1 WHERE key = 'users';",
      'END;',
      'SELECT * FROM users;',
    ].join('\n');

    const batches = splitSqlBatches(sqliteTrigger, 'sqlite', 5);
    expect(batches).toHaveLength(2);
    expect(batches[0].text).toContain('UPDATE stats SET count = count + 1');
    expect(batches[0].startLine).toBe(5);
    expect(batches[1].text).toBe('SELECT * FROM users;');
    expect(batches[1].startLine).toBe(10);
  });

  it('maps database error line numbers relative to selection / batch start line', () => {
    expect(mapErrorLine(3, 42)).toBe(44);
    expect(mapErrorLine(1, 1)).toBe(1);
    expect(mapErrorLine(undefined, 42)).toBeUndefined();
  });

  it('aligns batch.startLine with line 1 of batch.text when leading comment lines precede a statement', () => {
    const sql = ['SELECT 1;', '-- comment line before second query', 'SELECT bad_col FROM users;'].join(
      '\n'
    );
    const batches = splitSqlBatches(sql, 'postgres', 42);
    expect(batches).toHaveLength(2);
    expect(batches[1]).toEqual({
      text: 'SELECT bad_col FROM users;',
      startLine: 44,
      repeatCount: 1,
    });
  });

  it('preserves CREATE TRIGGER IF NOT EXISTS and MySQL CREATE DEFINER PROCEDURE across inner semicolons', () => {
    const sqliteSql = [
      'CREATE TRIGGER IF NOT EXISTS tr_log AFTER DELETE ON items',
      'BEGIN',
      '  DELETE FROM item_cache WHERE item_id = OLD.id;',
      "  INSERT INTO logs(msg) VALUES ('deleted');",
      'END;',
    ].join('\n');
    expect(splitSqlBatches(sqliteSql, 'sqlite', 1)).toHaveLength(1);

    const mysqlProc = [
      "CREATE DEFINER=`root`@`localhost` PROCEDURE `sp_sync`()",
      'BEGIN',
      '  UPDATE counters SET n = n + 1;',
      '  SELECT n FROM counters;',
      'END;',
    ].join('\n');
    expect(splitSqlBatches(mysqlProc, 'mysql', 1)).toHaveLength(1);
  });
});
