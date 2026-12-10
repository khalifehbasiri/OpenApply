import type { ScannedField } from '../../content/types';
import { signatureOf, type KB, type Target } from '../learning/kb';
import type { Rec } from '../profile/types';
import { FIELDS, SECTIONS, getField, getSection, type FieldDef } from '../registry/fields';
import { hasPhrase, humanize, looksLikeQuestion, normalize } from './text';

export interface Candidate {
  target: Target;
  confidence: number;
}

export interface Match {
  target: Target | null;
  confidence: number;
  reason: string;
  alternatives: Candidate[];
  openEnded: boolean;
  sensitive: boolean;
}

export interface RecognizeContext {
  kb: KB;
  host: string;
  custom: Rec[];
}

export const MIN_CONFIDENCE = 0.45;

// Earlier sections win ties ("Start date" with no context means a job, not a degree).
const PRIORITY = ['personal', 'contact', 'address', 'links', 'work', 'education', 'workAuth', 'compensation', 'availability', 'preferences', 'documents'];
const rank = (section: string) => {
  const i = PRIORITY.indexOf(section);
  return i < 0 ? PRIORITY.length + SECTIONS.findIndex((s) => s.id === section) : i;
};

interface IndexEntry {
  alias: string;
  target: Target;
  section: string;
}

const GLOBAL_INDEX: IndexEntry[] = FIELDS.flatMap((f) => (f.aliases ?? []).map((a) => ({ alias: normalize(a), target: f.id, section: f.section }))).sort((a, b) => rank(a.section) - rank(b.section));

const AUTOCOMPLETE = new Map<string, string>();
for (const f of FIELDS) for (const t of f.autocomplete ?? []) AUTOCOMPLETE.set(t, f.id);
const AC_SKIP = new Set(['shipping', 'billing', 'home', 'work', 'mobile', 'fax', 'pager', 'on', 'off']);

const TYPE_HINTS: Partial<Record<ScannedField['kind'], string>> = { email: 'contact.email', tel: 'contact.phone' };

/** Can this kind of control hold this target's value? */
function compatible(kind: ScannedField['kind'], target: Target) {
  if (kind === 'password') return false;
  const f = getField(target);
  if (!f) return kind !== 'file'; // custom fields are text
  return (kind === 'file') === (f.type === 'file');
}

function scoreText(text: string, alias: string, question = false) {
  if (!text || !alias) return 0;
  if (text === alias) return 1;
  // A lone word inside a longer sentence is noise: "first" in "First Nations", "to" in "I agree to the terms",
  // "company" in a question about outside business activities.
  const words = text.split(' ').length;
  if (!alias.includes(' ') && words > 4 && (alias.length < 6 || (question && words > 6))) return 0;
  if (alias.length < 3 && words > 2) return 0; // "to" in "Eligibility to Work" is not an end date
  return hasPhrase(text, alias) ? 0.55 + 0.4 * (alias.length / text.length) : 0;
}

function aliasCandidates(field: ScannedField, index: IndexEntry[]): Map<Target, number> {
  const question = looksLikeQuestion(field.label);
  const texts: [string, number, boolean][] = [[normalize(field.label), 1, question]];
  // A full question names the field itself; its attribute name is generic ("Position_Specific_Questions_1" is not a job title).
  if (!(question && normalize(field.label).length > 15)) texts.push([normalize(field.placeholder), 0.85, false], [humanize(field.name), 0.75, false]);
  const context = normalize(field.context);
  const best = new Map<Target, number>();
  for (const e of index) {
    if (!compatible(field.kind, e.target)) continue;
    let s = Math.max(...texts.map(([t, w, q]) => scoreText(t, e.alias, q) * w));
    if (s === 0) continue;
    if (getSection(e.section)?.context?.some((w) => hasPhrase(context, w))) s += 0.06;
    if (s > (best.get(e.target) ?? 0)) best.set(e.target, s);
  }
  return best;
}

function finish(field: ScannedField, target: Target | null, confidence: number, reason: string, alternatives: Candidate[]): Match {
  const def: FieldDef | undefined = target ? getField(target) : undefined;
  const openEnded =
    target === 'openEnded' ||
    (!target && looksLikeQuestion(field.label) && normalize(field.label).length > 15) ||
    (field.kind === 'textarea' && target !== 'ignore' && (!target || (confidence < 0.75 && looksLikeQuestion(field.label))));
  return {
    target: openEnded && target !== 'openEnded' && confidence < 0.75 ? null : target,
    confidence: Math.min(1, Math.round(confidence * 100) / 100),
    reason,
    alternatives,
    openEnded,
    sensitive: def?.sensitivity === 'sensitive',
  };
}

/** Map one scanned control to a canonical field. Deterministic: same input, same answer. */
export function recognize(field: ScannedField, ctx: RecognizeContext): Match {
  if (field.kind === 'password') return finish(field, null, 0, 'Passwords are left to your password manager', []);

  // 1. Your own mappings (this site first, then everywhere).
  const sig = signatureOf(field);
  const learned = ctx.kb.mappings.find((m) => m.signature === sig && m.host === ctx.host) ?? ctx.kb.mappings.find((m) => m.signature === sig && !m.host);
  if (learned) return finish(field, learned.target, 1, learned.host ? 'You mapped this on this site' : 'You mapped this field', []);

  // 2. Aliases: global registry, your custom fields, and labels you taught it.
  const customIndex: IndexEntry[] = ctx.custom.flatMap((c) =>
    [c.label, ...((c.aliases as string[]) ?? [])].filter(Boolean).map((a) => ({ alias: normalize(String(a)), target: `custom:${c.id}`, section: 'custom' })),
  );
  const learnedIndex: IndexEntry[] = ctx.kb.mappings.filter((m) => !m.host && m.label && !['ignore', 'openEnded'].includes(m.target)).map((m) => ({ alias: m.label, target: m.target, section: getField(m.target)?.section ?? 'custom' }));
  const scores = aliasCandidates(field, [...learnedIndex, ...customIndex, ...GLOBAL_INDEX]);

  // 3. Autocomplete token and input type, as strong and weak signals.
  const ac = field.autocomplete.split(/\s+/).filter((t) => t && !t.startsWith('section-') && !AC_SKIP.has(t)).pop();
  if (ac && AUTOCOMPLETE.has(ac)) scores.set(AUTOCOMPLETE.get(ac)!, Math.max(scores.get(AUTOCOMPLETE.get(ac)!) ?? 0, 0.95));
  const hint = TYPE_HINTS[field.kind];
  if (hint && !scores.has(hint)) scores.set(hint, 0.6);

  const ranked = [...scores].map(([target, confidence]) => ({ target, confidence })).sort((a, b) => b.confidence - a.confidence);
  const top = ranked[0];
  const alternatives = ranked.slice(0, 5);
  if (!top || top.confidence < MIN_CONFIDENCE) return finish(field, null, top?.confidence ?? 0, 'Not recognized yet', alternatives);
  const why = ac && AUTOCOMPLETE.get(ac) === top.target ? 'Autocomplete attribute' : top.target.startsWith('custom:') ? 'Your custom field' : learnedIndex.some((e) => e.target === top.target) ? 'Learned label' : 'Label match';
  return finish(field, top.target, top.confidence, why, alternatives);
}
