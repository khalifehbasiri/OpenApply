// Repeatable sections ("Employment History", "Education"): open one entry per saved record with the section's own Add button.
import { elementFor, visible } from './scan';

const ADD = /^\s*\+?\s*add\b/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The Add button of the section a field belongs to: the closest ancestor holding Add buttons decides.
 * Several there (one form, many sections): only one whose words match the section's. Never a submit button.
 */
export function addButtonFor(field: Element, words: RegExp): HTMLElement | null {
  for (let p = field.parentElement; p && p !== field.ownerDocument.body; p = p.parentElement) {
    const adds = [...p.querySelectorAll<HTMLElement>('button, [role="button"], a')].filter(
      (b) => ADD.test(b.textContent ?? '') && (b as HTMLButtonElement).type !== 'submit' && !(b as HTMLButtonElement).disabled && visible(b),
    );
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
