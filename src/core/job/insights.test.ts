import { describe, expect, it } from 'vitest';
import { emptyProfile } from '../profile/model';
import { eligibility, salaryLabel, signals } from './insights';

describe('job insights', () => {
  it('detects sponsorship and clearance language', () => {
    expect(signals('We are unable to sponsor visas for this role.').noSponsorship).toBe(true);
    expect(signals('Visa sponsorship is not available.').noSponsorship).toBe(true);
    expect(signals('Visa sponsorship is available for exceptional candidates.')).toMatchObject({ noSponsorship: false, sponsorshipAvailable: true });
    expect(signals('Requires an active Top Secret clearance.').clearance).toBe(true);
    expect(signals('Great benefits and a sponsor-matched 401k.').noSponsorship).toBe(false);
  });

  it('assesses eligibility per country from your records only', () => {
    const p = emptyProfile();
    p.lists.workAuth = [
      { id: 'a', country: 'CA', authorized: 'YES', sponsorshipNow: 'NO', sponsorshipFuture: 'NO' },
      { id: 'b', country: 'US', authorized: 'NO', sponsorshipNow: 'YES', sponsorshipFuture: 'YES' },
    ];
    const res = eligibility(p, { countries: ['CA', 'US', 'GB'], description: 'We do not sponsor.' });
    expect(res.map((r) => r.status)).toEqual(['eligible', 'needs_sponsorship', 'no_record']);
    expect(res[1].message).toMatch(/does not sponsor/);
  });

  it('formats salary ranges', () => {
    expect(salaryLabel({ currency: 'CAD', min: 140000, max: 170000, unit: 'YEAR' })).toBe('CAD 140,000 – 170,000 per year');
    expect(salaryLabel({ text: '$120k - $150k' })).toBe('$120k - $150k');
  });
});
