import { STATUSES, findApplication, upsertApplication } from '../core/applications';
import { eligibility, salaryLabel, signals, type EligibilityStatus } from '../core/job/insights';
import { COUNTRIES, countryName } from '../core/registry/countries';
import { SearchSelect, useToast } from '../ui/components';
import { usePanel } from './context';
import { openEditor } from './windows';

const ELIGIBILITY: Record<EligibilityStatus, [string, string]> = {
  eligible: ['success', 'Eligible'],
  needs_sponsorship: ['warning', 'Needs sponsorship'],
  not_authorized: ['danger', 'Not authorized'],
  unknown: ['warning', 'Check eligibility'],
  no_record: ['', ''],
};

export function JobCard() {
  const { job, host, tab, profile, applications, jobCountry, setJobCountry } = usePanel();
  const toast = useToast();
  if (!job)
    return (
      <section className="card card-body small muted">
        No job posting detected{host ? ` on ${host}` : ''}. Autofill still works on any application form.
      </section>
    );

  const sig = signals(job.description);
  const countries = jobCountry ? [jobCountry] : job.countries;
  const elig = eligibility(profile.data, { ...job, countries });
  const app = findApplication(applications.data, job.url);
  const salary = salaryLabel(job.salary);
  const track = async (status: (typeof STATUSES)[number]) => {
    await applications.save(upsertApplication(applications.data, { ...job, salary, country: countries[0] }, { status, ...(status === 'applied' ? { appliedAt: new Date().toISOString() } : {}) }));
    toast(status === 'saved' ? 'Job saved' : `Marked as ${status}`);
  };

  return (
    <section className="card card-body stack sm">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="job-logo" aria-hidden>
          {(job.company || job.title || '?').trim()[0].toUpperCase()}
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          {job.company && <div className="small muted">{job.company}</div>}
          <div className="job-title">{job.title || 'Untitled posting'}</div>
          <div className="small muted">{[job.location, salary].filter(Boolean).join(' · ')}</div>
          {tab?.url && job.url !== tab.url && <div className="small faint">From the posting you opened before this page</div>}
        </div>
      </div>
      <div className="row wrap">
        {elig.map((e) =>
          e.status === 'no_record' ? (
            <button key={e.country} className="link-btn" onClick={() => openEditor('#/workAuth')}>
              Add work authorization for {countryName(e.country)}
            </button>
          ) : (
            <span key={e.country} className={`badge ${ELIGIBILITY[e.status][0]}`} title={e.message}>
              {ELIGIBILITY[e.status][1]} · {countryName(e.country)}
            </span>
          ),
        )}
        {job.remote && <span className="badge accent">Remote</span>}
        {sig.noSponsorship && <span className="badge danger">No sponsorship</span>}
        {sig.sponsorshipAvailable && <span className="badge success">Sponsorship available</span>}
        {sig.clearance && <span className="badge warning">Clearance</span>}
        {sig.citizenshipRequired && <span className="badge warning">Citizens only</span>}
      </div>
      {(job.countries.length !== 1 || jobCountry !== job.countries[0]) && (
        <SearchSelect
          className="compact"
          aria-label="Job country, used for work authorization answers"
          placeholder="Job country not clear: search for it"
          options={COUNTRIES.map((c): [string, string] => [c.code, c.name])}
          value={jobCountry}
          onChange={(v) => setJobCountry(v ?? '')}
        />
      )}
      <div className="row between job-track">
        {app ? (
          <select className="input" style={{ width: 'auto', height: 28 }} aria-label="Application status" value={app.status} onChange={(e) => track(e.target.value as (typeof STATUSES)[number])}>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        ) : (
          <button className="btn ghost sm" onClick={() => track('saved')}>
            Save job
          </button>
        )}
        {app?.status !== 'applied' && (
          <button className="btn ghost sm" onClick={() => track('applied')}>
            Mark as applied
          </button>
        )}
      </div>
    </section>
  );
}
