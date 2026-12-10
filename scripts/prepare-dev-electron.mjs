import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

export function prepareDevElectronBinary(options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return undefined;
  }

  const rootDir = options.rootDir ?? ROOT_DIR;
  const distDir = join(rootDir, 'node_modules', 'electron', 'dist');
  const sourceExe = join(distDir, 'electron.exe');
  const targetExe = join(distDir, 'DBVolt.exe');
  const stampPath = join(distDir, '.dbvolt-exe-stamp.json');
  const iconIco = join(rootDir, 'resources', 'icon.ico');
  const rceditExe = join(rootDir, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe');

  if (!existsSync(sourceExe) || !existsSync(iconIco) || !existsSync(rceditExe)) {
    return existsSync(targetExe) ? targetExe : undefined;
  }

  const srcStat = statSync(sourceExe);
  const icoStat = statSync(iconIco);
  const expectedStamp = {
    version: 2,
    electronSize: srcStat.size,
    iconSize: icoStat.size,
    iconMtimeMs: Math.trunc(icoStat.mtimeMs),
  };

  if (existsSync(targetExe) && existsSync(stampPath)) {
    try {
      const current = JSON.parse(readFileSync(stampPath, 'utf8'));
      if (
        current.version === expectedStamp.version &&
        current.electronSize === expectedStamp.electronSize &&
        current.iconSize === expectedStamp.iconSize &&
        current.iconMtimeMs === expectedStamp.iconMtimeMs
      ) {
        return targetExe;
      }
    } catch {
      // Rebuild branded dev binary when stamp is unreadable
    }
  }

  try {
    copyFileSync(sourceExe, targetExe);
  } catch (err) {
    // If DBVolt.exe is already running in another terminal, keep using it
    if (existsSync(targetExe)) {
      return targetExe;
    }
    throw err;
  }

  const res = spawnSync(
    rceditExe,
    [
      targetExe,
      '--set-icon',
      iconIco,
      '--set-version-string',
      'ProductName',
      'DBVolt',
      '--set-version-string',
      'FileDescription',
      'DBVolt',
      '--set-version-string',
      'InternalName',
      'DBVolt.exe',
      '--set-version-string',
      'OriginalFilename',
      'DBVolt.exe',
      '--set-version-string',
      'CompanyName',
      'DBVolt Studio',
    ],
    { stdio: 'pipe', windowsHide: true }
  );

  if (res.status !== 0) {
    const stderr = res.stderr ? res.stderr.toString('utf8').trim() : '';
    throw new Error(`rcedit failed with exit code ${String(res.status)}: ${stderr}`);
  }

  writeFileSync(stampPath, JSON.stringify(expectedStamp, null, 2), 'utf8');
  return targetExe;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const exe = prepareDevElectronBinary();
  if (exe) {
    console.log(`Prepared branded dev binary: ${exe}`);
  }
}
