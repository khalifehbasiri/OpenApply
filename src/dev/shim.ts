// Dev-only: lets `vite` serve the extension pages in a normal tab for UI work.
// chrome.storage.local persists to localStorage, session to sessionStorage. Never bundled into dist/.
import { installFakeChrome } from '../test/fake-chrome';

const { local, session } = installFakeChrome();
const persist = (area: typeof local, store: Storage, key: string) => {
  const saved = store.getItem(key);
  if (saved) area.set(JSON.parse(saved));
  for (const m of ['set', 'remove'] as const) {
    const orig = area[m].bind(area) as (x: never) => Promise<void>;
    (area as Record<string, unknown>)[m] = async (x: never) => {
      await orig(x);
      store.setItem(key, JSON.stringify(area.dump()));
    };
  }
};
persist(local, localStorage, 'dev.chrome.local');
persist(session, sessionStorage, 'dev.chrome.session');

Object.assign((globalThis as unknown as { chrome: object }).chrome, {
  runtime: { getURL: (p: string) => `/${p}`, id: 'dev' },
  tabs: { create: ({ url }: { url: string }) => open(url), query: async () => [], onActivated: { addListener() {}, removeListener() {} }, onUpdated: { addListener() {}, removeListener() {} } },
  sidePanel: { setPanelBehavior: async () => {} },
});
