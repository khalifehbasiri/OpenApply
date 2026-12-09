import type { ScannedField } from '../../content/types';
import type { FillRow } from '../autofill/resolve';
import { now, valueOf } from '../profile/model';
import type { Profile, Value } from '../profile/types';
import { profileStrings, redact } from '../privacy';
import { normalize } from '../recognition/text';
import { toCountryCode } from '../registry/countries';
import { FIELDS, getField, policyOf, type FieldDef } from '../registry/fields';
import { signatureOf, type KB, type Target, type TrainingExample } from './kb';

/** Remember what a field means. "site" applies on this host only; "everywhere" also teaches its label. */
export function addMapping(kb: KB, field: ScannedField, target: Target, host: string, scope: 'site' | 'everywhere', profile: Profile): KB {
  const signature = signatureOf(field);
  const mapHost = scope === 'site' ? host : undefined;
  const mappings = kb.mappings.filter((m) => !(m.signature === signature && m.host === mapHost));
  mappings.push({ signature, host: mapHost, target, label: normalize(field.label), createdAt: now() });
  const strings = profileStrings(profile);
  const example: TrainingExample = {
    host,
    label: redact(field.label, strings, { urls: true }),
    name: redact(field.name, strings, { urls: true }),
    kind: field.kind,
    context: redact(field.context, strings, { urls: true }),
    target: target.startsWith('custom:') ? 'custom' : target,
    createdAt: now(),
  };
  return { ...kb, mappings, examples: [...kb.examples.filter((e) => !(e.label === example.label && e.host === host)), example] };
}

export function removeMapping(kb: KB, signature: string, host?: string): KB {
  return { ...kb, mappings: kb.mappings.filter((m) => !(m.signature === signature && m.host === host)) };
}

export function addFormatRule(kb: KB, host: string, fieldId: string, example: string): KB {
  const pattern = example.replace(/\d/g, '#');
  return { ...kb, formats: [...kb.formats.filter((f) => !(f.host === host && f.fieldId === fieldId)), { host, fieldId, pattern, createdAt: now() }] };
}

export interface TrainingExport {
  format: 'openapply-training';
  version: 1;
  exportedAt: string;
  examples: TrainingExample[];
  formats: { host: string; fieldId: string; pattern: string }[];
}

/** Sanitized knowledge for developer review: labels and field ids only, never profile values or credentials. */
export function exportTraining(kb: KB, profile: Profile): TrainingExport {
  const strings = profileStrings(profile);
  const clean = (s: string) => redact(s, strings, { urls: true });
  return {
    format: 'openapply-training',
    version: 1,
    exportedAt: now(),
    examples: kb.examples.map((e) => ({ ...e, label: clean(e.label), name: clean(e.name), context: clean(e.context) })),
    formats: kb.formats.map(({ host, fieldId, pattern }) => ({ host, fieldId, pattern })),
  };
}

// --- learning from edits ----------------------------------------------------------

export type EditKind = 'formatting' | 'mappingCorrection' | 'missingMapping' | 'applicationAnswer' | 'profileUpdate' | 'missingValue' | 'openEnded';

export interface EditSuggestion {
  key: string;
  field: ScannedField;
  kind: EditKind;
  fieldId?: string;
  suggestedTarget?: string;
  before?: string;
  after: string;
  explanation: string;
}

/** The visible text of a field's current value (option labels, not option values). */
export function displayValue(f: ScannedField): string {
  if (f.kind === 'checkbox') return f.value === 'true' ? 'Yes' : '';
  const values = Array.isArray(f.value) ? f.value : [f.value];
  if (f.options.length) return values.map((v) => f.options.find((o) => o.value === v)?.label ?? '').filter(Boolean).join(', ');
  return values.join(', ').trim();
}

/** A field's value as the page shows it, turned back into what the profile stores ("No" -> NO, "Canada" -> CA). Undefined when it does not fit. */
export function fromDisplay(def: FieldDef, text: string): Value | undefined {
  const yes = /^(yes|y|true)\b/i.test(text.trim());
  const no = /^(no|n|false)\b/i.test(text.trim());
  switch (def.type) {
    case 'tristate':
      return yes ? 'YES' : no ? 'NO' : undefined;
    case 'boolean':
      return yes ? true : no ? false : undefined;
    case 'country':
      return toCountryCode(text);
    case 'number': {
      const n = Number(text.replace(/[^\d.]/g, ''));
      return /\d/.test(text) && Number.isFinite(n) ? n : undefined;
    }
    default:
      return text;
  }
}

