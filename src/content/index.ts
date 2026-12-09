// Injected on demand by the side panel (chrome.scripting, all frames).
// Exposes page-side helpers on the isolated-world global; the panel calls them with executeScript.
import { fill, reveal } from './fill';
import { extractJob } from './job';
import { openEditor } from './overlay';
import { scan } from './scan';

const VERSION = 2;
const g = globalThis as { __openapply?: { version: number } };
// Re-injection after an extension update replaces an older API left in the page's isolated world.
if (g.__openapply?.version !== VERSION)
  g.__openapply = { version: VERSION, scan: () => scan(), fill: (i: Parameters<typeof fill>[0]) => fill(i), reveal: (k: string) => reveal(k), job: () => extractJob(), openEditor: (url: string) => openEditor(url) } as { version: number };
