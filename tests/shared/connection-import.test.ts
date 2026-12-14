import { describe, expect, it } from 'vitest';
import { parseExternalConnections } from '../../src/shared/connection-import';

describe('connection-import', () => {
  it('parses DBeaver data-sources.json across SQL Server, PostgreSQL, and SQLite', () => {
    const dbeaverJson = JSON.stringify({
      connections: {
        'mssql-1': {
          provider: 'sqlserver',
          driver: 'mssql_jdbc_ms_new',
          name: 'Orion Prod',
          folder: 'Production',
          configuration: {
            host: '10.0.0.8',
            port: '1433',
            database: 'orion2602',
            user: 'sa',
            type: 'prod',
            'auth-model': 'sqlserver_windows',
            properties: { encrypt: 'true' },
          },
        },
        'pg-1': {
          provider: 'postgresql',
          name: 'Analytics PG',
          configuration: {
            host: 'pg.local',
            port: '5432',
            database: 'analytics',
            user: 'postgres',
            type: 'dev',
          },
        },
        'sqlite-1': {
          provider: 'sqlite',
          name: 'Local Cache',
          configuration: {
            database: 'D:\\data\\cache.sqlite',
          },
        },
      },
    });

    const res = parseExternalConnections(dbeaverJson);
    expect(res).toHaveLength(3);
    expect(res[0]).toMatchObject({
      sourceTool: 'DBeaver',
      name: 'Orion Prod',
      dialect: 'mssql',
      host: '10.0.0.8',
      port: 1433,
      database: 'orion2602',
      authType: 'windows',
      ssl: true,
      groupName: 'Production',
      environment: 'production',
    });
    expect(res[1]).toMatchObject({
      dialect: 'postgres',
      host: 'pg.local',
      port: 5432,
      database: 'analytics',
      username: 'postgres',
      environment: 'dev',
    });
    expect(res[2]).toMatchObject({
      dialect: 'sqlite',
      sqlitePath: 'D:\\data\\cache.sqlite',
    });
  });

  it('parses VS Code / DBX JSON, Navicat .ncx XML, Connection URLs, and ADO.NET strings', () => {
    const vsCodeJson = JSON.stringify({
      'mssql.connections': [
        {
          profileName: 'Staging MSSQL',
          server: '192.168.1.10',
          database: 'staging_db',
          user: 'devuser',
          authenticationType: 'SqlLogin',
          encrypt: true,
        },
      ],
    });
    const vsRes = parseExternalConnections(vsCodeJson);
    expect(vsRes).toHaveLength(1);
    expect(vsRes[0]).toMatchObject({
      sourceTool: 'VS Code MSSQL',
      name: 'Staging MSSQL',
      dialect: 'mssql',
      host: '192.168.1.10',
      database: 'staging_db',
      username: 'devuser',
      ssl: true,
    });

    const ncxXml = `<Connections>
      <Connection ConnectionName="Shop MySQL" ConnType="MYSQL" Host="127.0.0.1" Port="3306" Database="shop" UserName="root" UseSSL="1" />
    </Connections>`;
    const ncxRes = parseExternalConnections(ncxXml);
    expect(ncxRes).toHaveLength(1);
    expect(ncxRes[0]).toMatchObject({
      sourceTool: 'Navicat (.ncx)',
      name: 'Shop MySQL',
      dialect: 'mysql',
      port: 3306,
      database: 'shop',
      username: 'root',
      ssl: true,
    });

    const linesRes = parseExternalConnections(
      [
        'postgresql://alice:pw@db.internal:5433/app?sslmode=require',
        'Server=10.1.2.3,1433;Database=erp;User Id=sa;Password=pass;Encrypt=True;',
      ].join('\n')
    );
    expect(linesRes).toHaveLength(2);
    expect(linesRes[0]).toMatchObject({
      dialect: 'postgres',
      host: 'db.internal',
      port: 5433,
      database: 'app',
      username: 'alice',
      ssl: true,
    });
    expect(linesRes[1]).toMatchObject({
      dialect: 'mssql',
      host: '10.1.2.3',
      port: 1433,
      database: 'erp',
      username: 'sa',
      ssl: true,
    });
  });
});
