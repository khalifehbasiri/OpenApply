import { COUNTRIES } from '../registry/countries';
import { FIELDS, SECTIONS, getField, getSection, type FieldDef } from '../registry/fields';
import type { Profile, ProvenanceSource, Rec, Value } from './types';

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
export const now = () => new Date().toISOString();

export const isEmpty = (v: Value) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

export function emptyProfile(): Profile {
  return {
    version: 1,
    data: Object.fromEntries(SECTIONS.filter((s) => !s.list).map((s) => [s.id, {}])),
    lists: Object.fromEntries(SECTIONS.filter((s) => s.list).map((s) => [s.id, []])),
    provenance: {},
    updatedAt: now(),
  };
}

/** Fill in sections added to the registry after this profile was saved. */
export function upgradeProfile(p: Profile): Profile {
  const base = emptyProfile();
  return { ...base, ...p, data: { ...base.data, ...p.data }, lists: { ...base.lists, ...p.lists } };
}

export const records = (p: Profile, section: string): Rec[] => p.lists[section] ?? [];

/** Stored value, or the derived value when nothing is stored. Index selects the list record. */
export function valueOf(p: Profile, fieldId: string, index = 0): Value {
  const f = getField(fieldId);
  if (!f) return undefined;
  const stored = f.computed ? undefined : getSection(f.section)?.list ? p.lists[f.section]?.[index]?.[f.key] : p.data[f.section]?.[f.key];
  return isEmpty(stored) ? f.derive?.(p, index) : stored;
}

export function setValue(p: Profile, fieldId: string, value: Value, recordId?: string, source: ProvenanceSource = 'manual', documentId?: string): Profile {
  const f = getField(fieldId);
  if (!f || f.computed) throw new Error(`Cannot set ${fieldId}`);
  const next = structuredClone(p);
  if (getSection(f.section)?.list) {
    const r = next.lists[f.section]?.find((x) => x.id === recordId);
    if (!r) throw new Error(`No ${f.section} record ${recordId}`);
    r[f.key] = value;
  } else {
    (next.data[f.section] ??= {})[f.key] = value;
  }
  const key = recordId ? `${f.section}:${recordId}` : fieldId;
  stamp(next, key, source, documentId);
  if (source === 'manual') unflag(next, key, f.key);
  return next;
}

export function stamp(p: Profile, key: string, source: ProvenanceSource, documentId?: string) {
  const t = now();
  const prev = p.provenance[key];
  p.provenance[key] = { source, addedAt: prev?.addedAt ?? t, updatedAt: t, confirmedAt: source === 'manual' ? t : prev?.confirmedAt, documentId: documentId ?? prev?.documentId, review: prev?.review };
  p.updatedAt = t;
}

const unflag = (p: Profile, key: string, field: string) => {
  const prov = p.provenance[key];
  if (prov?.review) prov.review = prov.review.filter((k) => k !== field);
};

/** The user checked a flagged field and it is right. */
export function confirmField(p: Profile, section: string, recordId: string, field: string): Profile {
  const next = structuredClone(p);
  unflag(next, `${section}:${recordId}`, field);
  return next;
}

/** Why each flagged field of a record needs a look; empty when nothing does. */
export function reviewNotes(p: Profile, section: string, r: Rec): Record<string, string> {
  return Object.fromEntries(
    (p.provenance[`${section}:${r.id}`]?.review ?? []).map((k) => [
      k,
      isEmpty(r[k]) ? 'Not found on your resume. Add it if applications ask for it.' : k === 'start' || k === 'end' ? 'Only the year is on your resume: check the month.' : 'Read from your resume: check it is right.',
    ]),
  );
}

/** Flagged fields across records, optionally only in some sections. */
export const reviewCount = (p: Profile, sections = Object.keys(p.lists)) =>
  sections.reduce((n, s) => n + records(p, s).reduce((m, r) => m + Object.keys(reviewNotes(p, s, r)).length, 0), 0);

