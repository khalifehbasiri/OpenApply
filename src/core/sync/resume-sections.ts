// Work history, education and name from resume text, without AI. Section headings, date ranges and
// layout decide the structure: a tab marks a right-aligned column (see pdfLines), the line with the
// dates carries the job title or degree, and a role with no heading of its own belongs to the
// employer above it, so two titles at the same place become two records.
import { isEmpty } from '../profile/model';
import type { Value } from '../profile/types';

export type Entry = Record<string, Value>;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const DATE = String.raw`(?:${MONTH}\s*,?\s*(?:19|20)\d{2}|\d{1,2}\s*[/.]\s*(?:19|20)\d{2}|(?:19|20)\d{2}\s*[/-]\s*(?:0?[1-9]|1[0-2])(?!\d)|(?:19|20)\d{2})`;
const ONGOING = String.raw`(?:present|current(?:ly)?|now|ongoing|today|to date)`;
// A date or range at the end of a line, e.g. "Title\tSep. 2023 – Aug. 2024" or "Engineer, Acme, 2019 - 2024".
const DATES = new RegExp(
  String.raw`(^|\t|\s*[|,•·(]\s*|\s[-–—]\s|\s)(?:(expected|anticipated|graduat\w*|since)\s*:?\s+)?(${DATE})(?:\s*(?:[-–—−~]+|\bto\b|\buntil\b|\bthrough\b)\s*(${DATE}|${ONGOING}))?\s*\)?\s*$`,
  'i',
);
const BULLET = /^[-–—−•◦▪▫●○■□·∙*‣⁃➢➤►▶✓✔]+\s*/;

const WORK = ['experience', 'experiences', 'workexperience', 'professionalexperience', 'relevantexperience', 'relevantworkexperience', 'employment', 'employmenthistory', 'workhistory', 'careerhistory', 'professionalhistory', 'researchexperience', 'technicalexperience', 'internships', 'internshipexperience'];
const EDUCATION = ['education', 'educationalbackground', 'academicbackground', 'academics', 'educationandtraining', 'educationandcertifications', 'academichistory', 'academicqualifications'];
const OTHER = [
  'skills', 'technicalskills', 'coreskills', 'keyskills', 'skillsandtools', 'skillsandinterests', 'projects', 'personalprojects', 'academicprojects', 'selectedprojects', 'technicalprojects',
  'certifications', 'certificates', 'certificationsandlicenses', 'licensesandcertifications', 'awards', 'honors', 'honours', 'honorsandawards', 'awardsandhonors', 'achievements', 'publications',
  'volunteer', 'volunteerexperience', 'volunteering', 'communityinvolvement', 'leadership', 'leadershipexperience', 'leadershipandactivities', 'activities', 'extracurricularactivities',
  'extracurriculars', 'interests', 'hobbies', 'summary', 'professionalsummary', 'profile', 'objective', 'aboutme', 'languages', 'references', 'relevantcoursework', 'coursework',
  'research', 'contact', 'additionalinformation', 'tools', 'technologies', 'hackathons',
];
const HEADINGS = new Map<string, string>([...WORK.map((k) => [k, 'work'] as const), ...EDUCATION.map((k) => [k, 'education'] as const), ...OTHER.map((k) => [k, 'other'] as const)]);
// Letters only, so "W ORK E XPERIENCE" (small caps) and "Experience:" both match.
export const heading = (line: string) => (line.length <= 50 ? HEADINGS.get(line.toLowerCase().replace(/[^a-z]/g, '')) : undefined);

/** Trimmed non-empty lines; runs of 3+ spaces (plain text, Word) count as a column gap like a tab. */
export const resumeLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/ /g, ' ').replace(/ {3,}/g, '\t').replace(/ *\t[\t ]*/g, '\t').trim())
    .filter(Boolean);

const compact = (o: Entry): Entry => Object.fromEntries(Object.entries(o).filter(([, v]) => !isEmpty(v)));
const thisMonth = () => new Date().toISOString().slice(0, 7);

function toMonth(s: string, end: boolean): string | undefined {
  const year = s.match(/(?:19|20)\d{2}/)?.[0];
  if (!year) return undefined;
  const named = MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  const num = Number(s.match(/^(\d{1,2})\s*[/.]/)?.[1] ?? s.match(/^(?:19|20)\d{2}\s*[/-]\s*(\d{1,2})/)?.[1] ?? 0);
  // shortcut: a bare year becomes January (start) or December (end); the user reviews every proposal.
  const month = named || (num >= 1 && num <= 12 ? num : end ? 12 : 1);
  return `${year}-${String(month).padStart(2, '0')}`;
}

