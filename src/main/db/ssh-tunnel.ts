import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import type { ConnectionProfile } from '../../shared/types';

export interface ActiveSshTunnel {
  localPort: number;
  /** False once the ssh process has ended, for example after the network dropped. */
  isAlive(): boolean;
  close(): Promise<void>;
}

export function buildSshCommandArgs(opts: {
  localPort: number;
  targetHost: string;
  targetPort: number;
  sshHost: string;
  sshPort?: number;
  sshUsername?: string;
  sshKeyPath?: string;
}): string[] {
  const args: string[] = [
    '-N',
    '-L',
    `127.0.0.1:${opts.localPort}:${opts.targetHost}:${opts.targetPort}`,
    '-p',
    String(opts.sshPort || 22),
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=12',
    // Without these ssh can hang on a dead link for hours instead of exiting
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
  ];
  if (opts.sshKeyPath?.trim()) {
    args.push('-i', opts.sshKeyPath.trim());
  }
  const dest = opts.sshUsername?.trim()
    ? `${opts.sshUsername.trim()}@${opts.sshHost.trim()}`
    : opts.sshHost.trim();
  args.push(dest);
  return args;
}

function reserveEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate local tunnel port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function waitForLocalPort(port: number, proc: ChildProcess, stderrChunks: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timeoutMs = 15000;
    let settled = false;

    const onExit = (code: number | null): void => {
      if (settled) return;
      settled = true;
      const errText = stderrChunks.join('').trim();
      reject(
        new Error(
          errText || `SSH tunnel exited early (code ${code ?? 'unknown'}). Ensure OpenSSH key auth is configured.`
        )
      );
    };

    proc.once('exit', onExit);
    proc.once('error', (err) => {
      if (settled) return;
      settled = true;
      reject(new Error(`Failed to launch ssh binary: ${err.message}`));
    });

    const probe = (): void => {
      if (settled) return;
      const sock = net.connect({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.destroy();
        if (!settled) {
          settled = true;
          proc.removeListener('exit', onExit);
          resolve();
        }
      });
      sock.once('error', () => {
        sock.destroy();
        if (settled) return;
        if (Date.now() - started > timeoutMs) {
          settled = true;
          proc.removeListener('exit', onExit);
          try {
            proc.kill();
          } catch {
            // ignore
          }
          const errText = stderrChunks.join('').trim();
          reject(new Error(errText || 'Timed out waiting for SSH tunnel port to open.'));
          return;
        }
        setTimeout(probe, 150);
      });
    };

    probe();
  });
}

function getDefaultPort(dialect: ConnectionProfile['dialect']): number {
  switch (dialect) {
    case 'mssql':
      return 1433;
    case 'postgres':
      return 5432;
    case 'mysql':
      return 3306;
    case 'oracle':
      return 1521;
    case 'clickhouse':
      return 8123;
    case 'mongodb':
      return 27017;
    default:
      return 0;
  }
}

/** Opens a local TCP port-forwarding SSH tunnel using system OpenSSH. */
export async function openSshTunnel(profile: ConnectionProfile): Promise<ActiveSshTunnel> {
  if (!profile.sshEnabled || !profile.sshHost?.trim()) {
    throw new Error('SSH tunnel is enabled but SSH Host is empty.');
  }

  const targetHost = (profile.host || '127.0.0.1').trim();
  const targetPort = profile.port || getDefaultPort(profile.dialect);
  if (!targetPort) {
    throw new Error('Cannot determine target database port for SSH tunnel.');
  }

  const localPort = await reserveEphemeralPort();
  const args = buildSshCommandArgs({
    localPort,
    targetHost,
    targetPort,
    sshHost: profile.sshHost,
    sshPort: profile.sshPort,
    sshUsername: profile.sshUsername,
    sshKeyPath: profile.sshKeyPath,
  });

  const proc = spawn('ssh', args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  const stderrChunks: string[] = [];
  proc.stderr?.on('data', (chunk: Buffer | string) => {
    stderrChunks.push(String(chunk));
  });

  await waitForLocalPort(localPort, proc, stderrChunks);

  const isAlive = (): boolean =>
    proc.exitCode === null && proc.signalCode === null && !proc.killed;

  return {
    localPort,
    isAlive,
    async close(): Promise<void> {
      if (!isAlive()) return;
      proc.kill();
    },
  };
}