const comparable = (s: string) => normalize(s);
const sameDigits = (a: string, b: string) => {
  const [x, y] = [a.replace(/\D/g, ''), b.replace(/\D/g, '')];
  return x.length >= 6 && x === y;
};

/** Normalized profile value -> field ids holding it (for spotting "you put the wrong field here"). */
const BACKUPS = new Set(FIELDS.map((f) => f.fallback));

function valueIndex(profile: Profile) {
  const idx = new Map<string, string[]>();
  for (const f of FIELDS) {
    // Yes/no answers are shared by dozens of fields: they say nothing about which one a field is.
    if (['list', 'bullets', 'file', 'longtext', 'tristate', 'boolean'].includes(f.type) || BACKUPS.has(f.id)) continue;
    const v: Value = valueOf(profile, f.id, 0);
    if (v == null || v === '' || Array.isArray(v)) continue;
    const k = comparable(String(v));
    if (k.length >= 2) idx.set(k, [...(idx.get(k) ?? []), f.id]);
  }
  return idx;
}

/**
 * Compare what we filled with what the user left on the page and decide what each edit means.
 * Fields the user filled themselves count too, typed or picked from a list.
 * Nothing is applied here: the panel shows these as suggestions to accept or dismiss.
 */
export function classifyEdits(rows: FillRow[], after: ScannedField[], filled: Map<string, string>, profile: Profile): EditSuggestion[] {
  const idx = valueIndex(profile);
  const out: EditSuggestion[] = [];
  for (const r of rows) {
    const now = after.find((f) => f.key === r.field.key);
    if (!now || now.kind === 'password' || now.kind === 'file') continue;
    const value = displayValue(now);
    const wrote = filled.get(r.field.key);
    if (!value || value === wrote || value === displayValue(r.field)) continue;
    if (wrote === undefined && r.display && comparable(r.display) === comparable(value)) continue; // what the profile already says
    const base = { key: r.field.key, field: now, after: value };
    const target = r.match.target && r.match.target !== 'ignore' ? r.match.target : undefined;
    const def = target ? getField(target) : undefined;
    const elsewhere = (idx.get(comparable(value)) ?? []).filter((id) => id !== target);

    if (!target) {
      if (elsewhere.length) out.push({ ...base, kind: 'missingMapping', suggestedTarget: elsewhere[0], explanation: `Matches your ${getField(elsewhere[0])!.label.toLowerCase()}. Map this field to it?` });
      else if (r.match.openEnded) out.push({ ...base, kind: 'openEnded', explanation: 'Save this answer for similar questions?' });
      else out.push({ ...base, kind: 'missingMapping', explanation: 'Unknown field. Map it to a profile field or save it as a custom field.' });
      continue;
    }
    if (wrote !== undefined && (sameDigits(wrote, value) || comparable(wrote) === comparable(value))) {
      out.push({ ...base, kind: 'formatting', fieldId: target, before: wrote, explanation: 'Same value, different format. Remember this format for this site?' });
      continue;
    }
    if (elsewhere.length) {
      out.push({ ...base, kind: 'mappingCorrection', fieldId: target, suggestedTarget: elsewhere[0], before: wrote, explanation: `Looks like your ${getField(elsewhere[0])!.label.toLowerCase()}, not ${def?.label.toLowerCase() ?? target}. Fix the mapping?` });
      continue;
    }
    if (!def || def.contextual || !policyOf(def).sync || r.match.openEnded || fromDisplay(def, value) === undefined) {
      out.push({ ...base, kind: r.match.openEnded ? 'openEnded' : 'applicationAnswer', fieldId: target, before: wrote, explanation: 'Specific to this application. Save it with the application, not your profile?' });
      continue;
    }
    out.push({
      ...base,
      kind: wrote === undefined ? 'missingValue' : 'profileUpdate',
      fieldId: target,
      before: wrote,
      explanation: wrote === undefined ? `Your profile has no ${def.label.toLowerCase()}. Add it?` : `Update your saved ${def.label.toLowerCase()}?`,
    });
  }
  return out;
}
