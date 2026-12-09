// Injected on demand by the side panel (chrome.scripting, all frames).
// Exposes page-side helpers on the isolated-world global; the panel calls them with executeScript.
import { fill, reveal } from './fill';
import { extractJob } from './job';
import { scan } from './scan';

(globalThis as Record<string, unknown>).__openapply ??= { version: 1, scan: () => scan(), fill: (i: Parameters<typeof fill>[0]) => fill(i), reveal: (k: string) => reveal(k), job: () => extractJob() };