interface Dated {
  left: string;
  from?: string;
  to?: string;
  current: boolean;
  expected: boolean;
  single: boolean;
  asEnd?: string; // a lone date read as an end, e.g. a graduation year
  bareFrom: boolean; // only a year was written, so the month is assumed
  bareTo: boolean;
}

const YEAR_ONLY = /^(?:19|20)\d{2}$/;

function dated(line: string): Dated | undefined {
  if (BULLET.test(line)) return undefined;
  const m = line.match(DATES);
  if (!m) return undefined;
  const [, lead, word = '', from, to] = m;
  if (!to && !word && /^ +$/.test(lead)) return undefined; // a year ending a sentence, not a date column
  const left = line.slice(0, m.index).replace(/[\s|,•·(@–—-]+$/, '');
  if (/\b(from|between|in|since|during|of|by|until|and)$/i.test(left)) return undefined;
  const ongoing = !!to && new RegExp(`^${ONGOING}$`, 'i').test(to);
  return {
    left,
    from: toMonth(from, false),
    to: to && !ongoing ? toMonth(to, true) : undefined,
    current: ongoing || /^since$/i.test(word),
    expected: /expect|anticip/i.test(word),
    single: !to,
    asEnd: to ? undefined : toMonth(from, true),
    bareFrom: YEAR_ONLY.test(from.trim()),
    bareTo: !!to && !ongoing && YEAR_ONLY.test(to.trim()),
  };
}

/** One job or degree as laid out: heading lines above the dates, the dated line, one line below it. */
interface Block {
  heads: string[];
  main: string;
  post?: string;
  location?: string;
  d: Dated;
  body: string[];
}

const sentence = (l: string) => /[.;:]$/.test(l) || l.length > 80 || l.split(' ').length > 12;
const columns = (l: string) => l.split('\t').map((s) => s.trim()).filter(Boolean);

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let heads: string[] = [];
  let loc: string | undefined;
  let cur: Block | undefined;
  let mode: 'heads' | 'after' | 'body' = 'heads';
  const isDated = (i: number) => i < lines.length && !!dated(lines[i]);
  lines.forEach((line, i) => {
    if (BULLET.test(line)) {
      if (cur && !heads.length) {
        cur.body.push(line.replace(BULLET, ''));
        mode = 'body';
      }
      return;
    }
    const d = dated(line);
    if (d) {
      const [main = '', ...where] = columns(d.left);
      cur = { heads, main, location: where.join(', ') || loc, d, body: [] };
      out.push(cur);
      heads = [];
      loc = undefined;
      mode = 'after';
      return;
    }
    const [text, ...where] = columns(line);
    // Title-first layouts ("Title  dates" then "Company  place") put the partner line below the dates.
    const dateFirst = out[0]?.heads.length === 0;
    if (cur && mode === 'after' && cur.post === undefined && !sentence(line) && (dateFirst || !isDated(i + 1))) {
      cur.post = text;
      cur.location ??= where.join(', ') || undefined;
      mode = 'body';
      return;
    }
    const startsNext = where.length > 0 || isDated(i + 1) || (!sentence(line) && /^[A-Z0-9]/.test(line) && !BULLET.test(lines[i + 1] ?? '') && isDated(i + 2));
    if (cur && mode !== 'heads' && !startsNext) {
      if (mode === 'body' && cur.body.length) cur.body[cur.body.length - 1] += ` ${line}`; // a wrapped bullet
      else cur.body.push(line);
      mode = 'body';
      return;
    }
    heads.push(text);
    loc ??= where.join(', ') || undefined;
    mode = 'heads';
  });
  return out;
}

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;
const order = (main: string, other: string, rank: (s: string) => number): [string, string] => (rank(other) > rank(main) ? [other, main] : [main, other]);

function splitOne(s: string, rank: (s: string) => number): [string, string] | undefined {
  const at = s.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (at) return [at[1], at[2]];
  for (const sep of [' | ', ' — ', ' – ', ' - ', ', ']) {
    const i = s.indexOf(sep);
    if (i < 0) continue;
    const a = s.slice(0, i).trim();
    const b = s.slice(i + sep.length).trim();
    if (rank(a) !== rank(b)) return order(a, b, rank);
  }
  return undefined;
}

