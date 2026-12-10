import type { FillInstruction, ScannedField, ScannedOption } from '../../content/types';
import { findAnswer, type SavedAnswer } from '../applications';
import { pickDocument, type DocumentKind, type DocumentMeta } from '../documents/documents';
import type { KB } from '../learning/kb';
import { asBullets, isEmpty, records, valueOf } from '../profile/model';
import type { Profile, Rec, Value } from '../profile/types';
import type { Match } from '../recognition/recognize';
import { hasPhrase, looksLikeQuestion, normalize, stem } from '../recognition/text';
import { COUNTRY_CURRENCY, countriesIn, countryName, otherRegionForm, toCountryCode } from '../registry/countries';
import { getField, getSection, policyOf, type FieldDef } from '../registry/fields';
import { lookupSkill } from '../registry/skills';
import type { Settings } from '../settings';

export interface JobContext {
  host: string;
  country?: string;
  currency?: string;
  title?: string;
  company?: string;
  employmentType?: string;
}

export type RowStatus = 'ready' | 'confirm' | 'empty' | 'unknown' | 'skipped' | 'openEnded' | 'ambiguous';

export interface FillRow {
  field: ScannedField;
  match: Match;
  status: RowStatus;
  /** Human-readable value that will be written. */
  display?: string;
  instruction?: FillInstruction;
  /** Upload fields: the document to attach (loaded at fill time). */
  docId?: string;
  note?: string;
  selected: boolean;
}

export interface ResolveContext {
  profile: Profile;
  settings: Settings;
  job: JobContext;
  kb: KB;
  docs: DocumentMeta[];
  answers: SavedAnswer[];
}

const PLACEHOLDER_OPTION = /^(select|choose|please select|please choose|none selected|--+|-|\s*)$/;
const DOC_KIND: Record<string, DocumentKind> = { 'documents.resume': 'resume', 'documents.coverLetter': 'cover_letter', 'documents.transcript': 'transcript' };

// --- option matching -------------------------------------------------------------

const realOptions = (options: ScannedOption[]) => options.filter((o) => o.value !== '' && !PLACEHOLDER_OPTION.test(normalize(o.label)));

// Answers forms word differently, in one place (normalized). Tried only when the saved wording matches no option.
const SAME_ANSWER = [
  ['man', 'male'],
  ['woman', 'female'],
  ['non binary', 'nonbinary', 'non binary non conforming'],
  ['decline to self identify', 'prefer not to say', 'prefer not to answer', 'prefer not to disclose', 'decline to answer', 'don t want to disclose', 'do not wish to disclose', 'i don t wish to answer', 'not specified'],
];

/** Best option for a value: exact > option contains value > value contains option. Ambiguity returns null. */
export function matchOption(options: ScannedOption[], value: string): ScannedOption | null {
  const direct = matchWording(options, value);
  if (direct) return direct;
  const group = SAME_ANSWER.find((g) => g.includes(normalize(value)));
  for (const other of group ?? []) {
    const o = matchWording(options, other);
    if (o) return o;
  }
  return null;
}

