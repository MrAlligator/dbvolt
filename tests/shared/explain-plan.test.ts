import { describe, expect, it } from 'vitest';
import {
  normalizeExplainResult,
  type ExplainPlanResult,
} from '../../src/shared/explain-plan';

describe('explain-plan', () => {
  it('normalizes Postgres EXPLAIN (FORMAT JSON) into a nested plan tree with Seq Scan warnings', () => {
    const pgJson = JSON.stringify([
      {
        Plan: {
          'Node Type': 'Hash Join',
          'Total Cost': 42.5,
          'Plan Rows': 120,
          'Join Type': 'Inner',
          Plans: [
            {
              'Node Type': 'Seq Scan',
              'Relation Name': 'users',
              'Total Cost': 18.0,
              'Plan Rows': 500,
            },
            {
              'Node Type': 'Index Scan',
              'Relation Name': 'user_role',
              'Index Name': 'pk_user_role',
              'Total Cost': 12.2,
              'Plan Rows': 10,
            },
          ],
        },
      },
    ]);

    const res: ExplainPlanResult = normalizeExplainResult('postgres', pgJson, 11);
    expect(res.nodes).toHaveLength(1);
    expect(res.nodes[0].operator).toBe('Hash Join');
    expect(res.nodes[0].children).toHaveLength(2);
    expect(res.nodes[0].children[0].isScanWarning).toBe(true);
    expect(res.nodes[0].children[1].isScanWarning).toBe(false);
    expect(res.nodes[0].children[1].detail).toContain('pk_user_role');
  });

  it('normalizes SQLite EXPLAIN QUERY PLAN rows into a parent-child tree', () => {
    const res = normalizeExplainResult(
      'sqlite',
      {
        columns: ['id', 'parent', 'notused', 'detail'],
        rows: [
          [2, 0, 0, 'SCAN users'],
          [4, 0, 0, 'SEARCH ur USING INTEGER PRIMARY KEY (rowid=?)'],
        ],
      },
      4
    );

    expect(res.nodes).toHaveLength(2);
    expect(res.nodes[0].operator).toContain('SCAN users');
    expect(res.nodes[0].isScanWarning).toBe(true);
    expect(res.nodes[1].isScanWarning).toBe(false);
  });

  it('normalizes MySQL tabular EXPLAIN rows and flags type=ALL full table scans', () => {
    const res = normalizeExplainResult(
      'mysql',
      {
        columns: ['id', 'select_type', 'table', 'type', 'possible_keys', 'key', 'rows', 'Extra'],
        rows: [
          [1, 'SIMPLE', 'users', 'ALL', null, null, 450, 'Using where'],
          [1, 'SIMPLE', 'user_role', 'eq_ref', 'PRIMARY', 'PRIMARY', 1, null],
        ],
      },
      7
    );

    expect(res.nodes).toHaveLength(2);
    expect(res.nodes[0].relation).toBe('users');
    expect(res.nodes[0].estimatedRows).toBe(450);
    expect(res.nodes[0].isScanWarning).toBe(true);
    expect(res.nodes[1].isScanWarning).toBe(false);
  });

  it('normalizes MSSQL SHOWPLAN_XML RelOp elements and subtree costs', () => {
    const xml = `
      <ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan">
        <BatchSequence><Batch><Statements><StmtSimple StatementText="SELECT * FROM users">
          <QueryPlan>
            <RelOp NodeId="0" PhysicalOp="Nested Loops" LogicalOp="Inner Join" EstimateRows="25" EstimatedTotalSubtreeCost="0.045">
              <NestedLoops>
                <RelOp NodeId="1" PhysicalOp="Table Scan" LogicalOp="Table Scan" EstimateRows="100" EstimatedTotalSubtreeCost="0.012">
                  <TableScan><Object Schema="[dbo]" Table="[users]" /></TableScan>
                </RelOp>
                <RelOp NodeId="2" PhysicalOp="Clustered Index Seek" LogicalOp="Clustered Index Seek" EstimateRows="1" EstimatedTotalSubtreeCost="0.003">
                  <IndexScan><Object Schema="[dbo]" Table="[user_role]" Index="[PK_user_role]" /></IndexScan>
                </RelOp>
              </NestedLoops>
            </RelOp>
          </QueryPlan>
        </StmtSimple></Statements></Batch></BatchSequence>
      </ShowPlanXML>
    `;

    const res = normalizeExplainResult('mssql', xml, 19);
    expect(res.nodes.length).toBeGreaterThanOrEqual(3);
    const tableScan = res.nodes.find((n) => n.operator === 'Table Scan');
    expect(tableScan?.isScanWarning).toBe(true);
    expect(tableScan?.relation).toContain('users');
    const seek = res.nodes.find((n) => n.operator === 'Clustered Index Seek');
    expect(seek?.isScanWarning).toBe(false);
  });
});
