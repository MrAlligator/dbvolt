import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareDevElectronBinary } from './prepare-dev-electron.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

const subcommand = process.argv[2] || 'dev';
const extraArgs = process.argv.slice(3);

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try {
  const brandedExe = prepareDevElectronBinary({ rootDir: ROOT_DIR });
  if (brandedExe) {
    env.ELECTRON_EXEC_PATH = brandedExe;
  }
} catch (err) {
  console.warn('[DBVolt] Falling back to default electron binary:', err);
}

const electronViteCli = join(ROOT_DIR, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js');

const child = spawn(process.execPath, [electronViteCli, subcommand, ...extraArgs], {
  cwd: ROOT_DIR,
  env,
  stdio: 'inherit',
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) {
      child.kill(sig);
    }
  });
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
