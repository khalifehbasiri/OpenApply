import { valueOf } from './profile/model';
import type { Profile, Value } from './profile/types';
import { FIELDS } from './registry/fields';

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
const PHONE = /(?:\+?\d[\s().-]*){7,15}\d/g;
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;

const flat = (v: Value): string[] => (v == null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

/** Every string value in the given sections (all sections by default), longest first. */
export function profileStrings(p: Profile, sections?: string[], minLength = 3): string[] {
  const wanted = (s: string) => !sections || sections.includes(s);
  const out = new Set<string>();
  for (const [section, data] of Object.entries(p.data)) if (wanted(section)) for (const v of Object.values(data)) flat(v).forEach((s) => out.add(s.trim()));
  for (const [section, list] of Object.entries(p.lists)) if (wanted(section)) for (const r of list) for (const [k, v] of Object.entries(r)) if (k !== 'id') flat(v).forEach((s) => out.add(s.trim()));
  // Derived values such as the full name.
  for (const f of FIELDS) if (f.computed && wanted(f.section) && f.type !== 'list') flat(valueOf(p, f.id)).forEach((s) => out.add(s.trim()));
  return [...out].filter((s) => s.length >= minLength && !/^(true|false|yes|no|unknown)$/i.test(s)).sort((a, b) => b.length - a.length);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Remove known personal strings plus anything shaped like an email, phone number or (optionally) a URL. */
export function redact(text: string, strings: string[], opts: { urls?: boolean } = {}): string {
  let out = text.replace(EMAIL, '[email]');
  if (opts.urls) out = out.replace(URL_RE, '[link]');
  for (const s of strings) out = out.replace(new RegExp(`(?<![\\w])${escape(s)}(?![\\w])`, 'gi'), '[redacted]');
  return out.replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 7 ? '[phone]' : m));
}

/** Identity and contact data that never goes into prompts by default. */
export const PROMPT_REDACT_SECTIONS = ['personal', 'contact', 'address', 'references', 'registration', 'selfId', 'workAuth'];