/** Bullet points from a stored value; older profiles kept them as one text with a line per bullet. */
export const asBullets = (v: Value): string[] =>
  (Array.isArray(v) ? v.map(String) : String(v ?? '').split('\n')).map((b) => b.replace(/^\s*[-–•*]\s*/, '').trim()).filter(Boolean);

export function recordTitle(section: string, r: Rec): string {
  const keys = getSection(section)?.titleKeys ?? [];
  const parts = keys.map((k) => r[k]).filter((v) => !isEmpty(v)).map(String);
  if (section === 'workAuth' || section === 'compensationContexts') parts[0] &&= COUNTRIES.find((c) => c.code === parts[0])?.name ?? parts[0];
  return parts.join(section === 'work' ? ' at ' : ' · ') || 'Untitled';
}

// --- validation (driven by field type) ---
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s().-]{6,20}$/;

export function validateValue(f: FieldDef, v: Value): string | undefined {
  if (isEmpty(v)) return undefined; // required-on-a-website never means required here
  const s = String(v).trim();
  switch (f.type) {
    case 'email':
      return EMAIL.test(s) ? undefined : 'Enter a valid email address.';
    case 'phone':
      return PHONE.test(s) && s.replace(/\D/g, '').length >= 6 ? undefined : 'Enter a valid phone number.';
    case 'url':
      try {
        return /^https?:$/.test(new URL(s).protocol) ? undefined : 'Use an http(s) link.';
      } catch {
        return 'Enter a full link, starting with https://';
      }
    case 'month':
      return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? undefined : 'Use year and month.';
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? undefined : 'Enter a valid date.';
    case 'number':
      return Number.isFinite(Number(s)) ? undefined : 'Enter a number.';
    case 'country':
      return COUNTRIES.some((c) => c.code === s) ? undefined : 'Choose a country from the list.';
  }
  if (f.id === 'contact.phoneCountryCode' && !/^\+\d{1,4}$/.test(s)) return 'Use + and digits, e.g. +44.';
  return undefined;
}

/** Errors keyed by field id, or "fieldId#recordId" for list records. */
export function validateProfile(p: Profile): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of FIELDS) {
    if (f.computed) continue;
    if (getSection(f.section)?.list) {
      for (const r of records(p, f.section)) {
        const e = validateValue(f, r[f.key]);
        if (e) errors[`${f.id}#${r.id}`] = e;
      }
    } else {
      const e = validateValue(f, p.data[f.section]?.[f.key]);
      if (e) errors[f.id] = e;
    }
  }
  for (const r of records(p, 'workAuth')) {
    if (records(p, 'workAuth').filter((x) => x.country && x.country === r.country).length > 1) errors[`workAuth.country#${r.id}`] = 'Only one record per country.';
  }
  return errors;
}

/** Profile completion over core fields. Optional and sensitive disclosures never count against it. */
/** Core items filled, and the missing ones with the editor page (and field) to add each. */
export function completion(p: Profile) {
  const missing: { label: string; page: string; field?: string }[] = [];
  let total = 0;
  const check = (ok: boolean, label: string, section: string, field?: string) => {
    total++;
    if (!ok) missing.push({ label, page: getSection(section)?.page ?? section, field });
  };
  const listsCounted = new Set<string>();
  for (const f of FIELDS.filter((x) => x.core && x.sensitivity !== 'sensitive')) {
    const s = getSection(f.section);
    if (s?.list) {
      if (!listsCounted.has(f.section)) check(records(p, f.section).length > 0, s.label, f.section);
      listsCounted.add(f.section);
    } else check(!isEmpty(valueOf(p, f.id)), f.label, f.section, f.id);
  }
  check(records(p, 'skills').length > 0, 'Skills', 'skills');
  check(records(p, 'workAuth').length > 0, 'Work authorization', 'workAuth');
  const done = total - missing.length;
  return { done, total, percent: Math.round((done / total) * 100), missing };
}
