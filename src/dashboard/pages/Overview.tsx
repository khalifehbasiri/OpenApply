import { completion, records } from '../../core/profile/model';
import { useProfile } from '../profile-context';

export function Overview() {
  const { saved } = useProfile();
  const c = completion(saved);
  const stats: [string, number][] = [
    ['Saved skills', records(saved, 'skills').length],
    ['Work experiences', records(saved, 'work').length],
    ['Education records', records(saved, 'education').length],
    ['Projects & stories', records(saved, 'projects').length + records(saved, 'stories').length],
  ];
  return (
    <div className="stack lg">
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
      </section>
      <div className="stats">
        {stats.map(([label, n]) => (
          <div className="card stat" key={label}>
            <div className="lbl">{label}</div>
            <div className="num">{n}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
