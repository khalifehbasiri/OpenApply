import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type Settings } from '../core/settings';
import * as vault from '../core/vault/vault';

/** Vault existence and lock state, kept in sync across every extension page. */
export function useVaultStatus() {
  const [state, setState] = useState<{ loading: boolean; exists: boolean; unlocked: boolean }>({ loading: true, exists: false, unlocked: false });
  const refresh = useCallback(async () => setState({ loading: false, exists: await vault.vaultExists(), unlocked: await vault.isUnlocked() }), []);
  useEffect(() => {
    refresh();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (vault.isLockChange(changes, area) || (area === 'local' && 'vault.meta' in changes)) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [refresh]);
  return { ...state, refresh };
}

/**
 * One encrypted record, decrypted and live: reloads when another page writes it.
 * save() writes the whole value.
 */
export function useRecord<T>(name: string, fallback: T, upgrade?: (v: T) => T) {
  const [data, setData] = useState<T>(fallback);
  const [loading, setLoading] = useState(true);
  const fallbackRef = useRef(fallback);
  const upgradeRef = useRef(upgrade);
  const load = useCallback(async () => {
    try {
      const v = await vault.read<T>(name, fallbackRef.current);
      setData(upgradeRef.current ? upgradeRef.current(v) : v);
    } catch {
      setData(fallbackRef.current); // locked: callers render the lock screen
    }
    setLoading(false);
  }, [name]);
  useEffect(() => {
    load();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if ((area === 'local' && `rec.${name}` in changes) || vault.isLockChange(changes, area)) load();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [name, load]);
  const save = useCallback(
    async (value: T) => {
      setData(value);
      await vault.write(name, value);
    },
    [name],
  );
  return { data, loading, save };
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    getSettings().then(setSettings);
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && 'settings' in changes) getSettings().then(setSettings);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const update = useCallback(async (patch: Partial<Settings>) => setSettings(await saveSettings(patch)), []);
  return { settings, update };
}

/** Applies the theme setting and reports user activity for the idle auto-lock. */
export function useAppChrome(theme: Settings['theme']) {
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => (document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    let last = 0;
    const onActivity = () => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      vault.touch().catch(() => {});
    };
    addEventListener('keydown', onActivity);
    addEventListener('pointerdown', onActivity);
    return () => {
      removeEventListener('keydown', onActivity);
      removeEventListener('pointerdown', onActivity);
    };
  }, []);
}
