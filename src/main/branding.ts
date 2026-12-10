import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const APP_DISPLAY_NAME = 'DBVolt';
export const APP_USER_MODEL_ID = 'com.dbvolt.app';

export interface AppIdentityTarget {
  setName(name: string): void;
  setAppUserModelId?(id: string): void;
}

export function applyAppIdentity(
  appTarget: AppIdentityTarget,
  platform: NodeJS.Platform = process.platform
): void {
  appTarget.setName(APP_DISPLAY_NAME);
  if (platform === 'win32') {
    appTarget.setAppUserModelId?.(APP_USER_MODEL_ID);
  }
}

export interface ResolveWindowIconOptions {
  platform?: NodeJS.Platform;
  baseDir?: string;
  resourcesPath?: string | null;
}

export function resolveWindowIconPath(options: ResolveWindowIconOptions = {}): string | undefined {
  const platform = options.platform ?? process.platform;
  const baseDir = options.baseDir ?? __dirname;
  const resourcesPath = options.resourcesPath ?? null;

  const filenames = platform === 'win32' ? ['icon.ico', 'icon.png'] : ['icon.png', 'icon.ico'];
  const candidateDirs: string[] = [
    resolve(baseDir, '../../resources'),
    resolve(baseDir, '../../build'),
  ];

  if (resourcesPath) {
    candidateDirs.push(
      resourcesPath,
      join(resourcesPath, 'resources'),
      join(resourcesPath, 'build')
    );
  }

  for (const file of filenames) {
    for (const dir of candidateDirs) {
      const candidate = join(dir, file);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return undefined;
}
