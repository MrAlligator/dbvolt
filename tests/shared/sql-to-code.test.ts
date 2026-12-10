import { describe, expect, it } from 'vitest';
import {
  convertSqlToCode,
  toggleSqlLineComments,
  uppercaseSqlKeywords,
  wrapSqlAsCountQuery,
} from '../../src/shared/sql-to-code';

describe('sql-to-code (Query Builder & Framework Code Generator)', () => {
  const sampleJoinSql = `
    SELECT TOP 25
      u.id,
      u.username,
      ur.role_name,
      COUNT(b.id) AS total_bookings
    FROM [dbo].[users] u
    LEFT JOIN [dbo].[user_role] ur ON u.role_id = ur.id
    LEFT JOIN bookings b ON b.user_id = u.id
    WHERE u.is_active = 1
      AND u.deleted_at IS NULL
      AND u.department IN ('IT', 'FINANCE')
      AND u.username LIKE '%admin%'
    GROUP BY u.id, u.username, ur.role_name
    ORDER BY u.id DESC;
  `;

  it('converts SELECT + JOIN + WHERE + GROUP BY + ORDER BY + TOP/LIMIT into Laravel Query Builder', () => {
    const code = convertSqlToCode(sampleJoinSql, 'laravel');
    expect(code).toContain("DB::table('users as u')");
    expect(code).toContain("->select('u.id', 'u.username', 'ur.role_name', DB::raw('COUNT(b.id) AS total_bookings'))");
    expect(code).toContain("->leftJoin('user_role as ur', 'u.role_id', '=', 'ur.id')");
    expect(code).toContain("->leftJoin('bookings as b', 'b.user_id', '=', 'u.id')");
    expect(code).toContain("->where('u.is_active', 1)");
    expect(code).toContain("->whereNull('u.deleted_at')");
    expect(code).toContain("->whereIn('u.department', ['IT', 'FINANCE'])");
    expect(code).toContain("->where('u.username', 'like', '%admin%')");
    expect(code).toContain("->groupBy('u.id', 'u.username', 'ur.role_name')");
    expect(code).toContain("->orderBy('u.id', 'desc')");
    expect(code).toContain('->limit(25)');
    expect(code).toContain('->get();');
  });

  it('converts SELECT + JOIN + WHERE into CodeIgniter 3 ($this->db) Query Builder', () => {
    const code = convertSqlToCode(sampleJoinSql, 'ci3');
    expect(code).toContain('$this->db');
    expect(code).toContain("->select('u.id, u.username, ur.role_name, COUNT(b.id) AS total_bookings', false)");
    expect(code).toContain("->from('users u')");
    expect(code).toContain("->join('user_role ur', 'u.role_id = ur.id', 'left')");
    expect(code).toContain("->where('u.is_active', 1)");
    expect(code).toContain("->where('u.deleted_at IS NULL', null, false)");
    expect(code).toContain("->where_in('u.department', ['IT', 'FINANCE'])");
    expect(code).toContain("->like('u.username', 'admin', 'both')");
    expect(code).toContain("->group_by(['u.id', 'u.username', 'ur.role_name'])");
    expect(code).toContain("->order_by('u.id', 'DESC')");
    expect(code).toContain('->limit(25)');
    expect(code).toContain('->get()');
    expect(code).toContain('->result_array();');
  });

  it('converts SELECT + JOIN + WHERE into CodeIgniter 4 ($db->table) and Knex.js', () => {
    const ci4 = convertSqlToCode(sampleJoinSql, 'ci4');
    expect(ci4).toContain("$db->table('users u')");
    expect(ci4).toContain("->join('user_role ur', 'u.role_id = ur.id', 'left')");
    expect(ci4).toContain("->whereIn('u.department', ['IT', 'FINANCE'])");
    expect(ci4).toContain('->get(25)');
    expect(ci4).toContain('->getResultArray();');

    const knex = convertSqlToCode(sampleJoinSql, 'knex');
    expect(knex).toContain("db({ u: 'users' })");
    expect(knex).toContain(".leftJoin({ ur: 'user_role' }, 'u.role_id', 'ur.id')");
    expect(knex).toContain(".whereNull('u.deleted_at')");
    expect(knex).toContain(".whereIn('u.department', ['IT', 'FINANCE'])");
    expect(knex).toContain(".orderBy('u.id', 'desc')");
    expect(knex).toContain('.limit(25);');
  });

  it('converts INSERT, UPDATE, and DELETE statements across Laravel and CodeIgniter 3', () => {
    const insertSql = "INSERT INTO users (username, role_id, is_active) VALUES ('budi', 2, 1);";
    expect(convertSqlToCode(insertSql, 'laravel')).toContain("DB::table('users')->insert([");
    expect(convertSqlToCode(insertSql, 'laravel')).toContain("'username' => 'budi'");
    expect(convertSqlToCode(insertSql, 'ci3')).toContain("$this->db->insert('users', [");

    const updateSql = "UPDATE users SET is_active = 0, notes = 'locked' WHERE id = 42;";
    expect(convertSqlToCode(updateSql, 'laravel')).toContain("->where('id', 42)");
    expect(convertSqlToCode(updateSql, 'laravel')).toContain("->update([");
    expect(convertSqlToCode(updateSql, 'ci3')).toContain("->update('users', [");

    const deleteSql = 'DELETE FROM users WHERE id = 99;';
    expect(convertSqlToCode(deleteSql, 'laravel')).toContain("DB::table('users')");
    expect(convertSqlToCode(deleteSql, 'laravel')).toContain('->delete();');
    expect(convertSqlToCode(deleteSql, 'ci3')).toContain("->delete('users');");
  });

  it('generates PHP PDO prepared statements, Prisma $queryRaw, CTE raw fallback, and single-line SQL', () => {
    const pdo = convertSqlToCode(
      "SELECT id, username FROM users WHERE role_id = 3 AND status = 'active';",
      'pdo'
    );
    expect(pdo).toContain('$pdo->prepare(');
    expect(pdo).toContain('role_id = ? AND status = ?');
    expect(pdo).toContain("$stmt->execute([3, 'active']);");

    const prisma = convertSqlToCode(
      "SELECT id, username FROM users WHERE status = 'active'",
      'prisma'
    );
    expect(prisma).toContain('await prisma.$queryRaw`');

    const cteSql = 'WITH active_u AS (SELECT id FROM users) SELECT * FROM active_u;';
    expect(convertSqlToCode(cteSql, 'laravel')).toContain('DB::select(');
    expect(convertSqlToCode(cteSql, 'ci3')).toContain('$this->db->query(');

    const oneLine = convertSqlToCode("SELECT  id,\n  name -- comment\nFROM users\nWHERE name = 'A  B';", 'oneline');
    expect(oneLine).toBe("SELECT id, name FROM users WHERE name = 'A  B';");
  });

  it('uppercases SQL keywords without altering string literals, comments, or identifiers', () => {
    const raw = "select u.id, 'select from where' as note -- left join comment\nfrom users u left join roles r on u.role_id = r.id where u.active = 1;";
    const up = uppercaseSqlKeywords(raw);
    expect(up).toContain('SELECT u.id,');
    expect(up).toContain("'select from where' AS note -- left join comment");
    expect(up).toContain('FROM users u LEFT JOIN roles r ON u.role_id = r.id WHERE u.active = 1;');
  });

  it('toggles SQL line comments (--) and wraps SELECT statements in a safe COUNT(*) subquery', () => {
    const block = 'SELECT id\nFROM users;';
    const commented = toggleSqlLineComments(block);
    expect(commented).toBe('-- SELECT id\n-- FROM users;');
    expect(toggleSqlLineComments(commented)).toBe(block);

    const wrapped = wrapSqlAsCountQuery('SELECT id, username FROM users ORDER BY id DESC;');
    expect(wrapped).toContain('SELECT COUNT(*) AS total_rows');
    expect(wrapped).not.toContain('ORDER BY id DESC');
  });
});
