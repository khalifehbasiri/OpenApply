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

/**
 * - newAnswer: a question OpenApply does not know; remember the answer for it.
 * - wrongField: OpenApply filled it from a profile field, but the answer does not fit that field ("No" in a date).
 * - missingMapping / mappingCorrection: the answer equals another profile field's value.
 * - selfId: a self-identification question; saved to that section only when the user clicks.
 * - formatting, profileUpdate, missingValue, applicationAnswer: as named.
 */
export type EditKind = 'formatting' | 'mappingCorrection' | 'missingMapping' | 'applicationAnswer' | 'profileUpdate' | 'missingValue' | 'newAnswer' | 'wrongField' | 'selfId';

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
    case 'month':
    case 'date':
      return /\d/.test(text) ? text : undefined;
    case 'email':
      return text.includes('@') ? text : undefined;
    case 'phone':
      return text.replace(/\D/g, '').length >= 7 ? text : undefined;
    case 'url':
      return /\.\w/.test(text) ? text : undefined;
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
    // "Yes", "No" and "Decline" answer dozens of questions: they say nothing about which field a question is.
    if (k.length >= 2 && !/^(yes|no|decline|prefer not|i do not)\b/.test(k)) idx.set(k, [...(idx.get(k) ?? []), f.id]);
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

    const label = (id: string) => `“${getField(id)?.label ?? id}”`;
    if (!target) {
      if (elsewhere.length) out.push({ ...base, kind: 'missingMapping', suggestedTarget: elsewhere[0], explanation: `OpenApply did not recognize this question, but your answer matches ${label(elsewhere[0])} in your profile.` });
      else out.push({ ...base, kind: 'newAnswer', explanation: 'OpenApply did not recognize this question.' });
      continue;
    }
    const from = wrote !== undefined ? `OpenApply filled this from ${label(target)} in your profile` : `OpenApply matched this to ${label(target)} in your profile`;
    if (wrote !== undefined && (sameDigits(wrote, value) || comparable(wrote) === comparable(value))) {
      out.push({ ...base, kind: 'formatting', fieldId: target, before: wrote, explanation: `Same ${label(target)} as in your profile, written the way this site wants it.` });
      continue;
    }
    if (def?.section === 'selfId') {
      out.push({ ...base, kind: 'selfId', fieldId: target, before: wrote, explanation: `OpenApply matched this to ${label(target)} in your self-identification answers.` });
      continue;
    }
    if (elsewhere.length) {
      out.push({ ...base, kind: 'mappingCorrection', fieldId: target, suggestedTarget: elsewhere[0], before: wrote, explanation: `${from}, but your answer matches ${label(elsewhere[0])}.` });
      continue;
    }
    if (def && fromDisplay(def, value) === undefined) {
      out.push({ ...base, kind: 'wrongField', fieldId: target, before: wrote, explanation: `${from}, but "${value}" does not fit there, so that was the wrong field.` });
      continue;
    }
    if (!def || def.contextual || !policyOf(def).sync || r.match.openEnded) {
      out.push({ ...base, kind: 'applicationAnswer', fieldId: target, before: wrote, explanation: `${from}. Answers like this depend on the job, so your profile is not changed.` });
      continue;
    }
    out.push({
      ...base,
      kind: wrote === undefined ? 'missingValue' : 'profileUpdate',
      fieldId: target,
      before: wrote,
      explanation: wrote === undefined ? `${from}, which is still empty.` : `${from}.`,
    });
  }
  return out;
}
