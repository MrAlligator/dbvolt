import { describe, expect, it } from 'vitest';
import {
  buildDiffExportResultSet,
  buildMissingRowsResultSet,
  compareMultiDbResults,
  type MultiDbTargetOutcome,
} from '../../src/shared/result-diff';

describe('result-diff multi-database Trial vs Live comparator', () => {
  const trialOutcome: MultiDbTargetOutcome = {
    targetKey: 'conn-1::emeeting_trial',
    label: 'Local MSSQL / emeeting_trial',
    connectionId: 'conn-1',
    connectionName: 'Local MSSQL',
    database: 'emeeting_trial',
    dialect: 'mssql',
    environment: 'staging',
    elapsedMs: 11,
    affectedRows: 0,
    resultSet: {
      index: 0,
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'setting_key', dataType: 'varchar(50)' },
        { name: 'setting_val', dataType: 'varchar(100)' },
        { name: 'trial_only_col', dataType: 'bit' },
      ],
      rows: [
        [1, 'max_upload', '50MB', true],
        [2, 'theme', 'ocean', false],
        [3, 'new_feature_flag', 'enabled', true],
      ],
      truncated: false,
      elapsedMs: 11,
    },
  };

  const liveOutcome: MultiDbTargetOutcome = {
    targetKey: 'conn-1::emeeting_live',
    label: 'Local MSSQL / emeeting_live',
    connectionId: 'conn-1',
    connectionName: 'Local MSSQL',
    database: 'emeeting_live',
    dialect: 'mssql',
    environment: 'production',
    elapsedMs: 16,
    affectedRows: 0,
    resultSet: {
      index: 0,
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'setting_key', dataType: 'varchar(50)' },
        { name: 'setting_val', dataType: 'nvarchar(200)' },
      ],
      rows: [
        [1, 'max_upload', '20MB'],
        [2, 'theme', 'ocean'],
        [4, 'legacy_mode', 'on'],
      ],
      truncated: false,
      elapsedMs: 16,
    },
  };

  it('detects schema column differences and categorizes rows into identical, modified, only_left (Trial), and only_right (Live)', () => {
    const report = compareMultiDbResults(trialOutcome, liveOutcome);

    expect(report.keyColumns).toEqual(['id']);
    expect(report.schemaDiffs).toEqual([
      {
        column: 'setting_val',
        kind: 'type_mismatch',
        leftType: 'varchar(100)',
        rightType: 'nvarchar(200)',
      },
      {
        column: 'trial_only_col',
        kind: 'only_left',
        leftType: 'bit',
      },
    ]);

    expect(report.counts).toEqual({
      identical: 1,
      modified: 1,
      onlyLeft: 1,
      onlyRight: 1,
      total: 4,
    });

    const modifiedRow = report.rows.find((r) => r.status === 'modified')!;
    expect(modifiedRow.keyLabel).toBe('1');
    expect(modifiedRow.changedColumns).toEqual(['setting_val']);

    const onlyTrial = report.rows.find((r) => r.status === 'only_left')!;
    expect(onlyTrial.keyLabel).toBe('3');

    const onlyLive = report.rows.find((r) => r.status === 'only_right')!;
    expect(onlyLive.keyLabel).toBe('4');

    // Exporting diff report and missing-in-Live rows produces clean BatchResultSets
    const diffSet = buildDiffExportResultSet(report, 'diffs');
    expect(diffSet.rows).toHaveLength(3); // excludes the 1 identical row

    const missingInLiveSet = buildMissingRowsResultSet(report, 'only_left');
    expect(missingInLiveSet.rows).toHaveLength(1);
    expect(missingInLiveSet.rows[0][0]).toBe(3);
  });
});
