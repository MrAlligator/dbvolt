import type { UiLanguage } from '../../../shared/types';

export interface TranslationDictionary {
  // Topbar
  newConnection: string;
  newQuery: string;
  openScript: string;
  saveScript: string;
  saveScriptAs: string;
  moreActions: string;
  exportFirstCsv: string;
  exportFirstJson: string;
  toggleInspector: string;
  toggleSidebar: string;
  cycleTheme: string;
  openSettings: string;
  minimizeWindow: string;
  maximizeWindow: string;
  restoreWindow: string;
  closeWindow: string;

  // Settings Modal
  settingsTitle: string;
  settingsSubtitle: string;
  appearanceSection: string;
  themeMidnight: string;
  themeMidnightDesc: string;
  themeOcean: string;
  themeOceanDesc: string;
  themeDaylight: string;
  themeDaylightDesc: string;
  languageSection: string;
  languageDesc: string;
  shortcutsSection: string;
  shortcutRun: string;
  shortcutNewTab: string;
  shortcutCloseTab: string;
  shortcutOpenSave: string;
  done: string;

  // Explorer
  connectionsHeader: string;
  collapseAll: string;
  refreshConnections: string;
  filterPlaceholder: string;
  toggleFilter: string;
  noConnectionsTitle: string;
  noConnectionsHint: string;
  addConnectionBtn: string;
  connecting: string;
  loadingSchemas: string;
  loadingObjects: string;
  noMatchingObjects: string;
  selectTop1000: string;
  scriptAsCreate: string;
  scriptAsInsert: string;
  scriptAsSelect: string;

  // Tabs & Uncommitted Transaction Dialog
  txOpenBadge: string;
  emptyWorkspaceTitle: string;
  emptyWorkspaceSubtitle: string;
  uncommittedTxTitle: string;
  uncommittedTxCloseBody: string;
  uncommittedTxSwitchBody: string;
  cancel: string;
  rollbackAndClose: string;
  rollbackAndSwitch: string;

  // SQL Editor Toolbar
  runQuery: string;
  runSelection: string;
  cancelQuery: string;
  selectConnectionPlaceholder: string;
  selectDatabasePlaceholder: string;
  rowLimitLabel: string;
  rowsUnit: string;
  noLimit: string;

  // Results & Messages
  resultsTab: string;
  messagesTab: string;
  affectedLabel: string;
  recordInspectorBtn: string;
  hideInspectorBtn: string;
  executingBatch: string;
  emptyResultsPrompt: string;
  noTabularResults: string;
  zeroRowsReturned: string;
  cappedAtLimit: string;
  noServerMessages: string;
  lineLabel: string;

  // Record Inspector & Foreign Key Peek
  recordInspectorTitle: string;
  rowLabel: string;
  filterColumnsPlaceholder: string;
  openInTab: string;
  loadingReferencedRow: string;
  noReferencedRow: string;

  // Connection Modal
  editConnectionTitle: string;
  newConnectionTitle: string;
  databaseEngine: string;
  connectionName: string;
  sqliteFileLabel: string;
  browseFile: string;
  readOnlyMode: string;
  hostInstanceLabel: string;
  portLabel: string;
  defaultDatabaseLabel: string;
  authenticationLabel: string;
  authSqlLogin: string;
  authWindowsIntegrated: string;
  authNtlmDomain: string;
  usernameLabel: string;
  passwordLabel: string;
  encryptedDpapiHint: string;
  keepStoredPasswordPlaceholder: string;
  windowsDomainLabel: string;
  useSslTls: string;
  testConnection: string;
  testingConnection: string;
  connectedLabel: string;
  duplicateBtn: string;
  deleteBtn: string;
  saveConnectionBtn: string;
  savingConnection: string;
  sqlitePathRequired: string;
}

