import { isEmpty, records } from '../profile/model';
import { findSkill, parseSkillList } from '../profile/skills';
import type { Profile, Rec, Value } from '../profile/types';
import { FIELDS } from '../registry/fields';
import { SKILL_TERMS, lookupSkill } from '../registry/skills';
import { propose, proposeRecord, type Proposal } from './proposals';
import { parseEducation, parseName, parseWork, resumeLines, type Entry } from './resume-sections';

export interface ResumeFacts {
  emails: string[];
  phones: string[];
  links: Partial<Record<'linkedin' | 'github' | 'gitlab' | 'portfolio', string>>;
  skills: string[];
  name?: { first: string; last: string };
  work: Entry[];
  education: Entry[];
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /\+?\(?\d[\d\s().-]{6,18}\d/g;
const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s,;)]*)?/gi;
const SECTION_HEADER = /^\s*(technical skills|skills|core skills|key skills|technologies|tech stack|tools(?: and technologies)?)\s*:?\s*$/i;
const ANY_HEADER = /^\s*[A-Z][A-Za-z &/]{2,40}:?\s*$/;
// Dictionary hits that are also everyday words must appear exactly as written (e.g. "Go", "R", "Swift").
const AMBIGUOUS = new Set(['go', 'r', 'c', 'swift', 'rust', 'spring', 'dart', 'bun', 'express', 'excel', 'git', 'remix', 'astro', 'helm', 'kanban', 'agile', 'looker', 'sketch', 'electron', 'flask', 'vite', 'jest', 'ml', 'cv', 'rl', 'js', 'ts', 'rag', 'mcp']);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termRegex = (t: string, cs: boolean) => new RegExp(`(?<![\\w+#.])${escape(t)}(?![\\w+#])`, cs ? 'g' : 'gi');

const norm = (v: Value) => String(v ?? '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '');
const overlaps = (a: Value, b: Value) => !!norm(a) && !!norm(b) && (norm(a).includes(norm(b)) || norm(b).includes(norm(a)));

function normalizeUrl(u: string) {
  return u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
}

/** Lines under a "Skills" heading, up to the next heading or blank gap. */
function skillsSection(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => SECTION_HEADER.test(l));
  if (start < 0) return [];
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (ANY_HEADER.test(line) && !line.includes(',')) break;
    if (!line.trim()) {
      if (out.length) break;
      continue;
    }
    out.push(line.replace(/^[^:]{1,30}:\s*/, '')); // "Languages: Python, Go" -> "Python, Go"
  }
  return parseSkillList(out.join('\n')).filter((s) => s.split(' ').length <= 4);
}

/** Deterministic extraction. Everything becomes a proposal the user reviews. */
export function parseResume(text: string): ResumeFacts {
  const emails = [...new Set(text.match(EMAIL) ?? [])];
  const phones = [...new Set((text.match(PHONE) ?? []).map((p) => p.trim()).filter((p) => p.replace(/\D/g, '').length >= 7 && p.replace(/\D/g, '').length <= 15 && !/^\d{4}\s*[-–]\s*\d{4}$/.test(p)))];
  const links: ResumeFacts['links'] = {};
  for (const raw of text.match(URL_RE) ?? []) {
    if (raw.includes('@') || lookupSkill(raw)) continue; // "Next.js" is a skill, not a website
    const u = normalizeUrl(raw);
    const url = `https://${u}`;
    if (u.includes('linkedin.com/in/')) links.linkedin ??= url;
    else if (u.startsWith('github.com/')) links.github ??= url;
    else if (u.startsWith('gitlab.com/')) links.gitlab ??= url;
    else if (/^[a-z0-9-]+\.[a-z.]{2,}(\/|$)/.test(u) && !/\.(pdf|docx?)$/.test(u) && !emails.some((e) => e.toLowerCase().endsWith(u))) links.portfolio ??= url;
  }

  const found = new Map<string, string>();
  for (const s of skillsSection(text)) found.set((lookupSkill(s)?.name ?? s).toLowerCase(), lookupSkill(s)?.name ?? s);
  // Dictionary scan, longest terms first, consuming matches so "React Native" is not also "React".
  let rest = text.replace(/\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/gi, ' '); // links: "github.com/ada" is not the skill GitHub
  for (const term of SKILL_TERMS) {
    const entry = lookupSkill(term)!;
    if (entry.category === 'soft') continue;
    const cs = AMBIGUOUS.has(term) || term.length <= 2;
    const original = cs ? [entry.name, ...entry.aliases].find((x) => x.toLowerCase() === term)! : term;
    const re = termRegex(original, cs);
    if (re.test(rest)) {
      found.set(entry.name.toLowerCase(), entry.name);
      rest = rest.replace(termRegex(original, cs), ' ');
    }
  }
  const lines = resumeLines(text);
  return { emails, phones, links, skills: [...found.values()], name: parseName(lines), work: parseWork(lines), education: parseEducation(lines) };
}

