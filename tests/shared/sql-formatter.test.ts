import { describe, expect, it } from 'vitest';
import { formatSql } from '../../src/shared/sql-formatter';

describe('formatSql multi-style SQL formatter', () => {
  const messyQuery =
    "select u.id, u.username, r.role_name from [dbo].[users] u left join dbo.user_role r on r.user_id = u.id where u.is_active = 1 and u.dept = 'IT;Ops' order by u.id desc;";

  it('formats SQL in "standard" style with stacked SELECT columns, newline clauses, and preserved literals/brackets', () => {
    const out = formatSql(messyQuery, { style: 'standard' });
    expect(out).toBe(
      [
        'SELECT',
        '  u.id,',
        '  u.username,',
        '  r.role_name',
        'FROM [dbo].[users] u',
        'LEFT JOIN dbo.user_role r',
        '  ON r.user_id = u.id',
        'WHERE u.is_active = 1',
        "  AND u.dept = 'IT;Ops'",
        'ORDER BY u.id DESC;',
      ].join('\n')
    );
  });

  it('formats SQL in "compact" style keeping each major clause on a single clean line', () => {
    const out = formatSql(messyQuery, { style: 'compact' });
    expect(out).toBe(
      [
        'SELECT u.id, u.username, r.role_name',
        'FROM [dbo].[users] u',
        'LEFT JOIN dbo.user_role r ON r.user_id = u.id',
        "WHERE u.is_active = 1 AND u.dept = 'IT;Ops'",
        'ORDER BY u.id DESC;',
      ].join('\n')
    );
  });

  it('formats SQL in "river" (right-aligned keyword column) style', () => {
    const out = formatSql(messyQuery, { style: 'river' });
    expect(out).toBe(
      [
        'SELECT u.id,',
        '       u.username,',
        '       r.role_name',
        '  FROM [dbo].[users] u',
        '  LEFT JOIN dbo.user_role r',
        '    ON r.user_id = u.id',
        ' WHERE u.is_active = 1',
        "   AND u.dept = 'IT;Ops'",
        ' ORDER BY u.id DESC;',
      ].join('\n')
    );
  });

  it('preserves comments, subqueries, and separates multiple statements cleanly', () => {
    const multi =
      '-- fetch active\nselect count(*) from (select id from users where active = 1) sub;\nselect 1;';
    const out = formatSql(multi, { style: 'compact' });
    expect(out).toContain('-- fetch active');
    expect(out).toContain('SELECT COUNT(*)');
    expect(out).toContain('(SELECT id FROM users WHERE active = 1) sub;');
    expect(out).toContain('\n\nSELECT 1;');
  });

  it('respects tabSize: 4 in "standard" format style', () => {
    const out = formatSql(messyQuery, { style: 'standard', tabSize: 4 });
    expect(out).toBe(
      [
        'SELECT',
        '    u.id,',
        '    u.username,',
        '    r.role_name',
        'FROM [dbo].[users] u',
        'LEFT JOIN dbo.user_role r',
        '    ON r.user_id = u.id',
        'WHERE u.is_active = 1',
        "    AND u.dept = 'IT;Ops'",
        'ORDER BY u.id DESC;',
      ].join('\n')
    );
  });
});
