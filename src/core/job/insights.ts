import type { JobPosting } from '../../content/types';
import { records } from '../profile/model';
import type { Profile } from '../profile/types';
import { countryName } from '../registry/countries';

const NO_SPONSOR = /\b(no|not|unable to|cannot|can ?not|will not|won'?t|do not|does not) (offer |provide |support |be able to )?(visa |immigration |work permit )?sponsor(ship)?\b|\bsponsorship (is )?not (available|offered|provided)|\bwithout (the need for )?(visa )?sponsorship\b|\bmust be (legally )?authori[sz]ed to work\b.*\bwithout\b/i;
const SPONSOR = /\b(visa|immigration) sponsorship (is )?(available|offered|provided)\b|\bwe (will|can|do) sponsor\b|\bopen to sponsor(ing)?\b/i;
const CLEARANCE = /\b(security clearance|secret clearance|top secret|ts\/sci|public trust)\b/i;
const CITIZENS_ONLY = /\b(us|u\.s\.|canadian|uk|british) citizens? (only|required)\b|\bmust be a (us|u\.s\.|canadian) citizen\b/i;

export interface JobSignals {
  noSponsorship: boolean;
  sponsorshipAvailable: boolean;
  clearance: boolean;
  citizenshipRequired: boolean;
}

export function signals(text: string): JobSignals {
  return { noSponsorship: NO_SPONSOR.test(text), sponsorshipAvailable: SPONSOR.test(text), clearance: CLEARANCE.test(text), citizenshipRequired: CITIZENS_ONLY.test(text) };
}

export type EligibilityStatus = 'eligible' | 'needs_sponsorship' | 'not_authorized' | 'unknown' | 'no_record';

export interface Eligibility {
  country: string;
  status: EligibilityStatus;
  message: string;
}

/** Compare the job's countries with your per-country work authorization. Never inferred from anything else. */
export function eligibility(profile: Profile, job: Pick<JobPosting, 'countries' | 'description'>): Eligibility[] {
  const s = signals(job.description);
  return job.countries.map((country) => {
    const name = countryName(country);
    const r = records(profile, 'workAuth').find((x) => x.country === country);
    if (!r) return { country, status: 'no_record', message: `Add your work authorization for ${name} to check eligibility.` };
    const needs = r.sponsorshipNow === 'YES' || r.sponsorshipFuture === 'YES';
    if (r.authorized === 'NO' && !needs) return { country, status: 'not_authorized', message: `You said you are not authorized to work in ${name}.` };
    if (needs) return { country, status: 'needs_sponsorship', message: s.noSponsorship ? `You need sponsorship in ${name}, and this posting says it does not sponsor.` : `You need sponsorship in ${name}. Check whether this employer sponsors.` };
    if (r.authorized === 'YES') return { country, status: 'eligible', message: `You are authorized to work in ${name}.` };
    return { country, status: 'unknown', message: `Your ${name} work authorization answers are incomplete.` };
  });
}

export function salaryLabel(salary: JobPosting['salary']): string | undefined {
  if (!salary) return undefined;
  if (salary.text) return salary.text;
  const fmt = (n?: number) => (n ? new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(n) : undefined);
  const range = [fmt(salary.min), fmt(salary.max)].filter(Boolean).join(' – ');
  const unit = salary.unit ? ` per ${salary.unit.toLowerCase()}` : '';
  return range ? `${salary.currency ?? ''} ${range}${unit}`.trim() : undefined;
}
