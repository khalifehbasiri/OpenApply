import type { JobPosting } from '../content/types';
import { newId, now } from './profile/model';
import { normalize } from './recognition/text';

export interface SavedAnswer {
  id: string;
  question: string;
  answer: string;
  /** Learned question class, e.g. "company_motivation". */
  intent?: string;
  scope: { type: 'general' | 'company' | 'role'; company?: string; role?: string };
  createdAt: string;
}

export type ApplicationStatus = 'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn';

export interface Application {
  id: string;
  company: string;
  title: string;
  url: string;
  location?: string;
  salary?: string;
  country?: string;
  status: ApplicationStatus;
  savedAt: string;
  appliedAt?: string;
  resumeId?: string;
  description?: string;
  /** Answers given for this application only (salary, sponsorship, motivation...). */
  answers: { question: string; answer: string; fieldId?: string; at: string }[];
  notes?: string;
}

export const STATUSES: ApplicationStatus[] = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn'];

const INTENTS: [string, RegExp][] = [
  ['company_motivation', /why (do you want|are you interested|.*work (here|at|for))|interest(ed)? in (this|our) (company|team)|what (excites|attracts) you/],
  ['role_motivation', /why (this|the) (role|position)|interest(ed)? in (this|the) (role|position)/],
  ['self_introduction', /tell us about yourself|introduce yourself|about you\b/],
  ['strengths', /strength|what makes you a good fit|why should we hire/],
  ['challenge', /challenge|difficult|obstacle|conflict/],
  ['achievement', /proud|accomplishment|achievement/],
  ['cover_letter', /cover letter/],
  ['heard_about', /how did you hear|where did you (hear|find)|referr/],
];

/** Classify an open-ended question so its intent can be learned separately from the answer. */
export const intentOf = (question: string) => INTENTS.find(([, re]) => re.test(normalize(question)))?.[0];

/**
 * A saved answer for this exact question, preferring the most specific scope that applies.
 * Company answers only apply to that company; role answers only to matching job titles.
 */
export function findAnswer(answers: SavedAnswer[], question: string, job: { company?: string; title?: string }): SavedAnswer | undefined {
  const q = normalize(question);
  const company = normalize(job.company);
  const title = normalize(job.title);
  const applies = (a: SavedAnswer) =>
    a.scope.type === 'general' || (a.scope.type === 'company' && !!company && normalize(a.scope.company) === company) || (a.scope.type === 'role' && !!title && title.includes(normalize(a.scope.role)));
  const rank = { company: 0, role: 1, general: 2 };
  return answers.filter((a) => normalize(a.question) === q && applies(a)).sort((a, b) => rank[a.scope.type] - rank[b.scope.type])[0];
}


/** Same posting regardless of tracking parameters. */
export const jobKey = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return url;
  }
};

export const findApplication = (apps: Application[], url: string) => apps.find((a) => jobKey(a.url) === jobKey(url));

/** Create or update the application for this posting. */
export function upsertApplication(apps: Application[], job: Pick<JobPosting, 'url' | 'title' | 'company' | 'location' | 'description'> & { salary?: string; country?: string }, patch: Partial<Application> = {}): Application[] {
  const existing = findApplication(apps, job.url);
  if (existing) return apps.map((a) => (a === existing ? { ...a, ...patch } : a));
  const created: Application = {
    id: newId('app'),
    company: job.company ?? '',
    title: job.title ?? '',
    url: job.url,
    location: job.location,
    salary: job.salary,
    country: job.country,
    description: job.description?.slice(0, 20_000),
    status: 'saved',
    savedAt: now(),
    answers: [],
    ...patch,
  };
  return [created, ...apps];
}
