// Minimal in-memory chrome.storage for unit tests.
type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;

function area(name: string, listeners: Listener[]) {
  let data: Record<string, unknown> = {};
  const emit = (changes: Record<string, chrome.storage.StorageChange>) => listeners.forEach((l) => l(changes, name));
  return {
    dump: () => data,
    async get(keys: string | string[] | null) {
      if (keys === null) return structuredClone(data);
      const list = typeof keys === 'string' ? [keys] : keys;
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: v };
        data[k] = structuredClone(v);
      }
      emit(changes);
    },
    async remove(keys: string | string[]) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const k of typeof keys === 'string' ? [keys] : keys) {
        if (k in data) changes[k] = { oldValue: data[k] };
        delete data[k];
      }
      emit(changes);
    },
    async clear() {
      data = {};
    },
  };
}

export function installFakeChrome() {
  const listeners: Listener[] = [];
  const local = area('local', listeners);
  const session = area('session', listeners);
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local, session, onChanged: { addListener: (l: Listener) => listeners.push(l), removeListener: () => {} } },
  };
  return { local, session };
}
