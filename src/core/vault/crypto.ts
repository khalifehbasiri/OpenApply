// AES-256-GCM with a PBKDF2-SHA-256 passphrase key. The record name is bound as
// additional authenticated data so ciphertexts cannot be swapped between records.
const enc = new TextEncoder();
const dec = new TextDecoder();

export const ITERATIONS = 600_000;

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const fromB64 = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations = ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true, // extractable so the unlocked key can live in chrome.storage.session (see threat model T2)
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(key: CryptoKey, value: unknown, name: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(name) },
    key,
    enc.encode(JSON.stringify(value)),
  );
  return `${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
}

export async function decrypt<T>(key: CryptoKey, blob: string, name: string): Promise<T> {
  const [iv, ct] = blob.split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: enc.encode(name) }, key, fromB64(ct));
  return JSON.parse(dec.decode(pt)) as T;
}

export const exportKey = async (key: CryptoKey) => toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));

export const importKey = (raw: string) => crypto.subtle.importKey('raw', fromB64(raw), 'AES-GCM', true, ['encrypt', 'decrypt']);