/**
 * Proposals from a resume: additions and changes only. A tailored resume that omits
 * skills or jobs never removes anything from the profile.
 */
export function resumeProposals(profile: Profile, facts: ResumeFacts, doc: { id: string; name: string }): Proposal[] {
  const source = { type: 'resume' as const, documentId: doc.id, name: doc.name };
  const out: (Proposal | null)[] = [];

  const email = facts.emails[0];
  const saved = [profile.data.contact?.email, profile.data.contact?.altEmail].map((e) => String(e ?? '').toLowerCase());
  if (email && !saved.includes(email.toLowerCase())) out.push(propose(profile, { path: isEmpty(profile.data.contact?.email) ? 'contact.email' : 'contact.altEmail', proposed: email, source, scope: 'global' }));

  const phone = facts.phones[0];
  const savedPhones = [profile.data.contact?.phone, profile.data.contact?.altPhone].map((x) => String(x ?? '').replace(/\D/g, ''));
  if (phone && !savedPhones.some((d) => d && (phone.replace(/\D/g, '').endsWith(d) || d.endsWith(phone.replace(/\D/g, ''))))) {
    out.push(propose(profile, { path: isEmpty(profile.data.contact?.phone) ? 'contact.phone' : 'contact.altPhone', proposed: phone, source, scope: 'global' }));
  }

  for (const [k, url] of Object.entries(facts.links)) {
    const current = profile.data.links?.[k];
    if (current && normalizeUrl(String(current)) === normalizeUrl(url)) continue;
    out.push(propose(profile, { path: `links.${k}`, proposed: url, source, scope: 'global', kind: current ? 'conflict' : 'add' }));
  }
  if (facts.name) {
    for (const [key, value] of [['legalFirstName', facts.name.first], ['legalLastName', facts.name.last]]) {
      if (isEmpty(profile.data.personal?.[key])) out.push(propose(profile, { path: `personal.${key}`, proposed: value, source, scope: 'global' }));
    }
  }

  // Jobs and degrees: a new record each, or only the missing details of one already saved.
  const sections: [string, Entry[], (r: Rec, e: Entry) => boolean][] = [
    ['work', facts.work, (r, e) => overlaps(r.company, e.company) && norm(r.title) === norm(e.title)],
    ['education', facts.education, (r, e) => overlaps(r.school, e.school) && (r.degreeType ?? '') === (e.degreeType ?? '')],
  ];
  for (const [section, entries, same] of sections) {
    for (const entry of entries) {
      const saved = records(profile, section).find((r) => same(r, entry));
      if (!saved) {
        const { review, ...fields } = entry;
        const missing = FIELDS.filter((f) => f.section === section && f.core && isEmpty(fields[f.key])).map((f) => f.key);
        const prop = proposeRecord(section, fields, source);
        if (prop) out.push({ ...prop, review: [...new Set([...((review as string[]) ?? []), ...missing])] });
        continue;
      }
      else for (const [k, v] of Object.entries(entry)) if (isEmpty(saved[k])) out.push(propose(profile, { path: `${section}.${k}`, recordId: saved.id, proposed: v, source, scope: 'global' }));
    }
  }
  for (const s of facts.skills) if (!findSkill(records(profile, 'skills'), s)) out.push(propose(profile, { path: 'skills', proposed: s, source, scope: 'global' }));
  // The first import fills an empty profile without asking; after that, additions and changes are reviewed.
  const had = (s: string) => records(profile, s).length > 0;
  return out
    .filter((x): x is Proposal => !!x)
    .map((p) => ({ ...p, auto: p.record ? !had(p.path) : p.path === 'skills' ? !had('skills') : p.kind === 'add' && !/\.alt(Email|Phone)$/.test(p.path) }));
}
