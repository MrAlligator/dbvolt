import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  parseExternalConnections,
  type ImportedConnectionDraft,
} from '../shared/connection-import';
import type { LocalDbaImportSource } from '../shared/types';

export function scanLocalDbaConnectionSources(): LocalDbaImportSource[] {
  const home = homedir();
  const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
  const platform = process.platform;

  const candidates: Array<{ label: string; path: string }> = [];

  if (platform === 'win32') {
    candidates.push(
      {
        label: 'DBeaver',
        path: join(appData, 'DBeaverData', 'workspace6', 'General', '.dbeaver', 'data-sources.json'),
      },
      {
        label: 'VS Code (MSSQL / SQLTools)',
        path: join(appData, 'Code', 'User', 'settings.json'),
      },
      {
        label: 'DBX',
        path: join(appData, 'dbx', 'connections.json'),
      }
    );
  } else if (platform === 'darwin') {
    candidates.push(
      {
        label: 'DBeaver',
        path: join(home, 'Library', 'DBeaverData', 'workspace6', 'General', '.dbeaver', 'data-sources.json'),
      },
      {
        label: 'VS Code (MSSQL / SQLTools)',
        path: join(home, 'Library', 'Application Support', 'Code', 'User', 'settings.json'),
      }
    );
  } else {
    candidates.push(
      {
        label: 'DBeaver',
        path: join(home, '.local', 'share', 'DBeaverData', 'workspace6', 'General', '.dbeaver', 'data-sources.json'),
      },
      {
        label: 'VS Code (MSSQL / SQLTools)',
        path: join(home, '.config', 'Code', 'User', 'settings.json'),
      }
    );
  }

  const found: LocalDbaImportSource[] = [];
  for (const cand of candidates) {
    if (!existsSync(cand.path)) continue;
    try {
      const raw = readFileSync(cand.path, 'utf8');
      const connections: ImportedConnectionDraft[] = parseExternalConnections(raw);
      if (connections.length > 0) {
        found.push({
          sourceLabel: cand.label,
          filePath: cand.path,
          connections,
        });
      }
    } catch {
      // Skip unreadable or malformed local config
    }
  }

  return found;
}
