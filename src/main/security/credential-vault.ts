export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface CredentialVault {
  encrypt(plain: string): string;
  decrypt(cipherBase64: string): string;
}

export function createElectronCredentialVault(safeStorageImpl?: SafeStorageLike): CredentialVault {
  const resolveSafeStorage = (): SafeStorageLike => {
    if (safeStorageImpl) {
      return safeStorageImpl;
    }
    // Lazy require so unit tests outside Electron do not fail at import time
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { safeStorage: SafeStorageLike };
    return electron.safeStorage;
  };

  return {
    encrypt(plain: string): string {
      const storage = resolveSafeStorage();
      if (!storage.isEncryptionAvailable()) {
        throw new Error('Windows DPAPI OS encryption is unavailable; refusing to store plaintext password.');
      }
      return storage.encryptString(plain).toString('base64');
    },
    decrypt(cipherBase64: string): string {
      const storage = resolveSafeStorage();
      if (!storage.isEncryptionAvailable()) {
        throw new Error('Windows DPAPI OS encryption is unavailable; unable to decrypt stored password.');
      }
      return storage.decryptString(Buffer.from(cipherBase64, 'base64'));
    },
  };
}
