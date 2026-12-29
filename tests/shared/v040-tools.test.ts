import { describe, expect, it } from 'vitest';
import { getAdvisorQueriesForDialect } from '../../src/shared/db-advisor';
import { buildMockInsertSql, inferMockGeneratorKind } from '../../src/shared/mock-data-generator';
import { buildCreateUserSql, buildPermissionSql, getListUsersSql } from '../../src/shared/user-permissions';
import { decryptWorkspaceBundle, encryptWorkspaceBundle } from '../../src/shared/workspace-bundle';

describe('v0.4.0 DBA & Team modules', () => {
  it('returns dialect-specific advisor queries and reports unsupported dialects', () => {
    expect(getAdvisorQueriesForDialect('mssql').missingIndexesSql).toContain('sys.dm_db_missing_index_details');
    expect(getAdvisorQueriesForDialect('postgres').tableSizesSql).toContain('pg_total_relation_size');
    expect(getAdvisorQueriesForDialect('mongodb').tableSizesSql).toBeNull();
  });

  it('infers mock column generators and builds dialect-safe INSERTs', () => {
    expect(inferMockGeneratorKind({ name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true, isAutoIncrement: true })).toBe('skip');
    expect(inferMockGeneratorKind({ name: 'user_email', dataType: 'varchar', nullable: false, isPrimaryKey: false })).toBe('email');

    const sql = buildMockInsertSql({
      dialect: 'postgres',
      schema: 'public',
      table: 'users',
      rowCount: 2,
      plans: [
        { column: 'id', dataType: 'int', kind: 'skip' },
        { column: 'email', dataType: 'varchar', kind: 'email' },
        { column: 'is_active', dataType: 'bool', kind: 'boolean' },
      ],
    });
    expect(sql.split('\n')).toHaveLength(2);
    expect(sql).toContain('INSERT INTO "public"."users" ("email", "is_active") VALUES');
    expect(sql).toContain('FALSE);');
    expect(sql).toContain('TRUE);');
  });

  it('encrypts and decrypts a workspace bundle with AES-256-GCM and rejects wrong passphrases', async () => {
    const payload = {
      format: 'dbvolt-workspace-v1' as const,
      exportedAt: '2026-12-29T00:00:00Z',
      connections: [{ name: 'Prod PG', dialect: 'postgres' as const, host: 'db.local', port: 5432, database: 'app', ssl: true, readOnly: true }],
      savedQueries: [
        {
          title: 'Daily Sales',
          sql: 'SELECT 1;',
          collection: 'Reports',
          database: 'app',
          connectionId: null,
          pinned: false,
          createdAt: '2026-12-29T00:00:00Z',
        },
      ],
    };

    const encrypted = await encryptWorkspaceBundle(payload, 'secret-pass-123');
    expect(encrypted.format).toBe('dbvolt-encrypted-v1');
    expect(encrypted.ciphertext).not.toContain('Prod PG');

    const decrypted = await decryptWorkspaceBundle(encrypted, 'secret-pass-123');
    expect(decrypted.connections[0].name).toBe('Prod PG');
    expect(decrypted.savedQueries[0].title).toBe('Daily Sales');

    await expect(decryptWorkspaceBundle(encrypted, 'wrong-pass')).rejects.toThrow();
  });

  it('builds dialect-aware user creation and GRANT/REVOKE statements', () => {
    expect(getListUsersSql('mssql')).toContain('sys.database_principals');
    expect(buildCreateUserSql({ dialect: 'postgres', username: 'analyst', password: 'pw' })).toBe(
      'CREATE ROLE "analyst" WITH LOGIN PASSWORD \'pw\';'
    );
    expect(
      buildPermissionSql({
        dialect: 'mssql',
        action: 'GRANT',
        privileges: ['SELECT', 'INSERT'],
        schema: 'dbo',
        objectName: 'orders',
        principal: 'analyst',
      })
    ).toBe('GRANT SELECT, INSERT ON [dbo].[orders] TO [analyst];');
  });
});
