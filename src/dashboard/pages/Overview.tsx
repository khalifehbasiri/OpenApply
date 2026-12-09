import type { Application, SavedAnswer } from '../../core/applications';
import type { DocumentMeta } from '../../core/documents/documents';
import { emptyKB, type KB } from '../../core/learning/kb';
import { completion, records } from '../../core/profile/model';
import type { Proposal } from '../../core/sync/proposals';
import { Switch } from '../../ui/components';
import { useRecord, useSettings } from '../../ui/hooks';
import { useProfile } from '../profile-context';

export function Overview() {
  const { saved } = useProfile();
  const { settings, update } = useSettings();
  const apps = useRecord<Application[]>('applications', []).data;
  const answers = useRecord<SavedAnswer[]>('answers', []).data;
  const docs = useRecord<DocumentMeta[]>('documents', []).data;
  const kb = useRecord<KB>('kb', emptyKB()).data;
  const pending = useRecord<Proposal[]>('proposals', []).data.filter((p) => p.status === 'pending').length;
  const c = completion(saved);

  const stats: [string, number, string][] = [
    ['Applications', apps.length, '#/applications'],
    ['Applied', apps.filter((a) => a.status !== 'saved').length, '#/applications'],
    ['Resumes & documents', docs.length, '#/documents'],
    ['Saved answers', answers.length, '#/answers'],
    ['Learned mappings', kb.mappings.length, '#/mappings'],
    ['Skills', records(saved, 'skills').length, '#/skills'],
  ];
  const next = [
    !records(saved, 'workAuth').length && ['Add your work authorization', 'Needed to answer eligibility and sponsorship questions.', '#/workAuth'],
    !docs.some((d) => d.kind === 'resume') && ['Upload a resume', 'Used for upload fields, prompts and profile suggestions.', '#/documents'],
    !records(saved, 'work').length && ['Add work experience', 'Fills employment history sections.', '#/work'],
  ].filter(Boolean) as [string, string, string][];

  return (
    <div className="stack lg">
      {pending > 0 && (
        <a className="callout accent row between" href="#/updates" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span>
            <strong>
              {pending} profile update{pending > 1 ? 's' : ''} to review
            </strong>
            <br />
            <span className="small muted">Found in your resumes and applications. Nothing changes until you accept.</span>
          </span>
          <span className="btn sm">Review</span>
        </a>
      )}

      <section className="card card-body stack sm">
        <div className="row between">
          <h2>Profile completion</h2>
          <strong>{c.percent}%</strong>
        </div>
        <div className="progress" role="progressbar" aria-valuenow={c.percent} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${c.percent}%` }} />
        </div>
        <p className="small muted">
          {c.done} of {c.total} core items. Optional disclosures like self-identification never count against you.
        </p>
        {next.map(([title, why, href]) => (
          <a key={href} href={href} className="next-step">
            <strong>{title}</strong> <span className="muted small">{why}</span>
          </a>
        ))}
      </section>

      <div className="stats">
        {stats.map(([label, n, href]) => (
          <a className="card stat" key={label} href={href}>
            <div className="lbl">{label}</div>
            <div className="num">{n}</div>
          </a>
        ))}
      </div>

      {apps.length > 0 && (
        <section className="card card-body stack sm">
          <div className="row between">
            <h2>Recent applications</h2>
            <a href="#/applications" className="small">
              View all
            </a>
          </div>
          {apps.slice(0, 5).map((a) => (
            <div key={a.id} className="row between history-row">
              <span className="grow">
                <strong>{a.title || 'Untitled role'}</strong> <span className="muted small">{a.company}</span>
              </span>
              <span className="badge accent">{a.status}</span>
            </div>
          ))}
        </section>
      )}

      <section className="card card-body stack sm">
        <h2>Profile sync</h2>
        <Switch checked={settings.suggestProfileUpdates} onChange={(v) => update({ suggestProfileUpdates: v })} label="Suggest updates from resumes and application edits" help="Proposals only. Your profile changes when you accept them, and every accepted change can be reverted." />
      </section>
    </div>
  );
}
