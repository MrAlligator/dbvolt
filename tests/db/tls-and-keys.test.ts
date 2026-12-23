import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { MongoDbDriver } from '../../src/main/db/mongodb-driver';
import { OracleDriver } from '../../src/main/db/oracle-driver';
import { ConfigStore } from '../../src/main/store/config-store';
import type { AiSettingsInput } from '../../src/shared/ai-assistant';
import type { ConnectionProfile } from '../../src/shared/types';
import { TEST_TLS_CERT, TEST_TLS_KEY } from './tls-fixture';

const profile = (extra: Partial<ConnectionProfile>): ConnectionProfile => ({
  id: 'c1',
  name: 'Test',
  dialect: 'mongodb',
  host: 'localhost',
  database: 'shop',
  readOnly: false,
  ssl: true,
  hasPassword: false,
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

/** Resolves true once a client completes a TLS handshake and sends data, false if it never does. */
async function reachesServer(connect: (port: number) => Promise<unknown>): Promise<boolean> {
  let server: Server | undefined;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      server = createServer({ cert: TEST_TLS_CERT, key: TEST_TLS_KEY }, (socket) => {
        socket.on('error', () => undefined);
        socket.once('data', () => {
          resolve(true);
          socket.destroy();
        });
      });
      server.on('tlsClientError', () => resolve(false));
      server.on('error', reject);
      server.listen(0, () => {
        void connect((server!.address() as AddressInfo).port).catch(() => undefined);
      });
      setTimeout(() => resolve(false), 4000);
    });
  } finally {
    server?.close();
  }
}

describe('SSL/TLS option', () => {
  const drivers: MongoDbDriver[] = [];
  afterEach(async () => {
    await Promise.all(drivers.splice(0).map((d) => d.closePool()));
  });
  const mongo = (extra: Partial<ConnectionProfile>) => (port: number) => {
    const d = new MongoDbDriver(profile({ ...extra, port }));
    drivers.push(d);
    return d.testConnection();
  };

  it('encrypts MongoDB and checks the certificate', async () => {
    await expect(reachesServer(mongo({ sslCaCert: TEST_TLS_CERT }))).resolves.toBe(true);
    await expect(reachesServer(mongo({ sslRejectUnauthorized: false }))).resolves.toBe(true);
    await expect(reachesServer(mongo({}))).resolves.toBe(false);
  }, 15000);

  it('encrypts Oracle and checks the certificate', async () => {
    const oracle = (extra: Partial<ConnectionProfile>) => (port: number) =>
      new OracleDriver(profile({ dialect: 'oracle', ...extra, port }), 'pw').testConnection();
    const wallet = `${TEST_TLS_CERT}\n${TEST_TLS_KEY}`;
    await expect(reachesServer(oracle({ sslCaCert: wallet }))).resolves.toBe(true);
    await expect(reachesServer(oracle({}))).resolves.toBe(false);
    await expect(oracle({ sslCaCert: TEST_TLS_CERT })(1)).rejects.toThrow(/wallet/);
  }, 15000);
});

describe('saved AI key', () => {
  it('is dropped when the provider or its address changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbvolt-key-'));
    const store = new ConfigStore(join(dir, 'config.sqlite'), { encrypt: (s) => s, decrypt: (s) => s });
    const base: AiSettingsInput = {
      configName: 'Default',
      provider: 'openai',
      model: 'm',
      baseUrl: 'https://api.openai.com/v1',
      includeSchemaContext: false,
      keepExistingApiKey: true,
    };
    const key = (): string | undefined => store.getAiSettingsWithSecret().apiKey;
    try {
      store.saveAiSettings({ ...base, apiKey: 'secret' });
      store.saveAiSettings({ ...base, model: 'other', baseUrl: 'https://api.openai.com/v2' });
      expect(key()).toBe('secret');

      store.saveAiSettings({ ...base, baseUrl: 'https://proxy.example/v1' });
      expect(key()).toBeUndefined();

      store.saveAiSettings({ ...base, apiKey: 'secret' });
      store.saveAiSettings({ ...base, provider: 'gemini' });
      expect(key()).toBeUndefined();
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
