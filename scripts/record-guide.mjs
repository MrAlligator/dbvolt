// Re-records the clips on the user guide page: npm run guide:record [-- clip ...]
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron');
const requested = process.argv.slice(2);
const clips = requested.length > 0 ? requested : ['connect', 'query', 'edit', 'builder', 'backup'];

const electronVite = join(ROOT, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js');
execFileSync(process.execPath, [electronVite, 'build', '--outDir', 'node_modules/.cache/guide-build'], {
  cwd: ROOT,
  stdio: 'ignore',
});

const jobs = clips.flatMap((clip) => ['en', 'id'].map((lang) => ({ clip, lang })));
let failed = false;

async function worker() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const env = { ...process.env, GUIDE_CLIP: job.clip, GUIDE_LANG: job.lang };
    delete env.ELECTRON_RUN_AS_NODE;
    await new Promise((done) => {
      execFile(electron, [join(ROOT, 'scripts', 'guide-recorder.cjs')], { env }, (err, stdout, stderr) => {
        const lines = `${stdout}\n${stderr}`.split('\n').filter((l) => /^(recorded|failed) /.test(l));
        console.log(lines.join('\n') || `failed ${job.clip}-${job.lang}: no output`);
        if (err) failed = true;
        done();
      });
    });
  }
}

// Three at a time keeps capture smooth on an ordinary laptop
await Promise.all([worker(), worker(), worker()]);

for (const name of readdirSync(tmpdir())) {
  if (/^dbvolt-guide-\w{6}$/.test(name)) rmSync(join(tmpdir(), name), { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
