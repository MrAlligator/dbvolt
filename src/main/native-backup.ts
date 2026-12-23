import { spawn } from 'node:child_process';
import { buildNativeBackupPlan } from '../shared/db-backup';
import type { NativeBackupRequest, NativeBackupResult } from '../shared/types';
import type { SessionManager } from './db/session-manager';
import type { ConfigStore } from './store/config-store';

export async function executeNativeBackup(opts: {
  store: ConfigStore;
  sessions: SessionManager;
  req: NativeBackupRequest;
  onLog?: (line: string) => void;
}): Promise<NativeBackupResult> {
  const { store, sessions, req, onLog } = opts;
  const started = performance.now();

  const outputPath = req.outputPath.trim();
  if (!outputPath) {
    throw new Error('Target backup output path is required.');
  }

  const { profile, password } = store.getConnectionWithSecret(req.connectionId);
  const plan = buildNativeBackupPlan({
    profile,
    password,
    database: req.database,
    outputPath,
    format: req.format,
    compression: req.compression,
    customCliPath: req.customCliPath,
  });

  if (plan.kind === 'sql' && plan.sql) {
    onLog?.(`> Executing SQL backup:\n${plan.sql}`);
    const tabId = `native-backup-${profile.id}`;
    try {
      const res = await sessions.executeTabQuery({
        tabId,
        connectionId: profile.id,
        database: req.database,
        sql: plan.sql,
        rowLimit: null,
      }, { allowOnReadOnly: true });
      for (const msg of res.messages) {
        onLog?.(msg.text);
      }
      const errMsg = res.messages.find((m) => m.level === 'error')?.text;
      const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
      if (errMsg) {
        return {
          ok: false,
          outputPath,
          elapsedMs,
          commandPreview: plan.commandPreview,
          message: errMsg,
        };
      }
      return {
        ok: true,
        outputPath,
        elapsedMs,
        commandPreview: plan.commandPreview,
        message: `Backup completed successfully -> ${outputPath}`,
      };
    } finally {
      await sessions.closeTabSession(tabId).catch(() => undefined);
    }
  }

  if (!plan.executable || !plan.args) {
    throw new Error(`Unsupported native backup dialect: ${profile.dialect}`);
  }

  onLog?.(`> ${plan.commandPreview}`);

  return await new Promise<NativeBackupResult>((resolve) => {
    const child = spawn(plan.executable!, plan.args!, {
      env: { ...process.env, ...(plan.env ?? {}) },
      shell: false,
      windowsHide: true,
    });

    let stderrText = '';
    const emitLines = (chunk: Buffer, isErr = false): void => {
      const text = chunk.toString('utf8');
      if (isErr) stderrText += text;
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trimEnd();
        if (trimmed) onLog?.(trimmed);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => emitLines(chunk, false));
    child.stderr?.on('data', (chunk: Buffer) => emitLines(chunk, true));

    child.on('error', (err: NodeJS.ErrnoException) => {
      const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
      const hint =
        err.code === 'ENOENT'
          ? `Executable "${plan.executable}" not found in PATH. Install client tools or specify its full path.`
          : err.message;
      onLog?.(`[ERROR] ${hint}`);
      resolve({
        ok: false,
        outputPath,
        elapsedMs,
        commandPreview: plan.commandPreview,
        message: hint,
      });
    });

    child.on('close', (code) => {
      const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
      if (code === 0) {
        resolve({
          ok: true,
          outputPath,
          elapsedMs,
          commandPreview: plan.commandPreview,
          message: `Native backup completed (${elapsedMs} ms) -> ${outputPath}`,
        });
      } else {
        resolve({
          ok: false,
          outputPath,
          elapsedMs,
          commandPreview: plan.commandPreview,
          message: stderrText.trim() || `${plan.executable} exited with code ${code ?? 'unknown'}`,
        });
      }
    });
  });
}
