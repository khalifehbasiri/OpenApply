import { useState } from 'react';
import type { DocumentMeta } from '../../core/documents/documents';
import { asBullets, isEmpty, now, records, recordTitle, reviewCount } from '../../core/profile/model';
import type { Value } from '../../core/profile/types';
import { fieldsOf, getField, type FieldDef } from '../../core/registry/fields';
import { applyProposals, mergeProposals, revertProposal, type Proposal } from '../../core/sync/proposals';
import { parseResume, resumeProposals } from '../../core/sync/resume';
import { EmptyState, isWide, useToast } from '../../ui/components';
import { useRecord, useSettings } from '../../ui/hooks';
import { useProfile } from '../profile-context';
import { Documents } from './Documents';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const show = (v: Value | undefined, f?: FieldDef) => {
  if (isEmpty(v)) return '';
  if (f?.type === 'bullets') return asBullets(v).map((b) => `• ${b}`).join('\n');
  if (f?.type === 'month' && typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) return `${MONTH_NAMES[Number(v.slice(5)) - 1]} ${v.slice(0, 4)}`;
  return Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
};
const sourceLabel = (p: Proposal) => (p.source.type === 'resume' ? `Resume: ${p.source.name ?? 'document'}` : `Application${p.source.url ? ` at ${new URL(p.source.url).host}` : ''}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Resumes fill empty fields on import (when sync is on) or on demand; anything else waits for review. */
export function DocumentsWithSync() {
  const { saved, commit, dirty } = useProfile();
  const { settings } = useSettings();
  const proposals = useRecord<Proposal[]>('proposals', []);
  const toast = useToast();
  const onImported = async (meta: DocumentMeta, text: string, onImport?: boolean) => {
    if (onImport && !(settings.resumeSync && settings.suggestProfileUpdates)) return;
    const merged = mergeProposals(proposals.data, resumeProposals(saved, parseResume(text), meta));
    const fresh = merged.slice(0, merged.length - proposals.data.length);
    // With unsaved edits open, saving now would overwrite them, so everything waits for review.
    const { profile, done } = applyProposals(saved, dirty ? [] : fresh.filter((p) => p.auto));
    const saveCount = [...done.values()].filter((p) => p.status === 'applied').length;
    if (saveCount) await commit(profile);
    await proposals.save(merged.map((p) => done.get(p.id) ?? p));
    const flagged = reviewCount(profile) - reviewCount(saved);
    const review = fresh.length - done.size;
    const parts = [
      saveCount && `Saved ${plural(saveCount, 'detail')} from ${meta.name}`,
      flagged > 0 && `${plural(flagged, 'field')} marked in red to check`,
      review && `${plural(review, 'update')} to review under Profile updates`,
    ].filter(Boolean);
    toast(parts.length ? `${parts.join('. ')}.` : `${meta.name} matches your profile.`);
  };
  return <Documents onImported={onImported} />;
}

/** A job or degree found in a resume, one labeled field each, bullets as a list. */
function RecordPreview({ section, record }: { section: string; record: Record<string, Value> }) {
  return (
    <dl className="record-preview">
      {fieldsOf(section)
        .filter((f) => !isEmpty(record[f.key]))
        .map((f) => (
          <div key={f.key} className={isWide(f) ? 'wide' : undefined}>
            <dt>{f.label}</dt>
            <dd>
              {f.type === 'bullets' ? (
                <ul>
                  {asBullets(record[f.key]).map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              ) : (
                show(record[f.key], f)
              )}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function Diff({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div className="diff">
      <div className="old">
        <div className="faint small">Current {label.toLowerCase()}</div>
        <div className={before ? 'pre-line' : 'faint'}>{before || 'Empty'}</div>
      </div>
      <div className="new">
        <div className="faint small">Proposed</div>
        <div className="pre-line">{after}</div>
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
    const { profile, done } = applyProposals(saved, list);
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
                  <Diff label={p.label} before={show(p.previous, getField(p.path))} after={show(p.proposed, getField(p.path))} />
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
                <strong>{p.label}</strong> {show(p.proposed, getField(p.path))} <span className="faint">· {sourceLabel(p)}{p.auto ? ' · saved automatically' : ''}</span>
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
