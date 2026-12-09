import { useState } from 'react';
import type { DocumentMeta } from '../../core/documents/documents';
import { isEmpty, now, records, recordTitle } from '../../core/profile/model';
import type { Value } from '../../core/profile/types';
import { getField } from '../../core/registry/fields';
import { applyProposal, mergeProposals, revertProposal, type Proposal } from '../../core/sync/proposals';
import { parseResume, resumeProposals } from '../../core/sync/resume';
import { EmptyState, useToast } from '../../ui/components';
import { useRecord, useSettings } from '../../ui/hooks';
import { useProfile } from '../profile-context';
import { Documents } from './Documents';

const show = (v: Value | undefined) => (isEmpty(v) ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
const sourceLabel = (p: Proposal) => (p.source.type === 'resume' ? `Resume: ${p.source.name ?? 'document'}` : `Application${p.source.url ? ` at ${new URL(p.source.url).host}` : ''}`);

/** Resume documents propose profile updates on import (when sync is on) or on demand. */
export function DocumentsWithSync() {
  const { saved } = useProfile();
  const { settings } = useSettings();
  const proposals = useRecord<Proposal[]>('proposals', []);
  const toast = useToast();
  const onImported = async (meta: DocumentMeta, text: string, auto?: boolean) => {
    if (auto && !(settings.resumeSync && settings.suggestProfileUpdates)) return;
    const incoming = resumeProposals(saved, parseResume(text), meta);
    const next = mergeProposals(proposals.data, incoming);
    const added = next.length - proposals.data.length;
    await proposals.save(next);
    toast(added ? `${added} profile update${added > 1 ? 's' : ''} suggested from ${meta.name}. Review them under Profile updates.` : `${meta.name} matches your profile.`);
  };
  return <Documents onImported={onImported} />;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (v: Value) => (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? `${MONTH_NAMES[Number(v.slice(5)) - 1]} ${v.slice(0, 4)}` : '');

/** A job or degree found in a resume, shown the way it reads on the resume. */
function RecordPreview({ section, record }: { section: string; record: Record<string, Value> }) {
  const when = [month(record.start), record.current && section === 'work' ? 'Present' : month(record.end)].filter(Boolean).join(' – ');
  const details = [when, record.location, record.employmentType, record.status, record.gpa && `GPA ${record.gpa}`].filter(Boolean).join(' · ');
  const text = [record.description, record.coursework && `Coursework: ${record.coursework}`].filter(Boolean).join('\n');
  return (
    <div className="record-preview">
      <strong>{recordTitle(section, { id: '', ...record })}</strong>
      {details && <div className="muted small">{details}</div>}
      {text && <div className="small clamp">{String(text)}</div>}
    </div>
  );
}

function Diff({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div className="diff">
      <div className="old">
        <div className="faint small">Current {label.toLowerCase()}</div>
        <div className={before ? '' : 'faint'}>{before || 'Empty'}</div>
      </div>
      <div className="new">
        <div className="faint small">Proposed</div>
        <div>{after}</div>
      </div>
    </div>
  );
}

export function Updates() {
  const { saved, commit, dirty } = useProfile();
  const { data: proposals, save } = useRecord<Proposal[]>('proposals', []);
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pending = proposals.filter((p) => p.status === 'pending');
  const history = proposals.filter((p) => p.status !== 'pending').slice(0, 50);

  const context = (p: Proposal) => {
    if (!p.recordId) return '';
    const section = getField(p.path)?.section;
    const r = section ? records(saved, section).find((x) => x.id === p.recordId) : undefined;
    return section && r ? recordTitle(section, r) : '';
  };

  // Accepting writes the saved profile directly, so unsaved edits elsewhere would be overwritten.
  const guard = () => (dirty ? (toast('Save or discard your profile edits first', true), false) : true);

  const accept = async (list: Proposal[]) => {
    if (!guard() || !list.length) return;
    let profile = saved;
    const done = new Map<string, Proposal>();
    for (const prop of list) {
      try {
        const r = applyProposal(profile, prop);
        profile = r.profile;
        done.set(prop.id, r.proposal);
      } catch {
        done.set(prop.id, { ...prop, status: 'rejected', resolvedAt: now() }); // its record was deleted
      }
    }
    await commit(profile);
    await save(proposals.map((p) => done.get(p.id) ?? p));
    setPicked(new Set());
    toast(`Applied ${list.length} update${list.length > 1 ? 's' : ''}. You can revert them below.`);
  };

  const reject = async (list: Proposal[]) => {
    const ids = new Set(list.map((p) => p.id));
    await save(proposals.map((p) => (ids.has(p.id) ? { ...p, status: 'rejected', resolvedAt: now() } : p)));
    setPicked(new Set());
  };

  const revert = async (prop: Proposal) => {
    if (!guard()) return;
    try {
      const r = revertProposal(saved, prop);
      await commit(r.profile);
      await save(proposals.map((p) => (p.id === prop.id ? r.proposal : p)));
      toast('Reverted');
    } catch {
      toast('That record no longer exists, so there is nothing to revert.', true);
    }
  };

  const selected = pending.filter((p) => picked.has(p.id));
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));

  return (
    <div className="stack lg">
      {pending.length === 0 ? (
        <EmptyState title="No pending updates">When a new resume or an edit you make in an application differs from your profile, the change shows up here for review. Nothing is changed until you accept it.</EmptyState>
      ) : (
        <section className="card card-body stack">
          <div className="row between wrap">
            <h2>
              Pending <span className="badge accent">{pending.length}</span>
            </h2>
            <div className="row wrap">
              <button className="btn sm" disabled={!selected.length} onClick={() => reject(selected)}>
                Reject selected
              </button>
              <button className="btn sm" disabled={!selected.length} onClick={() => accept(selected)}>
                Accept selected
              </button>
              <button className="btn primary sm" onClick={() => accept(pending)}>
                Accept all
              </button>
            </div>
          </div>
          {pending.map((p) => (
            <div key={p.id} className="proposal">
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.label}`} />
              <div className="stack sm grow">
                <div className="row wrap">
                  <strong>{p.label}</strong>
                  {context(p) && <span className="muted small">{context(p)}</span>}
                  <span className={`badge ${p.kind === 'conflict' ? 'warning' : p.kind === 'add' ? 'success' : 'accent'}`}>{p.kind === 'add' ? 'New' : p.kind === 'conflict' ? 'Conflict' : 'Changed'}</span>
                  <span className="faint small">{sourceLabel(p)}</span>
                </div>
                {p.record ? (
                  <RecordPreview section={p.path} record={p.record} />
                ) : p.path === 'skills' ? (
                  <div>{show(p.proposed)}</div>
                ) : (
                  <Diff label={p.label} before={show(p.previous)} after={show(p.proposed)} />
                )}
              </div>
              <div className="row">
                <button className="btn ghost sm" onClick={() => reject([p])}>
                  Reject
                </button>
                <button className="btn sm" onClick={() => accept([p])}>
                  Accept
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {history.length > 0 && (
        <section className="card card-body stack sm">
          <h2>History</h2>
          <p className="small muted">Applied updates keep the previous value, so you can undo them.</p>
          {history.map((p) => (
            <div key={p.id} className="row between history-row">
              <span className="grow small">
                <strong>{p.label}</strong> {show(p.proposed)} <span className="faint">· {sourceLabel(p)}</span>
              </span>
              <span className={`badge ${p.status === 'applied' ? 'success' : ''}`}>{p.status}</span>
              {p.status === 'applied' && (
                <button className="btn ghost sm" onClick={() => revert(p)}>
                  Revert
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
