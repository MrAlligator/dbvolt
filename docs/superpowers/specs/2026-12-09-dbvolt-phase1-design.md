# DBVolt — Dokumen Desain Tahap 1 (Core Studio)

## 1. Tujuan & Latar Belakang (Intent & Why)

**DBVolt** adalah aplikasi desktop Windows (`.exe`) untuk manajemen dan *query* database SQL yang ringan, aman, dan modern—dibangun untuk menunjang kerja harian *developer* sekaligus dirilis secara *open-source* di GitHub.

Saat ini, bekerja dengan **SQL Server, MySQL, PostgreSQL, dan SQLite** sering memaksa *developer* berpindah-pindah di antara tiga aplikasi berbeda:
- **DBX:** Cepat, ringan, dan tampilannya bersih—namun karena mengabstraksi 100+ jenis database sekaligus, penanganannya terasa generik (misalnya pemecahan *query* berbasis titik koma `;` yang sering merusak *Stored Procedure* atau blok `TRY...CATCH` T-SQL, serta hasil *multi-query* yang tidak ditampilkan bertumpuk).
- **SSMS:** Sangat andal untuk SQL Server (mendukung *batch* `GO`, transaksi, `SET ARITHABORT ON`, *Windows Authentication*, *Messages/PRINT log*, dan tabel hasil *multi-query* bertumpuk atas-bawah)—namun berat dan hanya mendukung SQL Server.
- **DBeaver:** Unggul untuk eksplorasi data relasional (klik nilai *Foreign Key* untuk langsung melompat/mengintip baris referensi, serta panel vertikal *Record Inspector* untuk tabel berkolom lebar atau JSON)—namun berat karena berjalan di atas Java/JVM.

**DBVolt** menyatukan kekuatan utama ketiganya ke dalam **satu aplikasi desktop Windows** yang fokus khusus pada **4 database relasional utama (SQL Server, MySQL/MariaDB, PostgreSQL, dan SQLite)**, dibangun bertahap supaya setiap rilis rapi, ringan, dan langsung nyaman dipakai kerja.

---

## 2. Peta Jalan Bertahap & Ruang Lingkup Tahap 1

Agar pengerjaan terukur dan cepat menghasilkan aplikasi yang siap dipakai, pembangunan DBVolt dibagi menjadi **3 tahap**. Dokumen ini menetapkan spesifikasi penuh untuk **Tahap 1**.

