// Bridge to the active tab. The content script is injected only when the user acts here.
import type { FillInstruction, FillResult, JobPosting, ScannedField } from '../content/types';
import { mergeFrames } from '../core/job/recent';
import { isFramed } from '../ui/editor-link';

type Api = { scan: () => Promise<ScannedField[]>; addEntries: (k: string, n: number, w: string) => Promise<number>; openEmptySection: (w: string) => boolean; fill: (i: FillInstruction[]) => Promise<FillResult[]>; reveal: (k: string) => boolean; job: () => JobPosting; openEditor: (url: string) => Promise<boolean> };
type Win = { __openapply?: Api };

export class PageError extends Error {}

/** The tab the panel works on: its own tab when docked in a page, the active tab in Chrome's side panel. */
export async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  if (isFramed()) return chrome.tabs.getCurrent();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function inject(tabId: number) {
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
  } catch {
    throw new PageError('OpenApply cannot run on this page (browser pages and the extension store are off limits).');
  }
}

export async function scanTab(tabId: number): Promise<ScannedField[]> {
  await inject(tabId);
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => (globalThis as Win).__openapply?.scan() ?? [] });
  return results.flatMap((r) => ((r.result as ScannedField[] | undefined) ?? []).map((f) => ({ ...f, frameId: r.frameId })));
}

export async function jobFromTab(tabId: number): Promise<JobPosting | null> {
  await inject(tabId);
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => (globalThis as Win).__openapply?.job() ?? null });
  results.sort((a, b) => Number(b.frameId === 0) - Number(a.frameId === 0));
  return mergeFrames(results.map((r) => r.result as JobPosting | null).filter((j): j is JobPosting => !!j));
}

/** Open more entries in a repeatable section with its own Add button. Returns how many were added. */
export async function addEntriesTab(tabId: number, frameId: number, key: string, times: number, words: string): Promise<number> {
  const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: (k: string, n: number, w: string) => (globalThis as Win).__openapply?.addEntries(k, n, w) ?? 0, args: [key, times, words] });
  return (r?.result as number | undefined) ?? 0;
}

/** Click the Add button of a section that has no entry yet, in whichever frame has it. */
export async function openEmptySectionTab(tabId: number, words: string): Promise<boolean> {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: (w: string) => (globalThis as Win).__openapply?.openEmptySection(w) ?? false, args: [words] });
  return results.some((r) => r.result === true);
}

/** Write approved values, frame by frame. Returns one result per instruction. */
export async function fillTab(tabId: number, items: { frameId: number; instruction: FillInstruction }[]): Promise<FillResult[]> {
  const byFrame = new Map<number, FillInstruction[]>();
  for (const { frameId, instruction } of items) byFrame.set(frameId, [...(byFrame.get(frameId) ?? []), instruction]);
  const out: FillResult[] = [];
  for (const [frameId, instructions] of byFrame) {
    const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: (i: FillInstruction[]) => (globalThis as Win).__openapply?.fill(i) ?? [], args: [instructions] });
    out.push(...((r?.result as FillResult[] | undefined) ?? instructions.map((i) => ({ key: i.key, ok: false, reason: 'Frame is gone' }))));
  }
  return out;
}

export async function revealField(tabId: number, frameId: number, key: string) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: (k: string) => (globalThis as Win).__openapply?.reveal(k) ?? false, args: [key] });
}

/** Shows the editor over the page. False on pages extensions cannot touch, or if it did not load. */
export async function showEditorInPage(tabId: number, url: string): Promise<boolean> {
  try {
    await inject(tabId);
    const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: (u: string) => (globalThis as Win).__openapply?.openEditor(u) ?? false, args: [url] });
    return r?.result === true;
  } catch {
    return false;
  }
}
