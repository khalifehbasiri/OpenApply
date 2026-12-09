// Some forms keep sections collapsed until clicked (SAP SuccessFactors, accordions), so their fields are hidden from the scan.
// Opening them is what the user would do by hand. Nothing else on the page is clicked.
import { visible } from './scan';

const FIELDS = 'input:not([type="hidden"]), select, textarea';
const EXPAND_ALL = /^[\W_]*expand all( sections)?[\W_]*$/i;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shownFields = (doc: Document) => [...doc.querySelectorAll(FIELDS)].filter(visible).length;

/** Opens collapsed sections that hold form fields. Returns how many controls it used. */
export function expandSections(doc: Document = document): number {
  const all = [...doc.querySelectorAll<HTMLElement>('a, button, [role="button"]')].find((el) => EXPAND_ALL.test(el.textContent ?? '') && visible(el));
  if (all) {
    all.click(); // one control opens everything; clicking section toggles too could close them again
    return 1;
  }
  let n = 0;
  for (const toggle of doc.querySelectorAll<HTMLElement>('[aria-expanded="false"][aria-controls]:not([role="combobox"])')) {
    const region = doc.getElementById(toggle.getAttribute('aria-controls')!.split(/\s+/)[0]);
    const inside = region ? [...region.querySelectorAll(FIELDS)] : [];
    // Only sections whose fields are all hidden: a site that never updates aria-expanded must not have an open section closed.
    if (inside.length && !inside.some(visible) && visible(toggle)) {
      toggle.click();
      n++;
    }
  }
  for (const d of doc.querySelectorAll('details:not([open])')) {
    if (d.querySelector(FIELDS)) {
      (d as HTMLDetailsElement).open = true;
      n++;
    }
  }
  return n;
}

/** Expand, then wait until more fields show and their number settles (sections may load or animate); give up after 0.8 s if none appear. */
export async function openSections(doc: Document = document, maxMs = 2000) {
  const before = shownFields(doc);
  if (!expandSections(doc)) return;
  let last = before;
  let steady = 0;
  for (let t = 100; t <= maxMs; t += 100) {
    await sleep(100);
    const n = shownFields(doc);
    steady = n === last ? steady + 1 : 0;
    last = n;
    if (steady >= 3 && (n > before || t >= 800)) return;
  }
}
