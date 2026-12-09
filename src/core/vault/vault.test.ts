import { beforeEach, describe, expect, it } from 'vitest';
import { installFakeChrome } from '../../test/fake-chrome';
import * as vault from './vault';

let store: ReturnType<typeof installFakeChrome>;

beforeEach(async () => {
  store = installFakeChrome();
  await vault.lock();
});

describe('vault', () => {
  it('round-trips records and stores no plaintext', async () => {
    await vault.createVault('correct horse battery');
    await vault.write('profile', { name: 'Ada Lovelace', skills: ['Analytical engines'] });
    expect(await vault.read('profile', null)).toEqual({ name: 'Ada Lovelace', skills: ['Analytical engines'] });
    expect(JSON.stringify(store.local.dump())).not.toContain('Lovelace');
  });

  it('rejects a wrong passphrase and unlocks with the right one', async () => {
    await vault.createVault('correct horse battery');
    await vault.write('x', 42);
    await vault.lock();
    await expect(vault.read('x', 0)).rejects.toThrow(/locked/);
    expect(await vault.unlock('wrong passphrase')).toBe(false);
    expect(await vault.unlock('correct horse battery')).toBe(true);
    expect(await vault.read('x', 0)).toBe(42);
  });

  it('binds ciphertext to its record name', async () => {
    await vault.createVault('correct horse battery');
    await vault.write('a', 'secret');
    const blob = store.local.dump()['rec.a'];
    await store.local.set({ 'rec.b': blob });
    await expect(vault.read('b', null)).rejects.toThrow();
  });

  it('changes the passphrase and re-encrypts every record', async () => {
    await vault.createVault('first passphrase');
    await vault.write('profile', { a: 1 });
    expect(await vault.changePassphrase('nope', 'second passphrase')).toBe(false);
    expect(await vault.changePassphrase('first passphrase', 'second passphrase')).toBe(true);
    await vault.lock();
    expect(await vault.unlock('first passphrase')).toBe(false);
    expect(await vault.unlock('second passphrase')).toBe(true);
    expect(await vault.read('profile', null)).toEqual({ a: 1 });
  });

  it('restores an encrypted backup only with its passphrase', async () => {
    await vault.createVault('backup passphrase');
    await vault.write('profile', { a: 1 });
    const backup = await vault.exportBackup();
    await vault.destroyVault();
    expect(await vault.vaultExists()).toBe(false);
    expect(await vault.restoreBackup(backup, 'wrong')).toBe(false);
    expect(await vault.restoreBackup(backup, 'backup passphrase')).toBe(true);
    expect(await vault.read('profile', null)).toEqual({ a: 1 });
  });

  it('auto-locks only after the idle period', async () => {
    await vault.createVault('correct horse battery');
    expect(await vault.shouldAutoLock(15)).toBe(false);
    expect(await vault.shouldAutoLock(15, Date.now() + 16 * 60_000)).toBe(true);
  });
});