function matchWording(options: ScannedOption[], value: string): ScannedOption | null {
  const v = normalize(value);
  if (!v) return null;
  const scored = realOptions(options)
    .map((o) => {
      const l = normalize(o.label);
      const ov = normalize(o.value);
      const s = l === v || ov === v ? 3 : stem(l) === stem(v) ? 2.9 : hasPhrase(l, v) ? 2 + v.length / l.length : l.length >= 3 && hasPhrase(v, l) ? 1 + l.length / v.length : 0;
      return { o, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  if (!scored.length || (scored[1] && scored[1].s === scored[0].s)) return null;
  return scored[0].o;
}

// Every way forms word yes and no, in one place. Checked on normalized labels ("I haven't" -> "i haven t").
const NO_WORDS = /^(no|n|false|none|never)\b|\b(not|never|haven t|havent|hasn t|don t|dont|didn t|didnt|wasn t|weren t|am not|have not|do not|did not|was not|were not|no longer)\b/;
const YES_WORDS = /^(yes|y|true)\b|\b(i have|i am|i do|i did|i was|i currently|i previously|currently|previously|formerly|current|former|past|previous)\b/;

/** The yes or no option, however it is worded. `prefer` breaks ties between several yes options ("current" vs "former"). */
export function yesNo(options: ScannedOption[], yes: boolean, prefer?: RegExp): ScannedOption | null {
  const side = realOptions(options).filter((o) => {
    const l = normalize(o.label);
    const no = NO_WORDS.test(l);
    return yes ? !no && YES_WORDS.test(l) : no;
  });
  if (side.length <= 1) return side[0] ?? null;
  const preferred = prefer ? side.filter((o) => prefer.test(normalize(o.label))) : [];
  if (preferred.length === 1) return preferred[0];
  const plain = side.filter((o) => /^(yes|no)$/.test(normalize(o.label)));
  return plain.length === 1 ? plain[0] : null;
}

/** Do you live where the question asks? Yes when your city, province or country is in it ("outside" flips it). */
export function residesIn(profile: Profile, question: string): { value?: 'YES' | 'NO'; note?: string } {
  const a = profile.data.address ?? {};
  const places = [a.city, a.region, a.country && countryName(String(a.country))].map((v) => normalize(String(v ?? ''))).filter((v) => v.length >= 2);
  if (!places.length) return { note: 'No address saved' };
  const q = normalize(question);
  const here = places.find((pl) => hasPhrase(q, pl));
  const outside = /\b(outside|out of)\b/.test(q);
  const yes = !!here !== outside;
  return { value: yes ? 'YES' : 'NO', note: here ? `You live in ${a.city ?? here}` : `You live in ${a.city ?? places[0]}, not the place asked about` };
}

const COMPANY_SUFFIX = /\b(inc|incorporated|ltd|limited|llc|llp|corp|corporation|co|company|plc|gmbh|ag|sa|ulc|group|holdings|the)\b/g;
const companyKey = (name: unknown) => normalize(String(name ?? '')).replace(COMPANY_SUFFIX, ' ').replace(/\s+/g, ' ').trim();

/** Did you work at the hiring company? From your work history: the job's company, or a past employer named in the question. */
export function workedHere(profile: Profile, company: string | undefined, question: string): { value?: 'YES' | 'NO'; current?: boolean; note?: string } {
  const jobs = records(profile, 'work').filter((r) => companyKey(r.company));
  const target = companyKey(company);
  const q = normalize(question);
  const hits = jobs.filter((r) => {
    const c = companyKey(r.company);
    return (target && (c === target || hasPhrase(c, target) || hasPhrase(target, c))) || (c.length >= 3 && hasPhrase(q, c));
  });
  if (hits.length) {
    const current = hits.some((r) => r.current === true || isEmpty(r.end));
    return { value: 'YES', current, note: `You worked at ${hits[0].company}` };
  }
  if (!target) return { note: 'Which company is hiring? Not found on this page, so answer it yourself.' };
  return { value: 'NO', note: `${company} is not in your work history` };
}

function matchCountry(options: ScannedOption[], code: string) {
  return realOptions(options).find((o) => o.value.toUpperCase() === code || toCountryCode(o.label) === code) ?? null;
}

function matchSkills(options: ScannedOption[], skills: Rec[]): ScannedOption[] {
  const picked = new Map<string, ScannedOption>();
  for (const s of skills) {
    const canonical = lookupSkill(String(s.name));
    const terms = new Set([s.name, ...((s.aliases as string[]) ?? []), ...(canonical ? [canonical.name, ...canonical.aliases] : [])].map((t) => normalize(String(t))));
    // Exact names and approved aliases only: never "Java" for "JavaScript".
    const o = realOptions(options).find((x) => terms.has(normalize(x.label)) || terms.has(normalize(x.value)));
    if (o) picked.set(o.value, o);
  }
  return [...picked.values()];
}

// --- value formatting -----------------------------------------------------------

const digits = (s: string) => s.replace(/\D/g, '');

export function applyPattern(value: string, pattern: string): string | undefined {
  const d = digits(value);
  if ((pattern.match(/#/g) ?? []).length !== d.length) return undefined;
  let i = 0;
  return pattern.replace(/#/g, () => d[i++]);
}

function formatDate(iso: string, field: ScannedField) {
  const [y, m, d] = iso.split('-');
  const hint = normalize(field.placeholder + ' ' + field.label);
  if (/mm dd yyyy/.test(hint)) return `${m}/${d}/${y}`;
  if (/dd mm yyyy/.test(hint)) return `${d}/${m}/${y}`;
  return iso;
}

function formatMonth(ym: string, field: ScannedField) {
  const [y, m] = ym.split('-');
  const hint = normalize(field.label + ' ' + field.placeholder);
  if (/\byear\b/.test(hint) && !/\bmonth\b/.test(hint)) return y;
  if (/\bmonth\b/.test(hint) && !/\byear\b|yyyy|\d/.test(hint)) return m; // a box for the month alone (Workday)
  return `${m}/${y}`;
}

const asText = (def: FieldDef, v: Value): string => {
  if (def.type === 'bullets') return asBullets(v).map((b) => `• ${b}`).join('\n'); // one text box gets a line per bullet
  if (Array.isArray(v)) return v.join(', ');
  if (def.type === 'tristate') return v === 'YES' ? 'Yes' : v === 'NO' ? 'No' : '';
  if (def.type === 'boolean') return v ? 'Yes' : 'No';
  if (def.type === 'country') return countryName(String(v));
  return String(v);
};

// --- context-dependent values ---------------------------------------------------

/** Index of the work authorization record for this question, or a reason it is unclear. */
function workAuthIndex(field: ScannedField, ctx: ResolveContext): { index?: number; note?: string; ambiguous?: boolean } {
  const inQuestion = countriesIn(`${field.label} ${field.context}`);
  if (inQuestion.length > 1) return { ambiguous: true, note: `The question mentions ${inQuestion.map(countryName).join(' and ')}. Answer it yourself.` };
  const country = inQuestion[0] ?? ctx.job.country;
  if (!country) return { ambiguous: true, note: 'Which country is this about? Set the job country at the top of the panel.' };
  const index = records(ctx.profile, 'workAuth').findIndex((r) => r.country === country);
  return index < 0 ? { note: `No work authorization saved for ${countryName(country)}.` } : { index };
}

/** Salary value only when the saved expectation clearly applies to this job. */
function compensation(def: FieldDef, ctx: ResolveContext): { value?: Value; note?: string; clear: boolean } {
  const { job, profile } = ctx;
  const jobCurrency = job.currency ?? (job.country ? COUNTRY_CURRENCY[job.country] : undefined);
  const title = normalize(job.title);
  const contexts = records(profile, 'compensationContexts')
    .map((r) => {
      const checks = [r.country ? r.country === job.country : null, r.role ? !!title && hasPhrase(title, normalize(String(r.role))) : null, r.employmentType ? normalize(job.employmentType).includes(normalize(String(r.employmentType)).split(' ')[0]) : null].filter((c) => c !== null);
      return { r, ok: checks.length > 0 && checks.every(Boolean), n: checks.length };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.n - a.n);
  const key = def.key === 'range' ? null : def.key;
  if (contexts[0]) {
    const r = contexts[0].r;
    const value = key ? r[key] : r.min && r.max ? `${r.min}-${r.max}${r.currency ? ` ${r.currency}` : ''}` : undefined;
    return { value, clear: true, note: 'Context-specific expectation' };
  }
  if (def.key === 'current') return { value: valueOf(profile, def.id), clear: false, note: 'Current salary: some jurisdictions forbid asking' };
  const currency = profile.data.compensation?.currency as string | undefined;
  if (jobCurrency && currency && jobCurrency !== currency) return { clear: false, note: `Your saved expectation is in ${currency}; this job pays in ${jobCurrency}.` };
  return { value: valueOf(profile, def.id), clear: !!jobCurrency && jobCurrency === currency };
}

// --- main -----------------------------------------------------------------------

function row(field: ScannedField, match: Match, status: RowStatus, extra: Partial<FillRow> = {}): FillRow {
  return { field, match, status, selected: false, ...extra };
}

/** Turn a stored value into an instruction this specific control accepts. */
function toInstruction(field: ScannedField, def: FieldDef | undefined, value: Value, ctx: ResolveContext, skills?: Rec[], prefer?: RegExp): { instruction?: FillInstruction; display?: string; note?: string; confirm?: boolean } {
  const key = field.key;
  const second = def?.fallback ? valueOf(ctx.profile, def.fallback) : undefined;
  const choice = ['select', 'radio', 'multiselect', 'checkboxGroup'].includes(field.kind);
  const multiple = field.kind === 'multiselect' || field.kind === 'checkboxGroup';

  if (choice) {
    if (multiple) {
      const pick = (v: Value) => (Array.isArray(v) ? v : [v]).map((x) => matchOption(field.options, String(x))).filter((o): o is ScannedOption => !!o);
      let opts = skills ? matchSkills(field.options, skills) : pick(value);
      if (!opts.length && second) opts = pick(second);
      return opts.length ? { instruction: { key, value: opts.map((o) => o.value) }, display: opts.map((o) => o.label).join(', ') } : { note: 'None of your values match the options' };
    }
    let opt: ScannedOption | null = null;
    if (def?.type === 'tristate' || def?.type === 'boolean') opt = value === 'UNKNOWN' ? null : yesNo(field.options, value === 'YES' || value === true, prefer);
    else if (!def && typeof value === 'string' && /^(yes|no)$/i.test(value.trim())) opt = matchOption(field.options, value) ?? yesNo(field.options, /^y/i.test(value.trim()));
    else if (def?.type === 'country') opt = matchCountry(field.options, String(value));
    else if (def?.id === 'contact.phoneCountryCode') {
      const pc = ctx.profile.data.contact?.phoneCountry as string | undefined;
      const withCode = realOptions(field.options).filter((o) => hasPhrase(normalize(o.label), normalize(String(value))) || o.value === value);
      opt = (pc && withCode.find((o) => toCountryCode(o.label.replace(/\(.*\)|\+\d+/g, '')) === pc)) || (withCode.length === 1 ? withCode[0] : null);
    } else {
      // Each saved answer in turn (a race list tries every entry), then the second choice.
      const answers = [value, second].filter((v): v is Value => !isEmpty(v)).flatMap((v) => (Array.isArray(v) ? v.map(String) : [asText(def ?? ({ type: 'text' } as FieldDef), v)]));
      if (def?.id === 'address.region') answers.push(...answers.map(otherRegionForm).filter((x): x is string => !!x));
      opt = answers.map((a) => matchOption(field.options, a)).find(Boolean) ?? null;
    }
    return opt ? { instruction: { key, value: opt.value }, display: opt.label } : { note: `No option matches "${asText(def ?? ({ type: 'text' } as FieldDef), value)}"` };
  }

  if (field.kind === 'checkbox') {
    if (def?.type === 'tristate') return value === 'UNKNOWN' ? { note: 'Saved as "not sure"' } : { instruction: { key, value: value === 'YES' }, display: value === 'YES' ? 'Checked' : 'Unchecked' };
    if (def?.type === 'boolean') return { instruction: { key, value: !!value }, display: value ? 'Checked' : 'Unchecked' };
    return { note: 'Checkbox does not match a yes/no field' };
  }

  // A skill picker (Workday's "Type to Add Skills"): each skill is searched and picked on its own.
  if (def?.id === 'skills.all' && Array.isArray(value) && /\b(type|add|search|select)\b/i.test(`${field.label} ${field.placeholder}`))
    return { instruction: { key, value: value.map(String) }, display: value.join(', ') };
  let text = def ? asText(def, value) : String(value);
  let confirm = false;
  let note: string | undefined;
  if (def?.type === 'month') {
    if (field.kind === 'month') text = String(value);
    else if (field.kind === 'date') {
      text = `${value}-01`;
      confirm = true;
      note = 'Only month and year are saved; the 1st was used for the day';
    } else text = formatMonth(String(value), field);
  } else if (def?.type === 'date' && field.kind !== 'date') text = formatDate(String(value), field);
  else if (def?.type === 'phone') {
    const rule = ctx.kb.formats.find((r) => r.host === ctx.job.host && r.fieldId === def.id);
    const placeholderPattern = digits(field.placeholder).length >= 7 ? field.placeholder.replace(/\d/g, '#') : undefined;
    text = (rule && applyPattern(text, rule.pattern)) ?? (placeholderPattern && applyPattern(text, placeholderPattern)) ?? text;
    if (rule) note = 'Formatted the way you corrected it on this site';
  }
  if (field.kind === 'number' && !Number.isFinite(Number(text))) return { note: 'Field expects a number' };
  let alternatives = second && !isEmpty(second) ? (Array.isArray(second) ? second.map(String) : [asText(def!, second)]) : undefined;
  const region = def?.id === 'address.region' ? otherRegionForm(text) : undefined;
  if (region) alternatives = [...(alternatives ?? []), region];
  if (def?.id === 'contact.phone') {
    // A phone label can also sit on the country-code dropdown beside the box: offer that list the phone's country.
    const contact = ctx.profile.data.contact ?? {};
    const extra = [contact.phoneCountry && countryName(String(contact.phoneCountry)), contact.phoneCountryCode && String(contact.phoneCountryCode)].filter((x): x is string => !!x);
    if (extra.length) alternatives = [...(alternatives ?? []), ...extra];
  }
  return { instruction: { key, value: text, ...(alternatives && { alternatives }) }, display: text, note, confirm };
}

export function resolveField(field: ScannedField, match: Match, ctx: ResolveContext, occurrence: number, pageHasPassword: boolean): FillRow {
  const { profile, settings, job } = ctx;
  if (field.kind === 'password') return row(field, match, 'skipped', { note: 'Left to your browser password manager' });

  // An answer the user saved for this exact question comes first: they gave it, OpenApply only guessed.
  const saved = field.label ? findAnswer(ctx.answers, field.label, job) : undefined;
  if (saved) {
    const box = field.kind === 'checkbox';
    const r = toInstruction(field, box ? ({ type: 'boolean' } as FieldDef) : undefined, box ? /^(yes|true|checked)\b/i.test(saved.answer) : saved.answer, ctx);
    if (r.instruction) {
      const essay = saved.answer.length > 80 || saved.answer.includes('\n'); // long answers and consent boxes still wait for a look
      const note = saved.scope.type === 'general' ? 'Your saved answer' : `Your saved answer for this ${saved.scope.type}`;
      return finalize(field, { ...match, target: null, confidence: 1, reason: note }, { ...r, note }, settings, essay || box);
    }
  }
  if (match.openEnded && !match.target) return row(field, match, 'openEnded', { note: 'Open-ended: use the Prompt Builder or answer it yourself' });
  if (!match.target) return row(field, match, 'unknown', { note: match.reason });
  if (match.target === 'ignore') return row(field, match, 'skipped', { note: 'You chose to ignore this field' });

  // Custom local fields.
  if (match.target.startsWith('custom:')) {
    const rec = records(profile, 'custom').find((c) => `custom:${c.id}` === match.target);
    if (!rec || isEmpty(rec.value)) return row(field, match, 'empty', { note: 'Custom field has no value' });
    const r = toInstruction(field, undefined, rec.value, ctx);
    return finalize(field, match, r, settings, false);
  }

  const def = getField(match.target);
  if (!def) return row(field, match, 'unknown', { note: 'Unknown field id' });
  const policy = policyOf(def);
  if (!policy.autofill) return row(field, match, 'skipped', { note: 'This field is never autofilled' });
  if (def.section === 'selfId' && !settings.useSelfIdentification)
    return row(field, match, 'skipped', { note: 'Voluntary self-identification. Opt in under Settings to use saved answers.' });

  // Uploads come from the document library.
  if (def.type === 'file') {
    const doc = pickDocument(ctx.docs, DOC_KIND[def.id], def.id === 'documents.resume' ? settings.defaultResumeId : null);
    if (!doc) return row(field, match, 'empty', { note: 'No document of this type in your library' });
    const confirm = def.id !== 'documents.resume' || settings.askBeforeResume;
    return row(field, match, confirm ? 'confirm' : 'ready', { display: doc.name, docId: doc.id, instruction: { key: field.key, value: doc.name }, selected: !confirm && match.confidence >= settings.confidenceThreshold });
  }

  // Which record of a list section, and context-dependent values.
  let index = getSection(def.section)?.list ? occurrence : 0;
  let value: Value;
  let note: string | undefined;
  let clear = true;
  let prefer: RegExp | undefined;
  if (def.id === 'additional.workedHere') {
    const w = workedHere(profile, job.company, `${field.label} ${field.context}`);
    if (!w.value) return row(field, match, 'empty', { note: w.note });
    ({ value, note } = { value: w.value, note: w.note });
    prefer = w.current ? /\bcurrent/ : /\b(former|previous|past)/;
  } else if (def.id === 'address.residesIn') {
    const r = residesIn(profile, `${field.label} ${field.context}`);
    if (!r.value) return row(field, match, 'empty', { note: r.note });
    ({ value, note } = { value: r.value, note: r.note });
  } else if (def.section === 'workAuth') {
    const wa = workAuthIndex(field, ctx);
    if (wa.ambiguous) return row(field, match, 'ambiguous', { note: wa.note });
    if (wa.index === undefined) return row(field, match, 'empty', { note: wa.note });
    index = wa.index;
    value = valueOf(profile, def.id, index);
    note = `Your answer for ${countryName(String(records(profile, 'workAuth')[index].country))}`;
  } else if (def.section === 'compensation') {
    const c = compensation(def, ctx);
    if (c.value === undefined || isEmpty(c.value)) return row(field, match, 'empty', { note: c.note ?? 'No salary expectation saved' });
    ({ value, note, clear } = { value: c.value, note: c.note, clear: c.clear });
  } else if (def.id === 'contact.email' && pageHasPassword && !isEmpty(profile.data.registration?.email)) {
    value = profile.data.registration.email;
    note = 'Registration email (account creation form)';
  } else if (def.section === 'references' && !records(profile, 'references')[index]?.canShare) {
    return row(field, match, 'skipped', { note: 'Reference has not given permission to share' });
  } else value = valueOf(profile, def.id, index);
  // Each "URL" box of a Websites list takes the next site you saved.
  if (def.section === 'links' && def.id !== 'links.linkedin' && GENERIC_SITE.test(normalize(field.label))) {
    value = sites(profile)[occurrence];
    note = 'Your next saved website';
  }
  // A dialing-code dropdown lists countries ("CA +1 Canada"): the phone's country finds it when no code is saved.
  if (def.id === 'contact.phoneCountryCode' && isEmpty(value) && field.kind === 'text' && !isEmpty(profile.data.contact?.phoneCountry)) {
    value = countryName(String(profile.data.contact.phoneCountry));
    note = 'Picked by your phone number country';
  }

  if (isEmpty(value)) return row(field, match, 'empty', { note: `No ${def.label.toLowerCase()} saved` });
  const r = toInstruction(field, def, value, ctx, def.id === 'skills.all' ? records(profile, 'skills') : undefined, prefer);
  r.note = [note, r.note].filter(Boolean).join(' · ') || undefined;
  return finalize(field, match, r, settings, policy.confirm || !clear);
}

function finalize(field: ScannedField, match: Match, r: ReturnType<typeof toInstruction>, settings: Settings, mustConfirm: boolean): FillRow {
  if (!r.instruction) return row(field, match, 'empty', { note: r.note });
  const status: RowStatus = mustConfirm || r.confirm ? 'confirm' : 'ready';
  const current = Array.isArray(field.value) ? field.value.join(',') : field.value;
  const already = !!current && current !== 'false';
  const same = already && current === (Array.isArray(r.instruction.value) ? r.instruction.value.join(',') : String(r.instruction.value));
  const selected = status === 'ready' && match.confidence >= settings.confidenceThreshold && !(already && settings.keepPageValues);
  const note = same ? 'Already filled' : already && settings.keepPageValues ? 'The page already has a value; tick to overwrite' : r.note;
  return { field, match, status, display: r.display, instruction: r.instruction, note, selected };
}

/** Rows for the Prompt Builder: open-ended ones, plus any text box asking a real question that autofill could not answer confidently. */
// A pay field the AI can estimate (not "current salary", which only you know).
const PAY_FIELD = /\b(salary|salaries|pay|compensation|wage|wages|hourly rate)\b/;

/** Questions for the Prompt Builder. Without pay in the posting, pay fields go too, so the AI can research a number. */
export function promptRows(rows: FillRow[], postedPay = false): FillRow[] {
  return rows.filter((r) => {
    if (r.status === 'openEnded') return true;
    const label = normalize(r.field.label);
    if (!postedPay && r.match.target !== 'ignore' && PAY_FIELD.test(label) && !/\b(current|present|previous|last)\b/.test(label) && !['select', 'radio', 'checkbox', 'checkboxGroup', 'file'].includes(r.field.kind)) return true;
    const asks = (r.field.kind === 'text' || r.field.kind === 'textarea') && looksLikeQuestion(r.field.label) && normalize(r.field.label).length > 15;
    return asks && r.match.target !== 'ignore' && (!r.instruction || r.match.confidence < 0.75);
  });
}

/** Resolve every field. Repeated canonical fields map to successive records (2nd "Company" -> 2nd job). */
/** `before`: how many of each field the page already had, so fields of a newly added entry take the next record. */
/** What a field counts as for taking the next record: a date split in boxes (Workday's "From Month", "From Year") counts each part apart. */
const slot = (target: string | null | undefined, f: ScannedField) => `${target ?? ''}|${/\b(month|day|year)\s*\*?$/i.exec(f.label)?.[1]?.toLowerCase() ?? ''}`;

export function resolveAll(fields: ScannedField[], matches: Match[], ctx: ResolveContext, before?: Map<string, number>): FillRow[] {
  const seen = new Map<string, number>(before);
  const pageHasPassword = fields.some((f) => f.kind === 'password');
  const rows = fields.map((f, i) => {
    const t = slot(matches[i].target, f);
    const n = seen.get(t) ?? 0;
    seen.set(t, n + 1);
    return resolveField(f, matches[i], ctx, n, pageHasPassword);
  });
  // Two uploads for one document (Dayforce's "Import Resume" at the top re-reads it into the form): only the last gets it.
  return rows.map((r, i) =>
    r.docId && rows.slice(i + 1).some((x) => x.docId && x.match.target === r.match.target)
      ? { ...r, status: 'skipped' as RowStatus, selected: false, instruction: undefined, note: 'The same file goes in the upload box further down' }
      : r,
  );
}

// Words a repeatable section's heading or Add button uses ("Add Employment History", "Work Experience").
const ENTRY_SECTIONS: Record<string, string> = {
  work: 'employ|\bwork|experience|\bjob|position|career',
  education: 'educat|school|degree|academic',
  certifications: 'certif|licen',
  languages: 'language',
  websites: 'website|web site|\burls?\b|\blinks\b',
};

/** Personal sites beyond LinkedIn, for a "Websites" list: GitHub, portfolio, website, GitLab, then your other links. */
export function sites(profile: Profile): string[] {
  const own = ['github', 'portfolio', 'website', 'gitlab'].map((k) => profile.data.links?.[k]);
  const other = records(profile, 'customLinks').map((r) => r.url);
  return [...new Set([...own, ...other].filter((v): v is string => typeof v === 'string' && !!v.trim()))];
}

/** A box that just asks for a URL, as each entry of a Websites list does. */
export const GENERIC_SITE = /^(url|website|web address|link|site)( url)?$/;
/** How many fields resolved to each target: the starting count for an entry added later. */
export const targetCounts = (rows: FillRow[]) => rows.reduce((m, r) => m.set(slot(r.match.target, r.field), (m.get(slot(r.match.target, r.field)) ?? 0) + 1), new Map<string, number>());

const isSiteRow = (r: FillRow) => !!r.match.target?.startsWith('links.') && r.match.target !== 'links.linkedin' && GENERIC_SITE.test(normalize(r.field.label));

const entryRows = (rows: FillRow[], section: string) => (section === 'websites' ? rows.filter(isSiteRow) : rows.filter((r) => r.match.target?.startsWith(`${section}.`)));
const saved = (profile: Profile, section: string) => (section === 'websites' ? sites(profile).length : records(profile, section).length);

/** Sections you have records for that show no entry at all (Workday shows only "Add"): open one with the Add button under their heading. */
export function emptyEntrySections(rows: FillRow[], profile: Profile): string[] {
  return Object.entries(ENTRY_SECTIONS).filter(([section]) => saved(profile, section) > 0 && !entryRows(rows, section).length).map(([, words]) => words);
}

/** List sections whose page shows fewer entries than you saved, with a field of the first entry to find the Add button from. */
export function missingEntries(rows: FillRow[], profile: Profile): { section: string; key: string; frameId: number; add: number; words: string }[] {
  return Object.entries(ENTRY_SECTIONS).flatMap(([section, words]) => {
    const inSection = entryRows(rows, section);
    if (!inSection.length) return [];
    const counts = new Map<string, number>();
    for (const r of inSection) counts.set(r.match.target!, (counts.get(r.match.target!) ?? 0) + 1);
    const shown = Math.max(...counts.values());
    const add = saved(profile, section) - shown;
    return add > 0 ? [{ section, key: inSection[0].field.key, frameId: inSection[0].field.frameId ?? 0, add, words }] : [];
  });
}
