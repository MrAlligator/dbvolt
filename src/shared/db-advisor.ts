import type { DbDialect } from './types';

export interface AdvisorQueryPack {
  tableSizesSql: string | null;
  missingIndexesSql: string | null;
  unsupportedReason?: string;
}

/**
 * Returns dialect-specific diagnostic SQL for Table Size Analyzer
 * and Missing Index Advisor.
 */
export function getAdvisorQueriesForDialect(dialect: DbDialect): AdvisorQueryPack {
  switch (dialect) {
    case 'mssql':
      return {
        tableSizesSql: `SELECT TOP 100
  s.name AS schema_name,
  t.name AS table_name,
  SUM(p.rows) AS row_count,
  CAST(ROUND(SUM(a.total_pages) * 8.0 / 1024.0, 2) AS DECIMAL(18,2)) AS total_mb,
  CAST(ROUND(SUM(a.used_pages) * 8.0 / 1024.0, 2) AS DECIMAL(18,2)) AS data_mb,
  CAST(ROUND((SUM(a.total_pages) - SUM(a.used_pages)) * 8.0 / 1024.0, 2) AS DECIMAL(18,2)) AS unused_mb
FROM sys.tables t
INNER JOIN sys.schemas s ON s.schema_id = t.schema_id
INNER JOIN sys.indexes i ON i.object_id = t.object_id
INNER JOIN sys.partitions p ON p.object_id = i.object_id AND p.index_id = i.index_id
INNER JOIN sys.allocation_units a ON a.container_id = p.partition_id
WHERE t.is_ms_shipped = 0 AND i.index_id <= 1
GROUP BY s.name, t.name
ORDER BY SUM(a.total_pages) DESC;`,
        missingIndexesSql: `SELECT TOP 50
  d.statement AS table_name,
  d.equality_columns,
  d.inequality_columns,
  d.included_columns,
  CAST(ROUND(s.avg_total_user_cost * s.avg_user_impact * (s.user_seeks + s.user_scans), 0) AS BIGINT) AS impact_score,
  s.user_seeks + s.user_scans AS total_scans,
  'CREATE NONCLUSTERED INDEX [IX_' + OBJECT_NAME(d.object_id) + '_' + CAST(d.index_handle AS VARCHAR(12)) + '] ON ' + d.statement
    + ' (' + ISNULL(d.equality_columns, '')
    + CASE WHEN d.equality_columns IS NOT NULL AND d.inequality_columns IS NOT NULL THEN ', ' ELSE '' END
    + ISNULL(d.inequality_columns, '') + ')'
    + ISNULL(' INCLUDE (' + d.included_columns + ')', '') + ';' AS suggested_sql
FROM sys.dm_db_missing_index_details d
INNER JOIN sys.dm_db_missing_index_groups g ON d.index_handle = g.index_handle
INNER JOIN sys.dm_db_missing_index_group_stats s ON g.index_group_handle = s.group_handle
WHERE d.database_id = DB_ID()
ORDER BY impact_score DESC;`,
      };

    case 'postgres':
      return {
        tableSizesSql: `SELECT
  schemaname AS schema_name,
  relname AS table_name,
  n_live_tup AS row_count,
  ROUND(pg_total_relation_size(relid) / 1048576.0, 2) AS total_mb,
  ROUND(pg_relation_size(relid) / 1048576.0, 2) AS data_mb,
  ROUND(pg_indexes_size(relid) / 1048576.0, 2) AS index_mb
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 100;`,
        missingIndexesSql: `SELECT
  schemaname || '.' || relname AS table_name,
  seq_scan,
  idx_scan,
  n_live_tup AS row_count,
  ROUND(100.0 * seq_scan / NULLIF(seq_scan + idx_scan, 0), 1) AS seq_scan_pct
FROM pg_stat_user_tables
WHERE seq_scan > 0 AND n_live_tup > 500
ORDER BY seq_scan DESC
LIMIT 50;`,
      };

    case 'mysql':
      return {
        tableSizesSql: `SELECT
  TABLE_SCHEMA AS schema_name,
  TABLE_NAME AS table_name,
  TABLE_ROWS AS row_count,
  ROUND((DATA_LENGTH + INDEX_LENGTH) / 1048576, 2) AS total_mb,
  ROUND(DATA_LENGTH / 1048576, 2) AS data_mb,
  ROUND(INDEX_LENGTH / 1048576, 2) AS index_mb
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
ORDER BY (DATA_LENGTH + INDEX_LENGTH) DESC
LIMIT 100;`,
        missingIndexesSql: `SELECT
  t.TABLE_SCHEMA AS schema_name,
  t.TABLE_NAME AS table_name,
  t.TABLE_ROWS AS row_count,
  'No PRIMARY KEY or secondary index detected' AS note
FROM information_schema.TABLES t
LEFT JOIN information_schema.STATISTICS s
  ON s.TABLE_SCHEMA = t.TABLE_SCHEMA AND s.TABLE_NAME = t.TABLE_NAME
WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE'
GROUP BY t.TABLE_SCHEMA, t.TABLE_NAME, t.TABLE_ROWS
HAVING COUNT(s.INDEX_NAME) = 0
ORDER BY t.TABLE_ROWS DESC
LIMIT 50;`,
      };

    case 'sqlite':
      return {
        tableSizesSql: `SELECT
  'main' AS schema_name,
  name AS table_name,
  type AS object_type
FROM sqlite_master
WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
ORDER BY name;`,
        missingIndexesSql: `SELECT
  m.name AS table_name,
  'Consider adding indexes on frequently filtered columns' AS note
FROM sqlite_master m
WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'
  AND NOT EXISTS (
    SELECT 1 FROM sqlite_master idx WHERE idx.type = 'index' AND idx.tbl_name = m.name
  )
ORDER BY m.name;`,
      };

    default:
      return {
        tableSizesSql: null,
        missingIndexesSql: null,
        unsupportedReason: `Table Size & Index Advisor is currently supported for MSSQL, PostgreSQL, MySQL, and SQLite (selected: ${dialect.toUpperCase()}).`,
      };
  }
}
