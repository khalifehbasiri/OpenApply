import { asBullets, isEmpty, recordTitle, records, valueOf } from '../profile/model';
import type { Profile, Rec, Value } from '../profile/types';
import { PROMPT_REDACT_SECTIONS, profileStrings, redact } from '../privacy';
import { normalize } from '../recognition/text';
import { FIELDS, getSection, policyOf, type FieldDef } from '../registry/fields';

export interface PromptInput {
  job: { title?: string; company?: string; description?: string; location?: string; country?: string; salary?: string };
  resumeText?: string;
  profile: Profile;
  questions: string[];
  /** Character limit of each question's box, same order as questions. */
  limits?: (number | undefined)[];
  /** Explicit, per-prompt opt-in for the "Additional information" section. */
  includeAdditional: boolean;
  experienceLimit?: number;
}

const SALARY_QUESTION = /\b(salary|salaries|compensation|pay (range|expectations?)|expected pay|wage|hourly rate|rate expectations?)\b/i;

/** The one exception to "use only facts below": a salary answer needs outside numbers when the posting gives none. */
function salaryRule(job: PromptInput['job']): string {
  if (job.salary) return `Salary questions: the posting states the pay (${job.salary}). Answer with a range inside it, in the same currency and unit.`;
  const role = [job.title, job.company && `at ${job.company}`, job.location || job.country ? `in ${[job.location, job.country].filter(Boolean).join(', ')}` : ''].filter(Boolean).join(' ');
  return [
    `Salary questions: the posting gives no pay range. Base the number on real, published pay for ${role || 'this role'}: the company's own pay-transparency postings, or reported salaries for this company and role (Glassdoor, Levels.fyi, Indeed and similar).`,
    'If you find nothing for this company, use a realistic market range for the same title, seniority and location instead.',
    'This is the only place you may use numbers that are not in the context. Give a range in the local currency per year (for example "85,000-95,000 CAD"), with no explanation unless the question asks for one.',
  ].join(' ');
}

const MAX_DESCRIPTION = 12_000;
const MAX_RESUME = 12_000;
const show = (v: Value) => (Array.isArray(v) ? v.join(', ') : String(v));

/** Fields allowed into prompts by registry policy. Sensitive fields can never pass (see policyOf). */
const promptFields = (section: string): FieldDef[] => FIELDS.filter((f) => f.section === section && policyOf(f).prompt && !f.computed && f.type !== 'file');

function describeRecord(section: string, r: Rec): string {
  const lines = promptFields(section)
    .filter((f) => !isEmpty(r[f.key]) && !(getSection(section)?.titleKeys ?? []).includes(f.key))
    .map((f) => `  ${f.label}: ${f.type === 'bullets' ? asBullets(r[f.key]).map((b) => `\n    - ${b}`).join('') : show(r[f.key])}`);
  return [`- ${recordTitle(section, r)}`, ...lines].join('\n');
}

/** Words that matter for ranking (skips short and very common words). */
const STOP = new Set('the and for with you your our are will this that from have has into about their they them able work team role job using use years year experience'.split(' '));
const keywords = (text: string) => new Set(normalize(text).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));

