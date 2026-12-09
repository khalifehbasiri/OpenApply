import { useState, type ReactNode } from 'react';
import { confirmField, isEmpty, newId, recordTitle, reviewNotes, setValue, stamp } from '../../core/profile/model';
import type { Rec, Value } from '../../core/profile/types';
import { SECTIONS, fieldsOf, type SectionDef } from '../../core/registry/fields';
import type { Proposal } from '../../core/sync/proposals';
import { EmptyState, FieldInput, isWide, useConfirm } from '../../ui/components';
import { useRecord } from '../../ui/hooks';
import { useProfile } from '../profile-context';

export const sectionsOnPage = (page: string) => SECTIONS.filter((s) => (s.page ?? s.id) === page);

const short = (v: Value) => {
  const s = Array.isArray(v) ? v.join(', ') : String(v ?? '');
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
};

/** Pending updates by field ("contact.email" or "work.title#recordId"), shown as red flags on the field. */
function usePendingByField() {
  const { data } = useRecord<Proposal[]>('proposals', []);
  const map = new Map<string, Proposal>();
  for (const p of data) if (p.status === 'pending' && !p.record && p.path !== 'skills') map.set(`${p.path}#${p.recordId ?? ''}`, p);
  return (fieldId: string, recordId = ''): ReactNode => {
    const p = map.get(`${fieldId}#${recordId}`);
    return p ? (
      <>
        {p.source.type === 'resume' ? 'Your resume' : 'A recent application'} says “{short(p.proposed)}”. <a href="#/updates">Review the update</a>
      </>
    ) : undefined;
  };
}

/** Any profile page, generated from the registry: object sections become forms, list sections become record cards. */
export function SectionPage({ page }: { page: string }) {
  return (
    <div className="stack lg">
      {sectionsOnPage(page).map((s) => (s.list ? <RecordList key={s.id} section={s} /> : <SectionForm key={s.id} section={s} />))}
    </div>
  );
}

function SectionForm({ section }: { section: SectionDef }) {
  const { draft, setDraft, errors } = useProfile();
  const pending = usePendingByField();
  return (
    <section className="card">
      <div className="card-head">
        <h2>{section.label}</h2>
      </div>
      <div className="card-body stack">
        {section.description && <p className="muted small">{section.description}</p>}
        <div className="grid">
          {fieldsOf(section.id)
            .filter((f) => !f.computed)
            .map((f) => (
              <div key={f.id} data-field={f.id} className={isWide(f) ? 'span-all' : undefined}>
                <FieldInput field={f} value={draft.data[section.id]?.[f.key]} error={errors[f.id]} flag={pending(f.id)} onChange={(v) => setDraft((p) => setValue(p, f.id, v))} />
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

function RecordList({ section }: { section: SectionDef }) {
  const { draft, setDraft, errors } = useProfile();
  const pending = usePendingByField();
  const confirm = useConfirm();
  const items = draft.lists[section.id] ?? [];
  const fields = fieldsOf(section.id).filter((f) => !f.computed);
  const singular = section.label.replace(/s$/, '').toLowerCase();
  const [justAdded, setJustAdded] = useState<string>();

  const update = (fn: (list: Rec[]) => Rec[], stampId?: string) =>
    setDraft((p) => {
      const next = { ...p, lists: { ...p.lists, [section.id]: fn(p.lists[section.id] ?? []) } };
      if (stampId) stamp(next, `${section.id}:${stampId}`, 'manual');
      return next;
    });
  const add = () => {
    const id = newId(section.id);
    update((l) => [{ id }, ...l], id);
    setJustAdded(id);
  };
  const move = (i: number, d: number) =>
    update((l) => {
      const n = [...l];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const remove = async (r: Rec) => {
    if (await confirm({ title: `Delete this ${singular}?`, body: recordTitle(section.id, r), confirm: 'Delete', danger: true })) update((l) => l.filter((x) => x.id !== r.id));
  };

  return (
    <section className="stack">
      <div className="row between">
        <div className="stack sm" style={{ gap: 2 }}>
          <h2>{section.label}</h2>
          {section.description && <p className="muted small">{section.description}</p>}
        </div>
        <button className="btn primary sm" onClick={add}>
          + Add {singular}
        </button>
      </div>
      {items.length === 0 ? (
        <EmptyState title={`No ${section.label.toLowerCase()} yet`} action={<button className="btn sm" onClick={add}>Add the first one</button>} />
      ) : (
        <div>
          {items.map((r, i) => {
            const notes = reviewNotes(draft, section.id, r);
            const flagged = Object.keys(notes).length;
            return (
              <details key={r.id} className={flagged ? 'record flagged' : 'record'} open={r.id === justAdded}>
                <summary>
                  <span className="grow">{recordTitle(section.id, r)}</span>
                  {flagged > 0 && <span className="badge danger">{flagged} to check</span>}
                  {r.current === true && <span className="badge accent">Current</span>}
                  <span className="row" onClick={(e) => e.preventDefault()}>
                    <button className="btn ghost icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="btn ghost icon" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="btn ghost sm" onClick={() => remove(r)}>
                      Delete
                    </button>
                  </span>
                </summary>
                <div className="record-body grid">
                  {fields.map((f) => {
                    const note = notes[f.key];
                    const flag = note ? (
                      <>
                        {note}
                        {!isEmpty(r[f.key]) && (
                          <button type="button" className="btn ghost sm" onClick={() => setDraft((p) => confirmField(p, section.id, r.id, f.key))}>
                            Looks right
                          </button>
                        )}
                      </>
                    ) : (
                      pending(f.id, r.id)
                    );
                    return (
                      <div key={f.id} data-field={f.id} className={isWide(f) ? 'span-all' : undefined}>
                        <FieldInput field={f} value={r[f.key]} error={errors[`${f.id}#${r.id}`]} flag={flag} onChange={(v) => setDraft((p) => setValue(p, f.id, v, r.id))} />
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
