import { ITERATIONS, decrypt, deriveKey, encrypt, exportKey, fromB64, importKey, randomBytes, toB64 } from './crypto';

// Storage layout (chrome.storage.local): "vault.meta" + one encrypted "rec.<name>" per record.
// The unlocked key lives only in chrome.storage.session ("vault.key").
const META = 'vault.meta';
const KEY = 'vault.key';
const ACTIVITY = 'vault.activity';
const REC = 'rec.';
const CHECK = 'openapply-vault-v1';

export interface VaultMeta {
  salt: string;
  iterations: number;
  check: string;
  createdAt: string;
}

export interface Backup {
  format: 'openapply-backup';
  version: 1;
  exportedAt: string;
  meta: VaultMeta;
  records: Record<string, string>;
}

const local = () => chrome.storage.local;
const session = () => chrome.storage.session;

let cachedKey: CryptoKey | null = null;
let cachedRaw: string | null = null;

async function getMeta(): Promise<VaultMeta | undefined> {
  return (await local().get(META))[META] as VaultMeta | undefined;
}

async function startSession(key: CryptoKey) {
  cachedKey = key;
  cachedRaw = await exportKey(key);
  await session().set({ [KEY]: cachedRaw, [ACTIVITY]: Date.now() });
}

export const vaultExists = async () => !!(await getMeta());

export async function createVault(passphrase: string) {
  if (await vaultExists()) throw new Error('A vault already exists.');
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt);
  const meta: VaultMeta = { salt: toB64(salt), iterations: ITERATIONS, check: await encrypt(key, CHECK, META), createdAt: new Date().toISOString() };
  await local().set({ [META]: meta });
  await startSession(key);
}

async function keyFor(meta: VaultMeta, passphrase: string): Promise<CryptoKey | null> {
  const key = await deriveKey(passphrase, fromB64(meta.salt), meta.iterations);
  try {
    return (await decrypt(key, meta.check, META)) === CHECK ? key : null;
  } catch {
    return null;
  }
}

export async function unlock(passphrase: string): Promise<boolean> {
  const meta = await getMeta();
  if (!meta) throw new Error('No vault exists yet.');
  const key = await keyFor(meta, passphrase);
  if (!key) return false;
  await startSession(key);
  return true;
}

export async function lock() {
  cachedKey = null;
  cachedRaw = null;
  await session().remove(KEY);
}

/** The session key, or null when locked. Re-reads session storage so a lock in another page is honoured. */
async function currentKey(): Promise<CryptoKey | null> {
  const raw = (await session().get(KEY))[KEY] as string | undefined;
  if (!raw) {
    cachedKey = cachedRaw = null;
    return null;
  }
  if (raw !== cachedRaw) {
    cachedKey = await importKey(raw);
    cachedRaw = raw;
  }
  return cachedKey;
}

export const isUnlocked = async () => !!(await currentKey());

async function requireKey() {
  const key = await currentKey();
  if (!key) throw new Error('The vault is locked.');
  return key;
}

export async function read<T>(name: string, fallback: T): Promise<T> {
  const key = await requireKey();
  const blob = (await local().get(REC + name))[REC + name] as string | undefined;
  return blob ? decrypt<T>(key, blob, name) : fallback;
}

export async function write(name: string, value: unknown) {
  const key = await requireKey();
  await local().set({ [REC + name]: await encrypt(key, value, name) });
}

export const remove = (name: string) => local().remove(REC + name);

/** Record activity for the idle auto-lock. Cheap enough to call on user input. */
export const touch = () => session().set({ [ACTIVITY]: Date.now() });

export async function shouldAutoLock(minutes: number, now = Date.now()) {
  const s = await session().get([KEY, ACTIVITY]);
  return !!s[KEY] && now - ((s[ACTIVITY] as number) ?? 0) > minutes * 60_000;
}

/** Call from chrome.storage.onChanged to learn about lock/unlock in any extension page. */
export const isLockChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'session' && KEY in changes;

async function allRecords(): Promise<Record<string, string>> {
  const all = await local().get(null);
  return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(REC))) as Record<string, string>;
}

export async function changePassphrase(current: string, next: string): Promise<boolean> {
  const meta = await getMeta();
  if (!meta) return false;
  const oldKey = await keyFor(meta, current);
  if (!oldKey) return false;
  const salt = randomBytes(16);
  const newKey = await deriveKey(next, salt);
  const updated: Record<string, string> = {};
  for (const [k, blob] of Object.entries(await allRecords())) {
    const name = k.slice(REC.length);
    updated[k] = await encrypt(newKey, await decrypt(oldKey, blob, name), name);
  }
  const newMeta: VaultMeta = { salt: toB64(salt), iterations: ITERATIONS, check: await encrypt(newKey, CHECK, META), createdAt: meta.createdAt };
  await local().set({ ...updated, [META]: newMeta }); // one set() call: all records and meta switch together
  await startSession(newKey);
  return true;
}

export async function exportBackup(): Promise<Backup> {
  await requireKey();
  return { format: 'openapply-backup', version: 1, exportedAt: new Date().toISOString(), meta: (await getMeta())!, records: await allRecords() };
}

/** Replaces the whole vault with the backup if the passphrase opens it. */
export async function restoreBackup(backup: Backup, passphrase: string): Promise<boolean> {
  if (backup?.format !== 'openapply-backup' || !backup.meta || typeof backup.records !== 'object') throw new Error('Not an OpenApply backup file.');
  if (Object.keys(backup.records).some((k) => !k.startsWith(REC))) throw new Error('Backup contains unexpected keys.');
  const key = await keyFor(backup.meta, passphrase);
  if (!key) return false;
  await local().remove(Object.keys(await allRecords()));
  await local().set({ ...backup.records, [META]: backup.meta });
  await startSession(key);
  return true;
}

/** Deletes every record and the vault itself. Settings are kept. */
export async function destroyVault() {
  await local().remove([META, ...Object.keys(await allRecords())]);
  await lock();
}
