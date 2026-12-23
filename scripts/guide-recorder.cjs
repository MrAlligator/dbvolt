/**
 * Electron main process that records one guide clip from the real app, with a throwaway profile
 * and a sample SQLite database. Started by record-guide.mjs with GUIDE_CLIP and GUIDE_LANG set.
 */
const { app, BrowserWindow, nativeImage } = require('electron');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'node_modules', '.cache', 'guide-build');
const OUT_DIR = path.join(ROOT, 'docs', 'guide');
const CLIP = process.env.GUIDE_CLIP;
const LANG = process.env.GUIDE_LANG === 'id' ? 'id' : 'en';
const WIDTH = 1200;
const HEIGHT = 750;
const FPS = 10;

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbvolt-guide-'));
// Relative on purpose: the path is visible in the clips, so it must not reveal a user name
const dbPath = 'shop.sqlite';
process.chdir(workDir);

app.setPath('userData', path.join(workDir, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createSampleDatabase() {
  fs.rmSync(dbPath, { force: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, level TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price NUMERIC, stock INTEGER);
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY,
      customer_id INTEGER REFERENCES customers(id),
      product_id INTEGER REFERENCES products(id),
      qty INTEGER, status TEXT, order_date TEXT
    );
    INSERT INTO customers VALUES
      (1,'Toko Melati','Bandung','gold'),(2,'Sinar Jaya','Surabaya','silver'),
      (3,'Kopi Senja','Jakarta','gold'),(4,'Rumah Kain','Solo','basic'),(5,'Bintang Timur','Medan','silver');
    INSERT INTO products VALUES
      (1,'Kopi Arabika 1kg',145000,40),(2,'Teh Melati 500g',38000,120),
      (3,'Gula Aren 1kg',52000,75),(4,'Cangkir Keramik',29000,200);
  `);
  const add = db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)');
  const status = ['paid', 'pending', 'shipped'];
  for (let i = 1; i <= 24; i++) {
    add.run(i, (i % 5) + 1, (i % 4) + 1, (i % 6) + 1, status[i % 3], `2026-11-${String(i).padStart(2, '0')}`);
  }
  db.close();
}

/** Drives the window with real input events and keeps the captured frames. */
class Session {
  constructor(win) {
    this.win = win;
    this.wc = win.webContents;
    this.mouse = { x: WIDTH / 2, y: HEIGHT / 2 };
    this.frames = [];
    this.recording = false;
  }

  js(code) {
    return this.wc.executeJavaScript(code, true);
  }

  async installCursor() {
    await this.js(`(() => {
      document.getElementById('__cursor')?.remove();
      const c = document.createElement('div');
      c.id = '__cursor';
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:22px;height:22px';
      c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-4 7z" fill="#fff" stroke="#111" stroke-width="1.5"/></svg>';
      document.body.appendChild(c);
    })()`);
    await this.placeCursor();
  }

  placeCursor() {
    const { x, y } = this.mouse;
    return this.js(`(() => { const c = document.getElementById('__cursor'); if (c) c.style.transform = 'translate(${x - 4}px, ${y - 2}px)'; })()`);
  }

  /** Finds a visible element by CSS ("css:...") or by its text, label, placeholder or title. */
  async locate(target, nth = 0) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const pos = await this.js(`((target, nth) => {
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        };
        let list;
        if (target.startsWith('css:')) {
          list = [...document.querySelectorAll(target.slice(4))].filter(visible);
        } else {
          const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
          const all = [...document.querySelectorAll('button,a,input,textarea,select,label,span,div,td,th,p,h2,h3,li')].filter(visible);
          const keys = (el) => [norm(el.textContent), el.getAttribute('aria-label'), el.placeholder, el.title];
          list = all.filter((el) => keys(el).some((k) => k === target));
          if (!list.length) list = all.filter((el) => keys(el).some((k) => k && k.startsWith(target)));
          list = list.filter((el) => !list.some((o) => o !== el && el.contains(o)));
        }
        const el = list[nth];
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })(${JSON.stringify(target)}, ${nth})`);
      if (pos) return pos;
      await sleep(150);
    }
    throw new Error(`Element not found: ${target}`);
  }

  async move(to) {
    const from = { ...this.mouse };
    const steps = 9;
    for (let i = 1; i <= steps; i++) {
      const k = 1 - (1 - i / steps) ** 2;
      this.mouse = { x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k) };
      this.wc.sendInputEvent({ type: 'mouseMove', ...this.mouse });
      await this.placeCursor();
      await sleep(45);
    }
  }

  async click(target, { nth = 0, count = 1, button = 'left', dx = 0, dy = 0 } = {}) {
    const p = typeof target === 'string' ? await this.locate(target, nth) : target;
    await this.move({ x: p.x + dx, y: p.y + dy });
    await sleep(180);
    for (let c = 1; c <= count; c++) {
      this.wc.sendInputEvent({ type: 'mouseDown', ...this.mouse, button, clickCount: c });
      this.wc.sendInputEvent({ type: 'mouseUp', ...this.mouse, button, clickCount: c });
    }
    await sleep(450);
  }

  /** Makes the results panel taller so the rows are readable. */
  async growResults() {
    await this.move(await this.locate('css:.cursor-row-resize'));
    this.wc.sendInputEvent({ type: 'mouseDown', ...this.mouse, button: 'left', clickCount: 1 });
    await this.move({ x: this.mouse.x, y: 360 });
    this.wc.sendInputEvent({ type: 'mouseUp', ...this.mouse, button: 'left', clickCount: 1 });
    await sleep(300);
  }

  async type(text, delay = 45) {
    for (const ch of text) {
      if (ch === '\n') await this.key('Enter');
      else this.wc.sendInputEvent({ type: 'char', keyCode: ch });
      await sleep(delay);
    }
  }

  async key(keyCode, modifiers = []) {
    this.wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode === 'Enter') this.wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    this.wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(120);
  }

  /** Sets a <select> the way React expects; the native popup is not part of the page capture. */
  async select(target, value, nth = 0) {
    await this.move(await this.locate(target, nth));
    await sleep(200);
    const ok = await this.js(`((x, y, value) => {
      const el = document.elementFromPoint(x, y)?.closest('select');
      const opt = el && [...el.options].find((o) => o.value === value || o.text.trim().startsWith(value));
      if (!opt) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })(${this.mouse.x}, ${this.mouse.y}, ${JSON.stringify(value)})`);
    if (!ok) throw new Error(`Option not found: ${value}`);
    await sleep(500);
  }

  startRecording() {
    this.frames = [];
    this.recording = true;
    this.loop = (async () => {
      const start = Date.now();
      while (this.recording) {
        const t = Date.now();
        const img = await this.wc.capturePage();
        this.frames.push({ at: t - start, jpeg: img.toJPEG(92) });
        await sleep(Math.max(0, 1000 / FPS - (Date.now() - t)));
      }
    })();
  }

  async stopRecording() {
    await sleep(1600);
    this.recording = false;
    await this.loop;
    return this.frames;
  }
}

/** Encodes frames with Chromium's own MediaRecorder, so no ffmpeg is needed. */
async function encodeVideo(frames, outFile) {
  const framesDir = fs.mkdtempSync(path.join(workDir, 'frames-'));
  frames.forEach((f, i) => fs.writeFileSync(path.join(framesDir, `${i}.jpg`), f.jpeg));
  fs.writeFileSync(path.join(framesDir, 'index.html'), '<canvas></canvas>');
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(framesDir, 'index.html'));
  const base64 = await win.webContents.executeJavaScript(`(async () => {
    const times = ${JSON.stringify(frames.map((f) => f.at))};
    const images = await Promise.all(times.map((_, i) => new Promise((ok, no) => {
      const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = i + '.jpg';
    })));
    const canvas = document.querySelector('canvas');
    canvas.width = images[0].width; canvas.height = images[0].height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(images[0], 0, 0);
    const rec = new MediaRecorder(canvas.captureStream(${FPS}), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 700000 });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => { rec.onstop = r; });
    rec.start();
    const start = performance.now();
    for (let i = 0; i < images.length; i++) {
      const wait = times[i] - (performance.now() - start);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      ctx.drawImage(images[i], 0, 0);
    }
    await new Promise((r) => setTimeout(r, 300));
    rec.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = ''; for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  })()`);
  win.destroy();
  fs.writeFileSync(outFile, Buffer.from(base64, 'base64'));
}

const t = (en, id) => (LANG === 'id' ? id : en);

async function connect(s) {
  await s.click('Toko Demo');
  await s.locate('main');
}

/** Each clip has an unrecorded setup and the recorded steps. */
const CLIPS = {
  connect: {
    noConnection: true,
    async run(s) {
      await s.click(t('New Connection', 'Koneksi Baru'));
      await s.click('css:button[aria-label^="SQLite"], button:has(img[alt="SQLite"])').catch(() => s.click('SQLite'));
      await s.click(t('Connection name', 'Nama koneksi'));
      await s.type('Toko Demo');
      await s.click('D:/data/app.sqlite');
      await s.type('shop.sqlite');
      await s.click(t('Save & Connect', 'Simpan & Hubungkan'));
      await sleep(900);
      await s.click('main');
      await sleep(1200);
    },
  },
  query: {
    async setup(s) {
      await connect(s);
      await s.key('t', ['control']);
      await sleep(700);
    },
    async run(s) {
      await s.click('css:.cm-content');
      // The editor closes the quote itself
      await s.type("SELECT * FROM customers WHERE level = 'gold", 60);
      await s.key('Escape');
      await sleep(500);
      await s.click(t('Run', 'Jalankan'));
      await s.locate('Toko Melati');
      await s.growResults();
      await sleep(1200);
    },
  },
  edit: {
    setup: connect,
    async run(s) {
      await s.click('main');
      await s.click(t('Tables', 'Tabel'));
      await s.click('customers');
      await s.click('Kopi Senja', { count: 2 });
      await s.key('a', ['control']);
      await s.type('Kopi Senja Pagi');
      await s.key('Enter');
      await sleep(500);
      await s.click(t('Preview & Apply', 'Pratinjau & Simpan'));
      await sleep(1800);
      await s.click(t('Execute Changes', 'Jalankan Perubahan'));
      await sleep(1500);
    },
  },
  builder: {
    async setup(s) {
      await connect(s);
      await s.key('t', ['control']);
      await sleep(600);
    },
    async run(s) {
      await s.key('p', ['control']);
      await sleep(400);
      await s.click('Visual Query Builder');
      await s.click('main.orders');
      await s.click('UPDATE');
      await s.click(t('Add SET Field', 'Tambah Kolom SET'));
      await s.select('css:select', 'status', 3);
      await s.select('css:select', 'literal', 4);
      await s.click('Value or NULL');
      await s.type('paid');
      await s.click('WHERE (0)');
      await s.click('Add Filter');
      await s.select('css:select', 'o.status', 3);
      await s.click('css:input[placeholder^="Value"], input[placeholder^="value"]');
      await s.type('pending');
      await sleep(900);
      await s.click('Preview Impact (SELECT)');
      await sleep(700);
      await s.click(t('Run', 'Jalankan'));
      await s.locate('status_new');
      await s.growResults();
      await sleep(1500);
    },
  },
  backup: {
    setup: connect,
    async run(s) {
      await s.key('p', ['control']);
      await sleep(400);
      await s.click('Backup / SQL Dump & Restore');
      await sleep(900);
      await s.click(t('Generate SQL Dump', 'Buat SQL Dump'));
      await sleep(1500);
      await s.move(await s.locate('Download .sql'));
      await sleep(900);
    },
  },
};

async function record(win) {
  const clip = CLIPS[CLIP];
  if (!clip) throw new Error(`Unknown clip: ${CLIP}`);
  const s = new Session(win);
  const connection = { name: 'Toko Demo', dialect: 'sqlite', database: 'main', sqlitePath: dbPath };
  await s.js(`localStorage.setItem('dbvolt:ui-preferences', JSON.stringify({ language: '${LANG}' }))`);
  if (!clip.noConnection) await s.js(`window.dbvolt.connections.save(${JSON.stringify(connection)})`);
  win.webContents.reload();
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  await sleep(1200);
  await s.installCursor();
  await clip.setup?.(s);

  s.startRecording();
  await sleep(600);
  try {
    await clip.run(s);
  } catch (err) {
    fs.writeFileSync(path.join(os.tmpdir(), `dbvolt-guide-${CLIP}-${LANG}-failed.png`), (await s.wc.capturePage()).toPNG());
    throw err;
  }
  const frames = await s.stopRecording();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const base = path.join(OUT_DIR, `${CLIP}-${LANG}`);
  const last = nativeImage.createFromBuffer(frames[frames.length - 1].jpeg);
  fs.writeFileSync(`${base}.jpg`, last.toJPEG(75));
  await encodeVideo(frames, `${base}.webm`);
  console.log(`recorded ${CLIP}-${LANG}: ${(frames[frames.length - 1].at / 1000).toFixed(1)}s, ${Math.round(fs.statSync(`${base}.webm`).size / 1024)} KB`);
}

function finish(err) {
  if (err) console.error(`failed ${CLIP}-${LANG}: ${err.message}`);
  app.exit(err ? 1 : 0);
}
setTimeout(() => finish(new Error('timed out')), 90_000);

let mainWindow = null;
app.on('browser-window-created', (_event, win) => {
  if (mainWindow) return;
  mainWindow = win;
  win.setPosition(-3000, 0); // Off screen, so it does not get in the way while recording
  win.setContentSize(WIDTH, HEIGHT);
  win.webContents.once('did-finish-load', () => record(win).then(() => finish(), finish));
});

createSampleDatabase();
require(path.join(BUILD_DIR, 'main', 'index.js'));
