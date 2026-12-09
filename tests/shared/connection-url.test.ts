import { describe, expect, it } from 'vitest';
import {
  buildConnectionUrl,
  parseConnectionUrl,
} from '../../src/shared/connection-url';

describe('connection-url helpers', () => {
  it('generates clean password-masked connection URLs matching dialect conventions', () => {
    expect(
      buildConnectionUrl({
        dialect: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        username: 'root',
        database: '',
      })
    ).toBe('mysql://root@127.0.0.1:3306');

    expect(
      buildConnectionUrl({
        dialect: 'postgres',
        host: 'db.local',
        port: 5432,
        username: 'app_user',
        database: 'analytics',
        ssl: true,
      })
    ).toBe('postgresql://app_user@db.local:5432/analytics?sslmode=require');

    expect(
      buildConnectionUrl({
        dialect: 'mssql',
        host: 'localhost',
        port: 1433,
        database: 'Sales',
        authType: 'windows',
      })
    ).toBe('mssql://localhost:1433/Sales?trusted_connection=true');

    expect(
      buildConnectionUrl({
        dialect: 'sqlite',
        sqlitePath: 'D:/data/local.sqlite',
      })
    ).toBe('sqlite://D:/data/local.sqlite');
  });

  it('parses pasted MySQL, PostgreSQL, MSSQL, and SQLite URLs into form fields', () => {
    expect(parseConnectionUrl('mysql://admin:s3cr3t@10.0.0.5:3307/shop_db?ssl=true')).toEqual({
      dialect: 'mysql',
      host: '10.0.0.5',
      port: 3307,
      username: 'admin',
      password: 's3cr3t',
      database: 'shop_db',
      ssl: true,
    });

    expect(parseConnectionUrl('postgres://pguser:pw@localhost:5433/core')).toEqual({
      dialect: 'postgres',
      host: 'localhost',
      port: 5433,
      username: 'pguser',
      password: 'pw',
      database: 'core',
      ssl: false,
    });

    expect(parseConnectionUrl('sqlserver://sa:Pass%21@192.168.1.9:1433/ERP')).toEqual({
      dialect: 'mssql',
      host: '192.168.1.9',
      port: 1433,
      username: 'sa',
      password: 'Pass!',
      database: 'ERP',
      ssl: false,
    });

    expect(parseConnectionUrl('sqlite://D:/projects/app.db')).toEqual({
      dialect: 'sqlite',
      sqlitePath: 'D:/projects/app.db',
      database: 'main',
    });
  });
});
