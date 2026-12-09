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

// The dev side panel page shows a fixture form in <iframe id="dev-tab"> and treats it as the active tab.
// The fixture loads the content script itself; executeScript runs the panel's func against the frame's helpers.
const frame = () => document.getElementById('dev-tab') as HTMLIFrameElement | null;
Object.defineProperty(globalThis, '__openapply', { get: () => (frame()?.contentWindow as { __openapply?: unknown } | null)?.__openapply });
const tab = () => {
  const f = frame()?.contentWindow;
  return f ? [{ id: 1, active: true, url: f.location.href, title: f.document.title }] : [];
};
type Listener = (id: number, info: object, t: object) => void;
const updated = new Set<Listener>();
frame()?.addEventListener('load', () => updated.forEach((l) => l(1, { status: 'complete' }, tab()[0])));

Object.assign((globalThis as unknown as { chrome: object }).chrome, {
  // Extension pages map to their dev copies under /dev/, which load this shim.
  runtime: { getURL: (p: string) => (p.split(/[?#]/)[0].endsWith('.html') ? `/dev/${p}` : `/${p}`), id: 'dev' },
  tabs: {
    create: ({ url }: { url: string }) => open(url),
    query: async () => tab(),
    onActivated: { addListener() {}, removeListener() {} },
    onUpdated: { addListener: (l: Listener) => updated.add(l), removeListener: (l: Listener) => updated.delete(l) },
  },
  scripting: {
    executeScript: async ({ func, args = [] }: { func?: (...a: unknown[]) => unknown; args?: unknown[] }) => [{ frameId: 0, result: func ? await func(...args) : undefined }],
  },
  windows: {
    getCurrent: async () => ({ left: screenX, top: screenY, width: outerWidth, height: outerHeight }),
    get: async () => Promise.reject(new Error('no window')),
    create: async ({ url, width, height, left, top }: Record<string, string | number>) => (open(String(url), 'oa-editor', `popup,width=${width},height=${height},left=${left},top=${top}`), { id: 2 }),
  },
  sidePanel: { setPanelBehavior: async () => {} },
});
