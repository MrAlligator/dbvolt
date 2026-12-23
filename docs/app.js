(() => {
  const I18N = {
    en: {
      navDatabases: 'Databases',
      navFeatures: 'Features',
      navDownload: 'Download',
      navReleases: 'Releases',
      navGuide: 'Guide',
      heroBadgeText: 'Open Source · Windows, macOS & Linux',
      heroTitle: 'The Fast, Lightweight SQL Studio Built for Daily Database Work',
      heroSubtitle:
        'Connect to SQL Server, PostgreSQL, MySQL, and SQLite in one clean workspace. Edit rows inline, filter per column, visualize JOINs, and write queries faster with an AI SQL assistant.',
      allDownloadsBtn: 'All Installers',
      heroMeta: 'Free & MIT Licensed · Auto-updates built in',
      dbEyebrow: 'MULTI-ENGINE SUPPORT',
      dbTitle: 'One Studio for All Your Databases',
      dbMssqlDesc: 'Streaming row-limit execution, Windows Auth, Linked Servers, and Showplan XML.',
      dbPgDesc: 'Fast schema introspection, SSH tunneling, SSL certs, and transaction tracking.',
      dbMysqlDesc: 'Multi-statement batches, streaming early-stop, and instant table DDL scripting.',
      dbSqliteDesc: 'Zero-config local database browsing, 64-bit integer precision, and BLOB previews.',
      featEyebrow: 'BUILT FOR PRODUCTIVITY',
      featTitle: 'Everything You Need, Without the Bloat',
      f1Title: 'Inline Grid Editing',
      f1Desc: 'Edit cells, insert rows, or stage deletes directly in the result grid and preview exact SQL before committing.',
      f2Title: 'Per-Column Filter & Checklist',
      f2Desc: 'Filter wide tables using quick operators (=, !=, >, <) or pick unique values with row counts from column headers.',
      f3Title: 'Visual JOIN & ER Diagrams',
      f3Desc: 'Turn any SQL query or table relationship into an interactive diagram to understand complex schemas at a glance.',
      f4Title: 'AI SQL Assistant',
      f4Desc: 'Generate, explain, and optimize SQL with schema-aware context (@table / @db) using your own API key or local LLM.',
      f5Title: 'Schema Diff & Data Transfer',
      f5Desc: 'Compare database schemas, transfer data across connections, and export results to CSV, JSON, Excel, or SQL.',
      f6Title: 'Fast & Responsive',
      f6Desc: 'Virtualized result grid, streaming row limits with Load More, custom editor themes, and instant tab state restore.',
      dlWin: 'Download for Windows',
      dlMac: 'Download for macOS',
      dlLinux: 'Download for Linux',
      dlEyebrow: 'GET DBVOLT',
      dlTitle: 'Download for Your Platform',
      dlWinMeta: 'Windows 10 / 11 · NSIS Installer (x64 & x86)',
      dlWinBtn: 'Download .exe',
      dlMacMeta: 'Apple Silicon (arm64) & Intel (x64) · DMG',
      dlMacBtn: 'Download .dmg',
      dlLinuxMeta: 'x64 · AppImage & Debian (.deb)',
    },
    id: {
      navDatabases: 'Database',
      navFeatures: 'Fitur',
      navDownload: 'Unduh',
      navReleases: 'Rilis',
      navGuide: 'Panduan',
      heroBadgeText: 'Open Source · Windows, macOS & Linux',
      heroTitle: 'SQL Studio Cepat dan Ringan untuk Pekerjaan Database Harian',
      heroSubtitle:
        'Terhubung ke SQL Server, PostgreSQL, MySQL, dan SQLite dalam satu ruang kerja rapi. Edit baris langsung, filter per kolom, visualisasi JOIN, dan tulis query lebih cepat dengan asisten SQL AI.',
      allDownloadsBtn: 'Semua Installer',
      heroMeta: 'Gratis & Lisensi MIT · Dukungan Auto-Update',
      dbEyebrow: 'DUKUNGAN MULTI-DATABASE',
      dbTitle: 'Satu Studio untuk Semua Database Anda',
      dbMssqlDesc: 'Eksekusi streaming dengan row-limit, Windows Auth, Linked Server, dan Showplan XML.',
      dbPgDesc: 'Introspeksi skema cepat, SSH tunnel, sertifikat SSL, dan pelacakan transaksi.',
      dbMysqlDesc: 'Eksekusi multi-statement, streaming early-stop, dan scripting DDL tabel instan.',
      dbSqliteDesc: 'Buka database lokal tanpa konfigurasi, presisi integer 64-bit, dan preview BLOB.',
      featEyebrow: 'DIRANCANG UNTUK PRODUKTIVITAS',
      featTitle: 'Semua yang Anda Butuhkan, Tanpa Berat',
      f1Title: 'Edit Data Langsung di Grid',
      f1Desc: 'Ubah sel, tambah baris, atau hapus data langsung di tabel hasil dan tinjau SQL-nya sebelum dijalankan.',
      f2Title: 'Filter & Checklist per Kolom',
      f2Desc: 'Saring tabel lebar dengan operator cepat (=, !=, >, <) atau pilih nilai unik beserta jumlahnya di header kolom.',
      f3Title: 'Diagram JOIN & ER Visual',
      f3Desc: 'Ubah query SQL atau relasi tabel menjadi diagram interaktif untuk memahami skema kompleks dengan cepat.',
      f4Title: 'Asisten SQL AI',
      f4Desc: 'Buat, jelaskan, dan optimasi query SQL dengan konteks skema (@table / @db) memakai API key sendiri atau LLM lokal.',
      f5Title: 'Schema Diff & Transfer Data',
      f5Desc: 'Bandingkan skema database, transfer data antar koneksi, dan ekspor hasil ke CSV, JSON, Excel, atau SQL.',
      f6Title: 'Cepat & Responsif',
      f6Desc: 'Grid hasil tervirtualisasi, streaming row limit dengan Load More, tema editor kustom, dan simpan posisi tab.',
      dlWin: 'Unduh untuk Windows',
      dlMac: 'Unduh untuk macOS',
      dlLinux: 'Unduh untuk Linux',
      dlEyebrow: 'UNDUH DBVOLT',
      dlTitle: 'Unduh Sesuai Platform Anda',
      dlWinMeta: 'Windows 10 / 11 · Installer NSIS (x64 & x86)',
      dlWinBtn: 'Unduh .exe',
      dlMacMeta: 'Apple Silicon (arm64) & Intel (x64) · DMG',
      dlMacBtn: 'Unduh .dmg',
      dlLinuxMeta: 'x64 · AppImage & Debian (.deb)',
    },
  };

  function detectOs() {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('mac')) return 'mac';
    if (ua.includes('linux')) return 'linux';
    return 'win';
  }

  let currentLang = localStorage.getItem('dbvolt-web-lang') === 'id' ? 'id' : 'en';
  const os = detectOs();

  function applyLanguage(lang) {
    currentLang = lang;
    localStorage.setItem('dbvolt-web-lang', lang);
    document.documentElement.lang = lang;
    const dict = I18N[lang];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key && dict[key]) {
        el.textContent = dict[key];
      }
    });
    const dlLabel = document.getElementById('primary-download-label');
    if (dlLabel) {
      dlLabel.textContent =
        os === 'mac' ? dict.dlMac : os === 'linux' ? dict.dlLinux : dict.dlWin;
    }
  }

  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    applyLanguage(currentLang === 'en' ? 'id' : 'en');
  });

  applyLanguage(currentLang);

  // Fetch latest GitHub Release for version badge and direct OS installer URL
  fetch('https://api.github.com/repos/MrAlligator/dbvolt/releases/latest')
    .then((res) => (res.ok ? res.json() : null))
    .then((release) => {
      if (!release || !release.tag_name) return;
      const badge = document.getElementById('release-version');
      if (badge) badge.textContent = release.tag_name;

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const winAsset = assets.find((a) => {
        const name = String(a.name || '').toLowerCase();
        return name.endsWith('.exe') && name.includes('x64');
      }) || assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));
      const macAsset = assets.find((a) => String(a.name || '').toLowerCase().endsWith('.dmg'));
      const appImageAsset = assets.find((a) =>
        String(a.name || '').toLowerCase().endsWith('.appimage')
      );
      const debAsset = assets.find((a) => String(a.name || '').toLowerCase().endsWith('.deb'));

      const primaryMatch = os === 'win' ? winAsset : os === 'mac' ? macAsset : appImageAsset || debAsset;
      const btn = document.getElementById('primary-download-btn');
      if (btn && primaryMatch?.browser_download_url) {
        btn.setAttribute('href', primaryMatch.browser_download_url);
      }

      if (winAsset?.browser_download_url) {
        document.getElementById('dl-win-btn')?.setAttribute('href', winAsset.browser_download_url);
      }
      if (macAsset?.browser_download_url) {
        document.getElementById('dl-mac-btn')?.setAttribute('href', macAsset.browser_download_url);
      }
      if (appImageAsset?.browser_download_url) {
        document
          .getElementById('dl-linux-appimage-btn')
          ?.setAttribute('href', appImageAsset.browser_download_url);
      }
      if (debAsset?.browser_download_url) {
        document
          .getElementById('dl-linux-deb-btn')
          ?.setAttribute('href', debAsset.browser_download_url);
      }
    })
    .catch(() => undefined);
})();

