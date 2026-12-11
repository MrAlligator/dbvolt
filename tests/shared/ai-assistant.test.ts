import { describe, expect, it } from 'vitest';
import {
  buildAiSkillInstruction,
  buildCompactSchemaContext,
  DEFAULT_AI_SETTINGS,
  deriveAiSessionTitle,
  extractMentionedTargets,
  extractSqlFromAiResponse,
  findMentionQueryAtCursor,
  normalizeAiBaseUrl,
  splitAiResponseSegments,
  upsertAiChatSession,
} from '../../src/shared/ai-assistant';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

const sampleBundle: DatabaseSchemaBundle = {
  database: 'emeeting_db',
  defaultSchema: 'dbo',
  objects: [
    {
      schema: 'dbo',
      name: 'users',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        {
          name: 'role_id',
          dataType: 'int',
          foreignKey: {
            constraintName: 'FK_users_role',
            referencedSchema: 'dbo',
            referencedTable: 'user_role',
            referencedColumn: 'id',
          },
        },
      ],
    },
    {
      schema: 'dbo',
      name: 'user_role',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'role_name', dataType: 'varchar(50)' },
      ],
    },
  ],
};

describe('ai-assistant helpers', () => {
  it('builds compact schema context with PK and FK hints without exposing row data', () => {
    const ctx = buildCompactSchemaContext(sampleBundle, 'mssql');
    expect(ctx).toContain('Database: emeeting_db (mssql)');
    expect(ctx).toContain('dbo.users (id int PK, role_id int FK->dbo.user_role.id)');
    expect(ctx).toContain('dbo.user_role (id int PK, role_name varchar(50))');
    expect(DEFAULT_AI_SETTINGS.provider).toBe('openai');
  });

  it('extracts SQL code blocks cleanly from markdown AI responses', () => {
    const md = [
      'Here is your query:',
      '```sql',
      'SELECT u.id, ur.role_name',
      'FROM dbo.users u',
      'JOIN dbo.user_role ur ON u.role_id = ur.id;',
      '```',
    ].join('\n');

    expect(extractSqlFromAiResponse(md)).toBe(
      'SELECT u.id, ur.role_name\nFROM dbo.users u\nJOIN dbo.user_role ur ON u.role_id = ur.id;'
    );
  });

  it('normalizes provider endpoints missing /v1beta or /v1 suffixes', () => {
    expect(normalizeAiBaseUrl('gemini', 'https://generativelanguage.googleapis.com')).toBe(
      'https://generativelanguage.googleapis.com/v1beta'
    );
    expect(normalizeAiBaseUrl('gemini', 'https://generativelanguage.googleapis.com/v1beta/')).toBe(
      'https://generativelanguage.googleapis.com/v1beta'
    );
    expect(normalizeAiBaseUrl('openai', 'https://api.openai.com')).toBe(
      'https://api.openai.com/v1'
    );
    expect(normalizeAiBaseUrl('ollama', 'http://127.0.0.1:11434')).toBe(
      'http://127.0.0.1:11434/v1'
    );
  });

  it('detects @table and @db mentions at cursor and prioritizes mentioned tables in schema context', () => {
    expect(findMentionQueryAtCursor('tolong join @us', 15)).toEqual({
      start: 12,
      query: 'us',
    });
    expect(findMentionQueryAtCursor('cek @', 5)).toEqual({
      start: 4,
      query: '',
    });

    const mentions = extractMentionedTargets('bandingkan @dbo.users dan @db:emeeting_db');
    expect(mentions.tables).toEqual(['dbo.users']);
    expect(mentions.databases).toEqual(['emeeting_db']);
    expect(buildAiSkillInstruction('seed')).toContain('INSERT');
    expect(buildAiSkillInstruction('optimize')).toContain('index');
  });

  it('splits AI responses into separate explanation text and SQL query segments', () => {
    const md = [
      'Berikut penjelasan singkat query ini:',
      '```sql',
      'SELECT * FROM dbo.users;',
      '```',
      'Gunakan indeks pada `role_id` untuk performa lebih baik.',
    ].join('\n');

    expect(splitAiResponseSegments(md)).toEqual([
      { kind: 'text', text: 'Berikut penjelasan singkat query ini:' },
      { kind: 'sql', lang: 'SQL', code: 'SELECT * FROM dbo.users;' },
      { kind: 'text', text: 'Gunakan indeks pada `role_id` untuk performa lebih baik.' },
    ]);
  });

  it('derives AI chat session titles and upserts most recent sessions', () => {
    expect(
      deriveAiSessionTitle([
        { role: 'user', content: '  Buatkan query join\n@dbo.users dan @dbo.user_role  ' },
      ])
    ).toBe('Buatkan query join @dbo.users dan @dbo.user_role');

    const older = {
      id: 's1',
      title: 'Old',
      skill: 'generate' as const,
      database: 'db1',
      updatedAt: 100,
      messages: [],
    };
    const newer = {
      id: 's2',
      title: 'New',
      skill: 'explain' as const,
      database: 'db2',
      updatedAt: 200,
      messages: [],
    };
    const updated = upsertAiChatSession([older], newer);
    expect(updated.map((s) => s.id)).toEqual(['s2', 's1']);
  });
});