### Ruang Lingkup Tahap 1 (Goals)
1. **Aplikasi Desktop Murni & Aman (Zero Local Port):**
   - Berjalan murni sebagai jendela aplikasi desktop Windows berbasis Electron IPC tertutup (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
   - Tidak membuka *port* HTTP/WebSocket lokal sama sekali.
2. **Manajemen Koneksi & Enkripsi Windows DPAPI:**
   - Tambah, ubah, uji koneksi (*Test Connection*), duplikasi, dan hapus profil koneksi untuk **SQL Server** (*SQL Login* & *Integrated Windows Authentication*), **MySQL/MariaDB**, **PostgreSQL**, dan **SQLite** (pemilih file `.db`/`.sqlite` lokal).
   - Seluruh *password* dienkripsi menggunakan **Windows DPAPI (`electron.safeStorage`)** sebelum disimpan ke penyimpanan konfigurasi lokal.
3. **Unified Object Explorer (Sidebar Kiri):**
   - Navigasi pohon: *Koneksi → Database → Schema (mis. `dbo`, `public`) → Tables (lengkap dengan daftar kolom, tipe data, indikator PK/FK), Views, Stored Procedures, dan Functions*.
   - Menu klik kanan cepat:
     - **Select Top 1000 Rows** (otomatis menyesuaikan dialek `SELECT TOP 1000` atau `LIMIT 1000`).
     - **Script as CREATE / INSERT / SELECT** (membuka *tab editor* baru berisi struktur DDL tabel atau isi definisi *View / Stored Procedure / Function* untuk dilihat maupun diedit ulang).
4. **SQL Editor Pintar & Eksekusi Batch Bergaya SSMS:**
   - Editor *multi-tab* berbasis **CodeMirror 6** dengan *schema-aware autocomplete* (nama skema, tabel, kolom, dan kata kunci SQL).
   - Mendukung eksekusi seluruh isi *tab* atau **hanya teks yang sedang diblok/diseleksi** (`F5` atau `Ctrl+Enter`), serta tombol **Cancel Query** untuk menghentikan *query* berat yang sedang berjalan.
   - Mendukung buka/simpan file `.sql` lokal (`Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`) serta **pemulihan draf tab otomatis** saat aplikasi ditutup dan dibuka kembali *(Keputusan Arsitek)*.
   - **Pemecah Batch Sadar-Dialek (Tanpa Salah Potong `;`):**
     - **SQL Server:** Memecah *batch* hanya pada baris `GO` yang berdiri sendiri di luar komentar/teks kutip (mendukung pula `GO <angka>`), dengan opsi `SET ARITHABORT ON` aktif secara bawaan agar `DECLARE @var`, `BEGIN TRY...CATCH`, transaksi, dan `CREATE OR ALTER PROCEDURE` berjalan persis seperti di SSMS.
     - **PostgreSQL, MySQL, SQLite:** Menjaga keutuhan blok prosedural (`$$...$$` pada PostgreSQL serta blok `BEGIN...END`) dan mendukung *multi-statement script*.
5. **Stacked Multi-Result Grids & Tab Messages (Gaya SSMS):**
   - Jika satu eksekusi menghasilkan lebih dari satu tabel hasil (misalnya memblok 3 *query* `SELECT` sekaligus atau menjalankan *Stored Procedure* multi-output), seluruh tabel ditampilkan **bertumpuk vertikal atas-bawah** dalam satu panel hasil menggunakan *virtual scrolling* (`@tanstack/react-table` + `@tanstack/react-virtual`), lengkap dengan tombol salin/ekspor cepat ke **CSV / JSON** di tiap tabel hasil.
   - Tab **Messages** khusus untuk menampilkan jumlah baris terpengaruh, durasi eksekusi (ms), pesan server (`PRINT` di SQL Server, `RAISE NOTICE` di PostgreSQL), serta pesan *error* beserta nomor barisnya.
6. **Eksplorasi Data Relasional (Gaya DBeaver):**
   - **Record / Value Inspector (Panel Samping Kanan):** Klik baris mana pun di tabel hasil untuk melihat seluruh kolomnya secara vertikal (`Nama Kolom | Tipe | Nilai`), lengkap dengan pemformat otomatis (*pretty-print*) untuk data JSON atau teks panjang.
   - **Foreign Key Quick Jump:** Kolom yang terdeteksi sebagai *Foreign Key* memiliki ikon lompat (`↗`) pada nilainya; saat diklik, DBVolt langsung menampilkan *pop-up peek* (atau buka di *tab* baru) berisi baris referensi dari tabel induknya tanpa perlu menulis `JOIN` manual.

### Di Luar Tahap 1 (Non-Goals — Masuk Tahap Berikutnya)
- **Tahap 2:** Edit nilai sel langsung di tabel (*Inline Cell Editing* dengan pratinjau perubahan `UPDATE`/`INSERT`/`DELETE`), perancang struktur tabel visual (*GUI Create/Alter Table*), dan *wizard* Import/Export massal.
- **Tahap 3:** Kanvas **ER Diagram** visual interaktif, pustaka *Saved Snippets & Riwayat Eksekusi*, Asisten AI SQL / MCP Server, serta pipa rilis otomatis GitHub Actions & *auto-updater*.

### Kondisi Kegagalan yang Harus Dihindari (Anti-Goals)
- Membuka *port* server HTTP/WebSocket lokal (`localhost`) yang bisa diakses dari browser atau proses luar.
- Menyimpan *password* database dalam bentuk teks biasa (*plaintext*) di file konfigurasi.
- Memotong skrip SQL secara naif menggunakan `.split(';')` sehingga merusak *Stored Procedure* atau blok transaksi.
- Membuat tampilan aplikasi membeku (*freeze*) saat merender puluhan ribu baris data atau saat menunggu *query* lambat.

---

## 3. Batasan Teknis (Constraints)

- **Sistem Operasi Target:** Windows 10/11 (64-bit), menghasilkan paket aplikasi Windows (`.exe` installer/portable via `electron-builder`).
- **Runtime:** Node.js v24 (sudah terpasang di lingkungan pengembangan) dan TypeScript 5 (*strict mode*).
- **Kesiapan Open-Source:** Struktur repositori bersih tanpa data kredensial lokal, siap diunggah ke GitHub publik dengan **Lisensi MIT** *(Keputusan Arsitek)*.

---

## 4. Perbandingan Pendekatan Arsitektur

1. **Pendekatan 1 — Electron + Full TypeScript (Node.js Main Process + React UI) *(Dipilih)***
   - *Kelebihan:* Satu bahasa TypeScript dari ujung ke ujung, langsung berjalan di atas Node.js v24 tanpa instalasi *compiler* tambahan, iterasi fitur bertahap sangat cepat, dan ekosistem driver SQL Server (`mssql`/`tedious` + `msnodesqlv8` ODBC) paling matang untuk *Windows Authentication*, *multi-result sets*, pesan `PRINT`, dan T-SQL kompleks.
   - *Kompromi:* Ukuran installer `.exe` sekitar 75–95 MB dan pemakaian RAM ~130–200 MB (lebih besar dari Rust, tetapi tetap jauh lebih ringan dan responsif dibanding DBeaver berbasis Java maupun SSMS).
2. **Pendekatan 2 — Tauri v2 + Rust Backend + React UI**
   - *Kompromi:* Ukuran `.exe` sangat kecil (~15–20 MB) seperti DBX, namun membutuhkan instalasi *toolchain* Rust baru, waktu kompilasi lebih lambat, serta kode *adapter* yang jauh lebih rumit untuk menyamakan tipe data dinamis dan *Windows Auth* SQL Server lintas 4 driver Rust.
3. **Pendekatan 3 — Fork Langsung `t8y2/dbx`**
   - *Kompromi:* Fitur awal langsung tersedia, tetapi mewarisi basis kode besar untuk 100+ database yang menyulitkan perombakan mesin eksekusi *batch* SQL Server dan perawatan jangka panjang.

---

## 5. Desain Arsitektur Teknis

```mermaid
flowchart LR
    subgraph Renderer["React UI (Sandboxed Renderer)"]
        Explorer["Object Explorer"]
        Editor["CodeMirror 6 SQL Editor"]
        Grids["Stacked Virtual Result Grids"]
        Inspector["Record Inspector & FK Peek"]
    end

    Preload["Typed ContextBridge IPC (window.dbvolt)"]

    subgraph Main["Electron Main & Worker Process"]
        Store["Config & Draft Store (config.sqlite + Windows DPAPI)"]
        Lexer["Dialect Batch Lexer (GO / $$ / Blocks)"]
        SessionMgr["Session Manager (Pinned Tab Sessions + Shared Metadata Pool)"]
        Drivers["Driver Adapters (mssql, pg, mysql2, better-sqlite3 Worker)"]
    end

    DBs[("SQL Server / PostgreSQL / MySQL / SQLite")]

    Explorer <--> Preload
    Editor <--> Preload
    Grids <--> Preload
    Inspector <--> Preload
    Preload <--> Store
    Preload <--> Lexer
    Lexer --> SessionMgr
    Store --> SessionMgr
    SessionMgr --> Drivers
    Drivers <--> DBs
```

> [!IMPORTANT]
> **Pemisahan Sesi Query vs Koneksi Metadata *(Keputusan Arsitek)*:** Setiap *tab editor* memiliki **sesi koneksi khusus (pinned session)** selama tab tersebut terbuka—sehingga tabel sementara (`#temp`), perpindahan `USE <database>`, dan transaksi manual (`BEGIN TRAN` ... `COMMIT`/`ROLLBACK`) tetap bertahan antar-eksekusi `F5` persis seperti di SSMS. Sementara itu, *Object Explorer*, *Autocomplete*, dan *Foreign Key Quick Jump* memakai **Shared Metadata Pool** terpisah agar penjelajahan tabel tidak pernah macet saat sebuah tab sedang menjalankan *query* panjang atau menahan transaksi terbuka. Jika pengguna menutup tab yang masih memiliki transaksi belum di-*commit*, aplikasi memberi peringatan konfirmasi dan melakukan *rollback* bersih.

### Detail Komponen Utama
- **Penyimpanan Lokal (`%APPDATA%/DBVolt/config.sqlite`):** Menyimpan daftar profil koneksi (dengan *password* terenkripsi blob via `safeStorage`), status folder/koneksi terakhir, serta draf *tab query* yang sedang terbuka agar tidak hilang saat aplikasi ditutup.
- **Adapter 4 Database (`DatabaseDriver` Interface):**
  - **SQL Server:** `mssql` (`tedious`) dengan `enableArithAbort: true` untuk *SQL Login*, serta `msnodesqlv8` (memanfaatkan Microsoft ODBC Driver 18/17 di Windows, `Trusted_Connection=Yes`) untuk **Windows Authentication** tanpa ketik *password* (dilengkapi pesan panduan jelas bila ODBC driver belum terpasang, serta opsi *fallback* NTLM domain/user/password) *(Keputusan Arsitek)*.
  - **PostgreSQL:** `pg` dengan penangkapan multi-hasil, pendengar event `notice` (`RAISE NOTICE`), dan pembatalan via `pg_cancel_backend(pid)`.
  - **MySQL / MariaDB:** `mysql2/promise` dengan `multipleStatements: true`, pelindung presisi angka besar (`BIGINT`/`DECIMAL` sebagai string), dan pembatalan *query* via `KILL QUERY`.
  - **SQLite:** `better-sqlite3` yang dijalankan di dalam `worker_threads` terpisah agar pembacaan/query file SQLite besar tidak pernah memblokir proses utama Electron *(Keputusan Arsitek)*.
- **Batas Aman Baris Bawaan (Row Safety Cap):** Untuk mencegah `SELECT *` tak sengaja pada tabel jutaan baris menghabiskan memori, toolbar editor menyediakan pemilih batas baris bawaan **5.000 baris per tabel hasil** (dapat diganti ke `1.000`, `50.000`, atau `Tanpa Batas`) *(Keputusan Arsitek)*.
- **Lokasi Proyek Lokal:** Repositori proyek akan dibuat di `D:/dbvolt` (dan disarankan dibuka sebagai *Active Workspace* saat implementasi dimulai).

---

## 6. Diserahkan ke Implementor (Left to the Builder)

- Detail estetika warna tema (menggunakan tema gelap/*dark mode* modern bergaya DBX/VS Code sebagai bawaan, dilengkapi tombol ganti ke *light mode*).
- Pemetaan pintasan *keyboard* standar (`F5` & `Ctrl+Enter` jalankan query, `Ctrl+T`/`Ctrl+N` tab baru, `Ctrl+W` tutup tab, `Ctrl+O` buka `.sql`, `Ctrl+S` simpan `.sql`).
- Format pratinjau tipe data biner (`BLOB`/`VARBINARY` ditampilkan ringkas sebagai `[0x... (N bytes)]`) dan angka 64-bit (`BIGINT`) sebagai teks presisi penuh.
- Pengaturan pengujian otomatis menggunakan **Vitest** (mencakup pengujian unit *Batch Lexer* `GO`/`$$`, enkripsi konfigurasi, ekstraksi relasi *Foreign Key*, serta pengujian integrasi penuh terhadap mesin SQLite dan kontrak *adapter* driver).
