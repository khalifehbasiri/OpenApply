// The last job posting each tab showed, so the application pages that follow it (which rarely
// carry the description) still know the job. Public posting text only; kept in memory
// (chrome.storage.session, cleared when the browser closes, unreadable by pages) and dropped
// when the tab closes.
import type { JobPosting } from '../../content/types';

const key = (tabId: number) => `job.${tabId}`;

/** One reading per frame, top frame first. Boards such as iCIMS put the posting in an iframe. */
export function mergeFrames(frames: JobPosting[]): JobPosting | null {
  const [top] = frames;
  if (!top) return null;
  const posting = frames.find((f) => f.source === 'json-ld');
  return posting && posting !== top ? { ...posting, url: top.url, host: top.host, likelyJob: true } : top;
}

/** Worth keeping for the application pages that follow: structured data, or a job page that names its country. */
export const isPosting = (j: JobPosting | null | undefined): boolean => !!j && (j.source === 'json-ld' || (!!j.likelyJob && j.countries.length > 0));

/** A posting on this page wins; on an application form, the posting this tab (or the tab that opened it) showed last. */
export function pickJob(here: JobPosting | null, recent?: JobPosting): JobPosting | null {
  if (isPosting(here)) return here;
  if (!here?.likelyJob) return null;
  return recent ?? here;
}

export const rememberJob = (tabId: number, job: JobPosting) => chrome.storage.session.set({ [key(tabId)]: job });

export const forgetJob = (tabId: number) => chrome.storage.session.remove(key(tabId));

export async function recallJob(tab: chrome.tabs.Tab): Promise<JobPosting | undefined> {
  const ids = [tab.id, tab.openerTabId].filter((id): id is number => id != null);
  const found = await chrome.storage.session.get(ids.map(key));
  return ids.map((id) => found[key(id)] as JobPosting | undefined).find(Boolean);
}
