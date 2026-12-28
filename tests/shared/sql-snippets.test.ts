import { describe, expect, it } from 'vitest';
import { SQL_SNIPPETS } from '../../src/shared/sql-snippets';

describe('SQL_SNIPPETS', () => {
  it('provides unique triggers and dialect-aware updjoin templates', () => {
    const triggers = SQL_SNIPPETS.map((s) => s.trigger);
    expect(new Set(triggers).size).toBe(triggers.length);

    const updjoin = SQL_SNIPPETS.find((s) => s.trigger === 'updjoin')!;
    expect(updjoin.template('mssql')).toContain('FROM ${target_table}');
    expect(updjoin.template('mysql')).toContain('INNER JOIN ${source_table}');
    expect(updjoin.template('postgres')).toContain('FROM ${source_table}');
  });
});