export const TRANSLATIONS: Record<UiLanguage, TranslationDictionary> = {
  en: {
    newConnection: 'New Connection',
    newQuery: 'New Query',
    openScript: 'Open Script',
    saveScript: 'Save',
    saveScriptAs: 'Save Script As...',
    moreActions: 'More',
    exportFirstCsv: 'Export Active Grid (.csv)',
    exportFirstJson: 'Export Active Grid (.json)',
    toggleInspector: 'Toggle Record Inspector',
    toggleSidebar: 'Toggle Explorer Sidebar',
    cycleTheme: 'Switch Studio Theme',
    openSettings: 'Settings (Theme & Language)',
    minimizeWindow: 'Minimize',
    maximizeWindow: 'Maximize',
    restoreWindow: 'Restore',
    closeWindow: 'Close',

    settingsTitle: 'Studio Preferences',
    settingsSubtitle: 'Customize your workspace theme and interface language.',
    appearanceSection: 'Theme',
    themeMidnight: 'Midnight Slate',
    themeMidnightDesc: 'Soft charcoal surfaces with calm indigo highlights',
    themeOcean: 'Ocean Graphite',
    themeOceanDesc: 'Deep navy slate with crisp cyan accents',
    themeDaylight: 'Daylight Soft',
    themeDaylightDesc: 'Clean warm light surfaces with high readability',
    languageSection: 'Interface Language',
    languageDesc: 'Applies immediately across menus, toolbars, and dialogs.',
    shortcutsSection: 'Keyboard Shortcuts',
    shortcutRun: 'Execute query or selection',
    shortcutNewTab: 'New query tab',
    shortcutCloseTab: 'Close active query tab',
    shortcutOpenSave: 'Open / Save .sql file',
    done: 'Done',

    connectionsHeader: 'Connections',
    collapseAll: 'Collapse All',
    refreshConnections: 'Refresh All',
    filterPlaceholder: 'Filter tables, views, routines...',
    toggleFilter: 'Filter Objects',
    noConnectionsTitle: 'No connections yet',
    noConnectionsHint: 'Connect SQL Server, PostgreSQL, MySQL, or SQLite to explore schemas.',
    addConnectionBtn: 'New Connection',
    connecting: 'Connecting...',
    loadingSchemas: 'Loading schemas...',
    loadingObjects: 'Loading objects...',
    noMatchingObjects: 'No matching objects',
    selectTop1000: 'Select Top 1000 Rows',
    scriptAsCreate: 'Script as CREATE',
    scriptAsInsert: 'Script as INSERT',
    scriptAsSelect: 'Script as SELECT',

    txOpenBadge: 'TX OPEN',
    emptyWorkspaceTitle: 'No query tabs open',
    emptyWorkspaceSubtitle:
      'Create a new query, open a .sql script, or double-click a table in Explorer.',
    uncommittedTxTitle: 'Uncommitted Transaction',
    uncommittedTxCloseBody:
      'This tab still holds an open transaction (BEGIN TRAN without COMMIT). Closing it will automatically execute ROLLBACK to release server locks.',
    uncommittedTxSwitchBody:
      'Switching connection or database on this tab will automatically execute ROLLBACK on its active transaction.',
    cancel: 'Cancel',
    rollbackAndClose: 'Rollback & Close',
    rollbackAndSwitch: 'Rollback & Switch',

    runQuery: 'Run',
    runSelection: 'Run Selection',
    cancelQuery: 'Cancel',
    selectConnectionPlaceholder: 'No Connection',
    selectDatabasePlaceholder: 'Database',
    rowLimitLabel: 'Limit',
    rowsUnit: 'rows',
    noLimit: 'No Limit',

    resultsTab: 'Results',
    messagesTab: 'Messages',
    affectedLabel: 'affected',
    recordInspectorBtn: 'Inspector',
    hideInspectorBtn: 'Hide Inspector',
    executingBatch: 'Executing SQL batch...',
    emptyResultsPrompt:
      'Press F5 or Ctrl+Enter to execute SQL, or double-click a table in Explorer.',
    noTabularResults: 'Command completed with no tabular result sets. See Messages for details.',
    zeroRowsReturned: 'Query returned 0 rows.',
    cappedAtLimit: 'Row limit reached',
    noServerMessages: 'No server messages recorded.',
    lineLabel: 'Line',

    recordInspectorTitle: 'Record Inspector',
    rowLabel: 'Row',
    filterColumnsPlaceholder: 'Filter columns...',
    openInTab: 'Open Tab',
    loadingReferencedRow: 'Loading referenced row...',
    noReferencedRow: 'No matching parent row found.',

    editConnectionTitle: 'Edit Connection',
    newConnectionTitle: 'New Connection',
    databaseEngine: 'Database Engine',
    connectionName: 'Connection Name',
    sqliteFileLabel: 'SQLite Database File',
    browseFile: 'Browse...',
    readOnlyMode: 'Open in read-only mode',
    hostInstanceLabel: 'Host / Server Instance',
    portLabel: 'Port',
    defaultDatabaseLabel: 'Default Database',
    authenticationLabel: 'Authentication',
    authSqlLogin: 'SQL Server Login',
    authWindowsIntegrated: 'Windows Authentication (Integrated ODBC)',
    authNtlmDomain: 'Windows NTLM (Domain + Credentials)',
    usernameLabel: 'Username',
    passwordLabel: 'Password',
    encryptedDpapiHint: '(DPAPI Encrypted)',
    keepStoredPasswordPlaceholder: 'Leave blank to keep stored password',
    windowsDomainLabel: 'Windows Domain',
    useSslTls: 'Use encrypted SSL / TLS connection',
    testConnection: 'Test Connection',
    testingConnection: 'Testing...',
    connectedLabel: 'Connected',
    duplicateBtn: 'Duplicate',
    deleteBtn: 'Delete',
    saveConnectionBtn: 'Save Connection',
    savingConnection: 'Saving...',
    sqlitePathRequired: 'Please select or enter a SQLite database file path.',
  },

  id: {
    newConnection: 'Koneksi Baru',
    newQuery: 'Kueri Baru',
    openScript: 'Buka Skrip',
    saveScript: 'Simpan',
    saveScriptAs: 'Simpan Skrip Sebagai...',
    moreActions: 'Lainnya',
    exportFirstCsv: 'Ekspor Tabel Aktif (.csv)',
    exportFirstJson: 'Ekspor Tabel Aktif (.json)',
    toggleInspector: 'Panel Inspektor Baris',
    toggleSidebar: 'Sembunyikan / Tampilkan Explorer',
    cycleTheme: 'Ganti Tema Studio',
    openSettings: 'Pengaturan (Tema & Bahasa)',
    minimizeWindow: 'Minimalkan',
    maximizeWindow: 'Perbesar',
    restoreWindow: 'Pulihkan',
    closeWindow: 'Tutup',

    settingsTitle: 'Pengaturan Studio',
    settingsSubtitle: 'Sesuaikan tema tampilan dan bahasa antarmuka aplikasi.',
    appearanceSection: 'Tema Tampilan',
    themeMidnight: 'Midnight Slate',
    themeMidnightDesc: 'Permukaan gelap lembut dengan aksen indigo kalem',
    themeOcean: 'Ocean Graphite',
    themeOceanDesc: 'Nuansa biru-abu gelap dengan aksen sian tajam',
    themeDaylight: 'Daylight Soft',
    themeDaylightDesc: 'Tampilan terang bersih dengan kontras baca nyaman',
    languageSection: 'Bahasa Antarmuka',
    languageDesc: 'Langsung diterapkan ke seluruh menu, toolbar, dan dialog.',
    shortcutsSection: 'Pintasan Keyboard',
    shortcutRun: 'Jalankan kueri atau blok teks',
    shortcutNewTab: 'Buka tab kueri baru',
    shortcutCloseTab: 'Tutup tab kueri aktif',
    shortcutOpenSave: 'Buka / Simpan file .sql',
    done: 'Selesai',

    connectionsHeader: 'Koneksi',
    collapseAll: 'Tutup Semua Pohon',
    refreshConnections: 'Muat Ulang',
    filterPlaceholder: 'Cari tabel, view, prosedur...',
    toggleFilter: 'Saring Objek',
    noConnectionsTitle: 'Belum ada koneksi',
    noConnectionsHint: 'Hubungkan SQL Server, PostgreSQL, MySQL, atau SQLite untuk mulai bekerja.',
    addConnectionBtn: 'Koneksi Baru',
    connecting: 'Menghubungkan...',
    loadingSchemas: 'Memuat skema...',
    loadingObjects: 'Memuat objek...',
    noMatchingObjects: 'Tidak ada objek yang cocok',
    selectTop1000: 'Tampilkan 1000 Baris Teratas',
    scriptAsCreate: 'Buat Skrip CREATE',
    scriptAsInsert: 'Buat Skrip INSERT',
    scriptAsSelect: 'Buat Skrip SELECT',

    txOpenBadge: 'TX AKTIF',
    emptyWorkspaceTitle: 'Belum ada tab kueri terbuka',
    emptyWorkspaceSubtitle:
      'Buat kueri baru, buka file .sql, atau klik ganda tabel di Explorer.',
    uncommittedTxTitle: 'Transaksi Belum Di-Commit',
    uncommittedTxCloseBody:
      'Tab ini masih menahan transaksi terbuka (BEGIN TRAN tanpa COMMIT). Menutup tab akan menjalankan ROLLBACK otomatis agar kunci tabel dilepas.',
    uncommittedTxSwitchBody:
      'Mengganti koneksi atau database pada tab ini akan menjalankan ROLLBACK otomatis pada transaksi yang sedang terbuka.',
    cancel: 'Batal',
    rollbackAndClose: 'Rollback & Tutup',
    rollbackAndSwitch: 'Rollback & Ganti',

    runQuery: 'Jalankan',
    runSelection: 'Jalankan Seleksi',
    cancelQuery: 'Hentikan',
    selectConnectionPlaceholder: 'Pilih Koneksi',
    selectDatabasePlaceholder: 'Database',
    rowLimitLabel: 'Batas',
    rowsUnit: 'baris',
    noLimit: 'Tanpa Batas',

    resultsTab: 'Hasil',
    messagesTab: 'Pesan',
    affectedLabel: 'terpengaruh',
    recordInspectorBtn: 'Inspektor',
    hideInspectorBtn: 'Tutup Inspektor',
    executingBatch: 'Menjalankan batch SQL...',
    emptyResultsPrompt:
      'Tekan F5 atau Ctrl+Enter untuk menjalankan SQL, atau klik ganda tabel di Explorer.',
    noTabularResults: 'Perintah selesai tanpa output tabel. Lihat tab Pesan untuk detail.',
    zeroRowsReturned: 'Kueri menghasilkan 0 baris.',
    cappedAtLimit: 'Dibatasi sesuai limit baris',
    noServerMessages: 'Tidak ada pesan server.',
    lineLabel: 'Baris',

    recordInspectorTitle: 'Inspektor Baris',
    rowLabel: 'Baris',
    filterColumnsPlaceholder: 'Saring kolom...',
    openInTab: 'Buka Tab',
    loadingReferencedRow: 'Memuat baris referensi...',
    noReferencedRow: 'Baris induk tidak ditemukan.',

    editConnectionTitle: 'Ubah Koneksi',
    newConnectionTitle: 'Koneksi Baru',
    databaseEngine: 'Mesin Database',
    connectionName: 'Nama Koneksi',
    sqliteFileLabel: 'File Database SQLite',
    browseFile: 'Pilih File...',
    readOnlyMode: 'Buka dalam mode baca-saja (read-only)',
    hostInstanceLabel: 'Host / Instance Server',
    portLabel: 'Port',
    defaultDatabaseLabel: 'Database Bawaan',
    authenticationLabel: 'Autentikasi',
    authSqlLogin: 'Login SQL Server',
    authWindowsIntegrated: 'Windows Authentication (ODBC Terintegrasi)',
    authNtlmDomain: 'Windows NTLM (Domain + Kredensial)',
    usernameLabel: 'Nama Pengguna',
    passwordLabel: 'Kata Sandi',
    encryptedDpapiHint: '(Terenkripsi DPAPI)',
    keepStoredPasswordPlaceholder: 'Kosongkan untuk tetap memakai sandi tersimpan',
    windowsDomainLabel: 'Domain Windows',
    useSslTls: 'Gunakan koneksi terenkripsi SSL / TLS',
    testConnection: 'Uji Koneksi',
    testingConnection: 'Menguji...',
    connectedLabel: 'Terhubung',
    duplicateBtn: 'Duplikasi',
    deleteBtn: 'Hapus',
    saveConnectionBtn: 'Simpan Koneksi',
    savingConnection: 'Menyimpan...',
    sqlitePathRequired: 'Silakan pilih atau isi lokasi file database SQLite.',
  },
};

export function getTranslations(lang: UiLanguage): TranslationDictionary {
  return TRANSLATIONS[lang] ?? TRANSLATIONS.en;
}
