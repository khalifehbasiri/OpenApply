import { useState } from 'react';
import { STATUSES, type Application, type ApplicationStatus } from '../../core/applications';
import { normalize } from '../../core/recognition/text';
import { EmptyState, cx, useConfirm } from '../../ui/components';
import { useRecord } from '../../ui/hooks';

const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString() : '');

export function Applications() {
  const { data: apps, save } = useRecord<Application[]>('applications', []);
  const confirm = useConfirm();
  const [status, setStatus] = useState<ApplicationStatus | 'all'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const update = (id: string, patch: Partial<Application>) => save(apps.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const shown = apps.filter((a) => (status === 'all' || a.status === status) && (!q || normalize(`${a.company} ${a.title} ${a.location}`).includes(normalize(q))));

  if (!apps.length) return <EmptyState title="No applications yet">Save a job or mark it as applied from the side panel and it appears here, with the answers you gave.</EmptyState>;

  return (
    <div className="stack">
      <div className="row wrap">
        <div className="chips">
          {(['all', ...STATUSES] as const).map((s) => {
            const n = s === 'all' ? apps.length : apps.filter((a) => a.status === s).length;
            return (
              <button key={s} className={cx('chip selectable', status === s && 'on')} onClick={() => setStatus(s)} aria-pressed={status === s}>
                {s} · {n}
              </button>
            );
          })}
        </div>
        <span className="grow" />
        <input className="input" style={{ width: 220 }} type="search" placeholder="Search company or title" aria-label="Search applications" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {shown.map((a) => (
        <section key={a.id} className="card card-body stack sm">
          <div className="row wrap">
            <div className="grow" style={{ minWidth: 200 }}>
              <strong>{a.title || 'Untitled role'}</strong>
              <div className="small muted">{[a.company, a.location, a.salary].filter(Boolean).join(' · ')}</div>
              <div className="small faint">
                Saved {date(a.savedAt)}
                {a.appliedAt && ` · Applied ${date(a.appliedAt)}`}
              </div>
            </div>
            <select className="input" style={{ width: 'auto' }} aria-label={`Status for ${a.title}`} value={a.status} onChange={(e) => update(a.id, { status: e.target.value as ApplicationStatus, ...(e.target.value === 'applied' && !a.appliedAt ? { appliedAt: new Date().toISOString() } : {}) })}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <a className="btn sm" href={a.url} target="_blank" rel="noreferrer noopener">
              Open posting
            </a>
            <button className="btn ghost sm" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
              {open === a.id ? 'Hide' : 'Details'}
            </button>
          </div>
          {open === a.id && (
            <div className="stack sm">
              <div className="field">
                <label htmlFor={`notes-${a.id}`}>Notes</label>
                <textarea id={`notes-${a.id}`} className="input" rows={3} defaultValue={a.notes} onBlur={(e) => e.target.value !== (a.notes ?? '') && update(a.id, { notes: e.target.value })} />
              </div>
              {a.answers.length > 0 && (
                <div className="stack sm">
                  <h3>Answers given in this application</h3>
                  {a.answers.map((x, i) => (
                    <div key={i} className="callout small">
                      <strong>{x.question}</strong>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{x.answer}</div>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <button className="btn danger sm" onClick={async () => (await confirm({ title: `Delete ${a.title || 'this application'}?`, body: 'Its notes and answers are deleted too.', confirm: 'Delete', danger: true })) && save(apps.filter((x) => x.id !== a.id))}>
                  Delete application
                </button>
              </div>
            </div>
          )}
        </section>
      ))}
      {!shown.length && <p className="muted">No applications match.</p>}
    </div>
  );
}