// Auto-update Release Highlights from GitHub Releases API (with static fallback)
(function loadLatestReleases() {
  const grid = document.getElementById('changelog-grid');
  const verBadge = document.getElementById('release-version');
  if (!grid) return;

  fetch('https://api.github.com/repos/MrAlligator/dbvolt/releases?per_page=3')
    .then((res) => (res.ok ? res.json() : null))
    .then((releases) => {
      if (!Array.isArray(releases) || releases.length === 0) return;
      if (verBadge && releases[0].tag_name) {
        verBadge.textContent = releases[0].tag_name;
      }

      grid.innerHTML = '';
      releases.slice(0, 3).forEach((rel, idx) => {
        const card = document.createElement('article');
        card.className = 'changelog-card';

        const head = document.createElement('div');
        head.className = 'changelog-head';

        const ver = document.createElement('span');
        ver.className = 'changelog-ver';
        ver.textContent = rel.tag_name || rel.name || 'Release';
        head.appendChild(ver);

        if (idx === 0) {
          const tag = document.createElement('span');
          tag.className = 'changelog-tag';
          tag.textContent = 'Latest';
          head.appendChild(tag);
        }

        const ul = document.createElement('ul');
        const lines = String(rel.body || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith('- ') || l.startsWith('* '))
          .map((l) => l.slice(2).replace(/\*\*/g, '').replace(/`/g, ''))
          .slice(0, 3);

        if (lines.length === 0) {
          const li = document.createElement('li');
          li.textContent = rel.name || 'See GitHub Releases for details.';
          ul.appendChild(li);
        } else {
          lines.forEach((txt) => {
            const li = document.createElement('li');
            li.textContent = txt;
            ul.appendChild(li);
          });
        }

        card.append(head, ul);
        grid.appendChild(card);
      });
    })
    .catch(() => {
      // Keep static fallback in index.html
    });
})();