/** Experience Bank records ranked by overlap with the job and the questions. */
export function rankExperience(profile: Profile, text: string, limit = 4): { section: string; rec: Rec; score: number }[] {
  const words = keywords(text);
  return ['projects', 'stories']
    .flatMap((section) =>
      records(profile, section).map((rec) => {
        const own = keywords(Object.values(rec).filter((v) => typeof v === 'string' || Array.isArray(v)).map(show).join(' '));
        let score = 0;
        for (const w of own) if (words.has(w)) score++;
        return { section, rec, score };
      }),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Professional background from structured data, filtered by registry prompt policy. */
export function professionalContext(profile: Profile): string {
  const parts: string[] = [];
  for (const section of ['work', 'education', 'certifications', 'languages']) {
    const list = records(profile, section);
    if (list.length) parts.push(`${getSection(section)!.label}:\n${list.map((r) => describeRecord(section, r)).join('\n')}`);
  }
  const skills = records(profile, 'skills').map((s) => String(s.name));
  if (skills.length) parts.push(`Skills: ${skills.join(', ')}`);
  const prefs = promptFields('preferences').filter((f) => !isEmpty(valueOf(profile, f.id))).map((f) => `${f.label}: ${show(valueOf(profile, f.id))}`);
  if (prefs.length) parts.push(`Career preferences:\n${prefs.map((l) => `  ${l}`).join('\n')}`);
  return parts.join('\n\n');
}

export function buildPrompt(input: PromptInput): string {
  const { profile, job } = input;
  const strings = profileStrings(profile, PROMPT_REDACT_SECTIONS, 4);
  const clean = (t: string) => redact(t, strings);
  const writing = (k: string) => valueOf(profile, `writing.${k}`);
  const asked = input.questions.map((q, i) => ({ q: q.trim(), max: input.limits?.[i] })).filter((x) => x.q);
  const questions = asked.map((x) => x.q);
  const relevant = rankExperience(profile, `${job.title ?? ''} ${job.description ?? ''} ${questions.join(' ')}`, input.experienceLimit);

  const out: string[] = [
    'You are helping me answer open-ended questions in a job application. Write in the first person, as me.',
    'Use only facts from the context below. Do not invent employers, numbers, dates or achievements. If something a question needs is missing, write [needs: ...] instead of guessing.',
    'Personal details were removed for privacy and appear as [redacted], [email] or [phone]; never try to fill them in.',
    'Sound like a real person, not an AI: plain everyday words, varied sentence lengths, specific details over general claims. No buzzwords ("passionate", "leverage", "synergy", "dynamic"), no em dashes, no clichéd openers like "I am excited to" or closing summaries.',
  ];
  const style = [writing('tone') && `Tone: ${writing('tone')}.`, writing('length') && `Length per answer: ${writing('length')}.`].filter(Boolean).join(' ');
  if (style) out.push(style);
  if (!isEmpty(writing('instructions'))) out.push(`My instructions: ${clean(String(writing('instructions')))}`);
  if (questions.some((q) => SALARY_QUESTION.test(q))) out.push(salaryRule(job));

  const where = [job.location, job.country].filter(Boolean).join(', ');
  out.push('', '## The job', [job.title && `Title: ${job.title}`, job.company && `Company: ${job.company}`, where && `Location: ${where}`, job.salary && `Pay stated in the posting: ${job.salary}`].filter(Boolean).join('\n'));
  if (job.description) out.push('Description:', '"""', clean(job.description.slice(0, MAX_DESCRIPTION)), '"""');
  if (input.resumeText) out.push('', '## My resume', '"""', clean(input.resumeText.slice(0, MAX_RESUME)), '"""');
  const background = professionalContext(profile);
  if (background) out.push('', '## My background', clean(background));
  if (relevant.length) out.push('', '## Relevant experience', ...relevant.map((r) => clean(describeRecord(r.section, r.rec))));
  if (input.includeAdditional) {
    const extra = FIELDS.filter((f) => f.section === 'additional').map((f) => [f.label, valueOf(profile, f.id)] as const).filter(([, v]) => !isEmpty(v));
    if (extra.length) out.push('', '## Additional context I chose to share', ...extra.map(([l, v]) => `${l}: ${clean(show(v))}`));
  }
  out.push('', '## Questions', ...asked.map(({ q, max }, i) => `Q${i + 1}. ${q}${max ? ` (hard limit: ${max} characters including spaces; stay under it)` : ''}`));
  out.push('', '## Output format', 'Reply with each question as a heading and its answer right below it, exactly like this and nothing else:', ...questions.map((q, i) => `### Q${i + 1}. ${q}\n<your answer>`));
  return out.join('\n');
}

/** Split an AI reply back into answers by "### Answer N" headings (tolerates bold or "Answer N:"). */
export function parseAnswers(reply: string, count: number): string[] {
  const answers: string[] = Array(count).fill('');
  // Headings "### Q1. <question>" (asked for now) or "### Answer 1" (older prompts); the rest of the heading line is the question.
  const parts = reply.split(/^\s*(?:(?:#{1,4}\s*|\*\*)?answer\s*(\d+)\s*:?\s*(?:\*\*)?\s*:?|(?:#{1,4}\s*|\*\*)\s*q\s*(\d+)\b[^\n]*)\s*$/gim);
  for (let i = 1; i < parts.length; i += 3) {
    const n = Number(parts[i] ?? parts[i + 1]) - 1;
    if (n >= 0 && n < count) answers[n] = parts[i + 2].trim();
  }
  if (count === 1 && !answers[0]) answers[0] = reply.trim();
  return answers;
}
