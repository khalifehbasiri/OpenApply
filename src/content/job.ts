import { countriesIn, toCountryCode } from '../core/registry/countries';
import { looksLikeJobPage } from './detect';
import type { JobPosting } from './types';

type Json = Record<string, unknown>;

/** Posting HTML as plain text, keeping headings, paragraphs and list items on their own lines. */
function htmlToText(html: string) {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  body.querySelectorAll('li').forEach((li) => li.prepend('- '));
  body.querySelectorAll('p, br, li, div, tr, h1, h2, h3, h4, h5, h6').forEach((el) => el.after('\n'));
  return (body.textContent ?? '').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const arr = <T>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);

function findPosting(node: unknown): Json | undefined {
  for (const n of arr(node as Json | Json[])) {
    if (!n || typeof n !== 'object') continue;
    if (arr(n['@type'] as string | string[]).includes('JobPosting')) return n;
    const inner = findPosting(n['@graph']);
    if (inner) return inner;
  }
  return undefined;
}

function fromJsonLd(doc: Document): Partial<JobPosting> | undefined {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(s.textContent ?? '');
    } catch {
      continue;
    }
    const p = findPosting(data);
    if (!p) continue;
    const org = p.hiringOrganization as Json | undefined;
    const addresses = arr(p.jobLocation as Json | Json[]).map((l) => (l?.address ?? l) as Json);
    const countries = [
      ...addresses.map((a) => toCountryCode(str((a?.addressCountry as Json)?.name) ?? str(a?.addressCountry) ?? '')),
      ...arr(p.applicantLocationRequirements as Json | Json[]).map((r) => toCountryCode(str(r?.name) ?? '')),
    ].filter((c): c is string => !!c);
    const salary = p.baseSalary as Json | undefined;
    const value = salary?.value as Json | number | undefined;
    return {
      source: 'json-ld',
      title: str(p.title),
      company: str(org?.name) ?? str(p.hiringOrganization),
      location: addresses.map((a) => [str(a?.addressLocality), str(a?.addressRegion), str(a?.addressCountry)].filter(Boolean).join(', ')).filter(Boolean).join(' / ') || undefined,
      countries: [...new Set(countries)],
      remote: p.jobLocationType === 'TELECOMMUTE' || undefined,
      employmentType: arr(p.employmentType as string | string[]).join(', ') || undefined,
      salary: salary
        ? {
            currency: str(salary.currency),
            min: Number((value as Json)?.minValue ?? (typeof value === 'number' ? value : (value as Json)?.value)) || undefined,
            max: Number((value as Json)?.maxValue) || undefined,
            unit: str((value as Json)?.unitText),
          }
        : undefined,
      datePosted: str(p.datePosted),
      description: htmlToText(str(p.description) ?? ''),
    };
  }
  return undefined;
}

const SALARY = /(?:[$€£]|USD|CAD|EUR|GBP|AUD)\s?\d[\d,.]*\s?[kK]?(?:\s?(?:-|–|to)\s?(?:[$€£]|USD|CAD|EUR|GBP|AUD)?\s?\d[\d,.]*\s?[kK]?)?(?:\s?(?:per|\/)\s?(?:year|yr|hour|hr|annum|month))?/;

/** Countries from the title and heading, else the first short line naming one, like a location line "North Vancouver, Canada". */
function pageCountries(doc: Document, pageText: string): string[] {
  const top = countriesIn(doc.title + ' ' + (doc.querySelector('h1')?.textContent ?? ''));
  if (top.length) return top;
  // On an application form, short lines are field values ("Other – Outside Canada" in a phone picker), not the job's location.
  if (doc.querySelector('form input:not([type="hidden"]), form select, form textarea')) return [];
  for (const line of pageText.split('\n')) {
    const l = line.trim();
    if (l.length > 2 && l.length <= 60) {
      const found = countriesIn(l);
      if (found.length) return found;
    }
  }
  return [];
}

/** Job posting details from structured data, falling back to the visible page. */
export function extractJob(doc: Document = document, url = location.href): JobPosting {
  const ld = fromJsonLd(doc);
  const main = doc.querySelector('main, article, [role="main"]') ?? doc.body;
  const pageText = (main as HTMLElement).innerText ?? main.textContent ?? '';
  const description = (ld?.description || pageText).slice(0, 30_000);
  const salaryText = description.match(SALARY)?.[0];
  return {
    url,
    host: new URL(url).host,
    source: 'page',
    title: doc.querySelector('h1')?.textContent?.trim() || doc.title,
    countries: ld?.countries?.length ? ld.countries : pageCountries(doc, pageText),
    ...ld,
    description,
    salary: ld?.salary ?? (salaryText ? { text: salaryText } : undefined),
    likelyJob: looksLikeJobPage(doc, url),
  } as JobPosting;
}