/** Pairs each block's role (title or degree) with its place (employer or school). */
function resolve(list: Block[], rank: (s: string) => number) {
  let place: { name?: string; location?: string } = {};
  return list.map((b) => {
    const partner = b.heads.at(-1) ?? b.post;
    let role: string | undefined;
    let name: string | undefined;
    let location = b.location;
    let unsure = false; // nothing told the role and the place apart, so layout decided
    if (b.main && partner) {
      [role, name] = order(b.main, partner, rank);
      unsure = rank(b.main) === rank(partner);
    } else if (!b.main && b.heads.length >= 2) {
      [role, name] = order(b.heads.at(-1)!, b.heads.at(-2)!, rank);
      unsure = rank(b.heads.at(-1)!) === rank(b.heads.at(-2)!);
    } else if (b.main || partner) {
      const one = (b.main || partner)!;
      const split = splitOne(one, rank);
      if (split) [role, name] = split;
      else if (b.main && !b.heads.length && !b.post) {
        [role, name] = [one, place.name]; // another role at the same place
        location ??= place.location;
      } else if (rank(one) > 0) role = one;
      else name = one;
    }
    if (name) place = { name, location };
    return { role, name, location, unsure, b };
  });
}

function sections(lines: string[], kind: string): string[][] {
  const out: string[][] = [];
  let cur: string[] | undefined;
  for (const l of lines) {
    const h = heading(l);
    if (h) {
      cur = h === kind ? [] : undefined;
      if (cur) out.push(cur);
    } else cur?.push(l);
  }
  return out;
}

// --- work ---

const TITLE_WORDS = /\b(engineer|developer|programmer|intern|internship|manager|analyst|assistant|designer|scientist|consultant|lead|director|specialist|coordinator|associate|officer|researcher|architect|administrator|technician|representative|fellow|teacher|tutor|instructor|head|president|vp|founder|co-?founder|owner|contractor|freelancer?|volunteer|advisor|strategist|editor|writer|accountant|auditor|clerk|supervisor|executive|agent|student|professor|lecturer|operator|recruiter|staff|principal|senior|junior|sr|jr|chief|cto|ceo|cfo|coo|member|ambassador|mentor)\b/gi;
const ORG_WORDS = /\b(inc|ltd|llc|llp|corp|corporation|company|group|labs?|technologies|technology|solutions|systems|bank|university|college|institute|government|agency|department|ministry|canada|services|consulting|studios?|ventures|partners|holdings|foundation|hospital|gmbh|plc|school|council|association|society|club|centre|center)\b/gi;
const titleRank = (s: string) => count(s, TITLE_WORDS) - count(s, ORG_WORDS);

const TYPES: [RegExp, string][] = [
  [/\b(intern|internship|co-?op)\b/i, 'Internship'],
  [/\bfreelance/i, 'Freelance'],
  [/\bcontract/i, 'Contract'],
  [/\bpart[- ]time\b/i, 'Part-time'],
  [/\bfull[- ]time\b/i, 'Full-time'],
  [/\bvolunteer/i, 'Volunteer'],
  [/\btemporary\b/i, 'Temporary'],
];
// "(internship)" or "(Freelance)" after a title is the employment type, not part of the title.
const TYPE_NOTE = /\s*\([^)]*\b(?:intern|internship|co-?op|freelance|contract|part[- ]time|full[- ]time|temporary|volunteer)\b[^)]*\)/i;

export function parseWork(lines: string[]): Entry[] {
  return sections(lines, 'work')
    .flatMap((s) => resolve(blocks(s), titleRank))
    .filter((r) => r.role || r.name)
    .map(({ role = '', name, location, unsure, b }) =>
      compact({
        company: name,
        title: role.replace(TYPE_NOTE, '').trim(),
        employmentType: TYPES.find(([re]) => re.test(role))?.[1],
        location,
        arrangement: /^remote$/i.test(location ?? '') ? 'Remote' : /^hybrid$/i.test(location ?? '') ? 'Hybrid' : undefined,
        start: b.d.from,
        end: b.d.to,
        current: b.d.current || undefined,
        description: b.body,
        review: [...(b.d.bareFrom ? ['start'] : []), ...(b.d.bareTo ? ['end'] : []), ...(unsure ? ['title', 'company'] : [])],
      }),
    );
}

// --- education ---

