// Repeatable sections ("Employment History", "Education"): open one entry per saved record with the section's own Add button.
import { elementFor, visible } from './scan';

const ADD = /^\s*\+?\s*add\b/i;
/** Submits a form: says so, or is a <button> with no type inside a <form>. (Workday's typeless buttons outside forms only run scripts.) */
export const submits = (b: Element) => b.getAttribute('type')?.toLowerCase() === 'submit' || (b instanceof HTMLButtonElement && !b.hasAttribute('type') && !!b.form);
const isAdd = (b: HTMLElement) => ADD.test(b.textContent ?? '') && !submits(b) && !(b as HTMLButtonElement).disabled && visible(b);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The Add button of the section a field belongs to: the closest ancestor holding Add buttons decides.
 * Several there (one form, many sections): only one whose words match the section's. Never a submit button.
 */
export function addButtonFor(field: Element, words: RegExp): HTMLElement | null {
  for (let p = field.parentElement; p && p !== field.ownerDocument.body; p = p.parentElement) {
    const adds = [...p.querySelectorAll<HTMLElement>('button, [role="button"], a')].filter(isAdd);
    if (!adds.length) continue;
    if (adds.length === 1) return adds[0];
    const named = adds.filter((b) => words.test(b.textContent ?? ''));
    return named.length === 1 ? named[0] : null;
  }
  return null;
}

/** Click the section's Add button `times` times. Returns how many clicks were made. */
export async function addEntries(key: string, times: number, words: string): Promise<number> {
  const field = elementFor(key);
  const button = field && addButtonFor(field, new RegExp(words, 'i'));
  if (!button) return 0;
  for (let i = 0; i < times; i++) {
    button.click();
    await sleep(300); // let the new entry render before the next click
  }
  return times;
}

/** The heading a button sits under: the last heading before it in the closest ancestor that has one. */
function headingOf(button: Element): string {
  for (let p = button.parentElement; p && p !== button.ownerDocument.body; p = p.parentElement) {
    const before = [...p.querySelectorAll('h1, h2, h3, h4, h5, [role="heading"], legend')].filter((h) => h.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (before.length) return before.at(-1)!.textContent?.trim() ?? '';
  }
  return '';
}

/** A section with no entry yet (Workday shows only "Add"): click the Add button under the heading that matches once. */
export function openEmptySection(words: string): boolean {
  const re = new RegExp(words, 'i');
  const button = [...document.querySelectorAll<HTMLElement>('button, [role="button"], a')].find((b) => isAdd(b) && re.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent} ${headingOf(b)}`));
  button?.click();
  return !!button;
}
