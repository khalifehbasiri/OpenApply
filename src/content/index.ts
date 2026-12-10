// Injected on demand by the panel and the service worker (chrome.scripting).
// Exposes page-side helpers on the isolated-world global; the panel calls them with executeScript.
import { addEntries, openEmptySection } from './entries';
import { openSections } from './expand';
import { fill, reveal } from './fill';
import { extractJob } from './job';
import { openEditor, togglePanel } from './overlay';
import { scan } from './scan';

const VERSION = 9;
const g = globalThis as { __openapply?: { version: number } };
// Re-injection after an extension update replaces an older API left in the page's isolated world.
if (g.__openapply?.version !== VERSION)
  g.__openapply = { version: VERSION, scan: async () => (await openSections(), scan()), fill: (i: Parameters<typeof fill>[0]) => fill(i), addEntries: (k: string, n: number, w: string) => addEntries(k, n, w), openEmptySection: (w: string) => openEmptySection(w), reveal: (k: string) => reveal(k), job: () => extractJob(), openEditor: (url: string) => openEditor(url), togglePanel: (url: string) => togglePanel(url) } as { version: number };