const DEGREES: [RegExp, string][] = [
  [/\b(ph\.?\s?d|doctor(ate)?|d\.?phil)(?![a-z])/i, 'Doctorate (PhD)'],
  [/\bm\.?b\.?a(?![a-z])/i, 'MBA'],
  [/\b(master'?s?|m\.?sc|m\.?eng|m\.?a\.?sc|mcs|mfa|mph|m\.s\.|m\.a\.|ms|ma)(?![a-z])/i, 'Master'],
  [/\b(bachelor'?s?|b\.?sc|b\.?eng|b\.?a\.?sc|bcs|bba|bfa|b\.?comm?|b\.?tech|b\.s\.|b\.a\.|bs|ba)(?![a-z])/i, 'Bachelor'],
  [/\bassociate'?s?(?![a-z])/i, 'Associate'],
  [/\bdiploma(?![a-z])/i, 'Diploma'],
  [/\bcertificat/i, 'Certificate'],
  [/\b(high school|secondary school|ossd|ged)(?![a-z])/i, 'High school'],
  [/\b(J\.?D|M\.?D)(?![a-zA-Z])/, 'Professional (JD, MD)'],
];
const SCHOOL_WORDS = /\b(university|universit[ée]|college|institute|school|academy|polytechnic|cegep|conservatory)\b/gi;
const degreeRank = (s: string) => (DEGREES.some(([re]) => re.test(s)) ? 2 : 0) - count(s, SCHOOL_WORDS);
const GPA = /\b(?:c?gpa|grade point average)\b\s*[:\-–]?\s*(\d(?:\.\d{1,2})?)(?:\s*(?:\/|out of)\s*(\d+(?:\.\d+)?))?/i;
const GPA_ONLY = /^(?:cumulative\s+)?(?:c?gpa|grade point average)\b[^a-z]*$/i;
const COURSEWORK = /^(?:relevant\s+|selected\s+|key\s+)?course(?:work|s)\s*[:\-–]\s*/i;

function studyField(degree: string): string | undefined {
  const t = degree
    .replace(/\([^)]*\)/g, '')
    .replace(/,?\s*\b(minor|specialization|concentration|with)\b.*$/i, '')
    .replace(/\bhonou?rs\b/gi, '')
    .trim();
  const m =
    t.match(/\bin\s+(.+)$/i) ??
    t.match(/\bof\s+(?!(?:science|arts|applied science|engineering|fine arts)$)(.+)$/i) ??
    t.match(/^(?:B\.?S\.?c?|B\.?A\.?(?:Sc)?|B\.?Eng|B\.?Comm?|B\.?Tech|BCS|BBA|BFA|M\.?S\.?c?|M\.?A\.?(?:Sc)?|M\.?Eng|MCS|MBA|MFA|Ph\.?D)\.?[,:]?\s+(.+)$/);
  return m?.[1].replace(/[\s,;|–—-]+$/, '').trim() || undefined;
}

export function parseEducation(lines: string[]): Entry[] {
  return sections(lines, 'education')
    .flatMap((s) => resolve(blocks(s), degreeRank))
    .filter((r) => r.role || r.name)
    .map(({ role = '', name, location, unsure, b }) => {
      const gpa = [role, ...b.body].join('\n').match(GPA);
      const degree = role.replace(/[,;|(]?\s*\b(?:c?gpa|grade point average)\b.*$/i, '').trim();
      const degreeType = DEGREES.find(([re]) => re.test(degree))?.[1];
      const end = b.d.single ? b.d.asEnd : b.d.to;
      const inProgress = b.d.current || b.d.expected || (!!end && end > thisMonth());
      const coursework = b.body.find((x) => COURSEWORK.test(x));
      return compact({
        school: name,
        degreeType,
        degreeName: degreeType ? degree.replace(/,?\s*\bminor\b.*$/i, '').trim() : undefined,
        fieldOfStudy: degreeType ? studyField(degree) : degree,
        minor: degree.match(/\bminor\s+(?:in\s+)?([^,;|()]+)/i)?.[1].trim(),
        gpa: gpa ? Number(gpa[1]) : undefined,
        gpaScale: gpa?.[2] ? Number(gpa[2]) : undefined,
        start: b.d.single ? undefined : b.d.from,
        end,
        current: inProgress || undefined,
        status: end || b.d.current ? (inProgress ? 'In progress' : 'Graduated') : undefined,
        location,
        coursework: coursework?.replace(COURSEWORK, '').trim(),
        description: b.body
          .filter((x) => x !== coursework && !GPA_ONLY.test(x))
          .map((x) => `- ${x}`)
          .join('\n'),
        review: [...(!b.d.single && b.d.bareFrom ? ['start'] : []), ...((b.d.single ? b.d.bareFrom : b.d.bareTo) ? ['end'] : []), ...(unsure ? ['school'] : [])],
      });
    });
}

/** The name at the top of the resume, when the first line looks like one. */
export function parseName(lines: string[]): { first: string; last: string } | undefined {
  const line = lines[0]?.split('\t')[0].trim();
  if (!line || /[\d@|:/]/.test(line) || heading(line) || /\b(resume|résumé|curriculum|vitae|cv)\b/i.test(line)) return undefined;
  const words = line.split(/\s+/);
  if (words.length < 2 || words.length > 4 || !words.every((w) => /^\p{Lu}[\p{L}'.-]*$/u.test(w))) return undefined;
  const fix = (w: string) => (w.length > 1 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);
  return { first: fix(words[0]), last: fix(words.at(-1)!) };
}
