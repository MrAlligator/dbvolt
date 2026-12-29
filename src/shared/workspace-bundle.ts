import type { ConnectionProfile, SavedQueryItem } from './types';

export interface WorkspaceExportPayload {
  format: 'dbvolt-workspace-v1';
  exportedAt: string;
  connections: Array<Omit<ConnectionProfile, 'id' | 'hasPassword' | 'updatedAt'>>;
  savedQueries: Array<Omit<SavedQueryItem, 'id' | 'updatedAt'>>;
}

export interface EncryptedWorkspaceBundle {
  format: 'dbvolt-encrypted-v1';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const PBKDF2_ITERATIONS = 120_000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** Encrypts connections + saved queries into a passphrase-protected AES-256-GCM bundle. */
export async function encryptWorkspaceBundle(
  payload: WorkspaceExportPayload,
  passphrase: string
): Promise<EncryptedWorkspaceBundle> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );
  return {
    format: 'dbvolt-encrypted-v1',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

/** Decrypts an AES-256-GCM workspace bundle using the user's passphrase. */
export async function decryptWorkspaceBundle(
  bundle: EncryptedWorkspaceBundle,
  passphrase: string
): Promise<WorkspaceExportPayload> {
  if (bundle?.format !== 'dbvolt-encrypted-v1' || !bundle.salt || !bundle.iv || !bundle.ciphertext) {
    throw new Error('Invalid DBVolt encrypted workspace bundle.');
  }
  const salt = fromBase64(bundle.salt);
  const iv = fromBase64(bundle.iv);
  const ciphertext = fromBase64(bundle.ciphertext);
  const key = await deriveAesKey(passphrase, salt, bundle.iterations || PBKDF2_ITERATIONS);
  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as WorkspaceExportPayload;
    if (parsed.format !== 'dbvolt-workspace-v1') {
      throw new Error('Unsupported decrypted workspace format.');
    }
    return parsed;
  } catch {
    throw new Error('Failed to decrypt bundle. Check your passphrase.');
  }
}
