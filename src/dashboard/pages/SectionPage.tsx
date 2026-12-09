import { useState } from 'react';
import { newId, recordTitle, setValue, stamp } from '../../core/profile/model';
import type { Rec } from '../../core/profile/types';
import { SECTIONS, fieldsOf, type SectionDef } from '../../core/registry/fields';
import { EmptyState, FieldInput, useConfirm } from '../../ui/components';
import { useProfile } from '../profile-context';

export const sectionsOnPage = (page: string) => SECTIONS.filter((s) => (s.page ?? s.id) === page);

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
              <div key={f.id} data-field={f.id} className={f.type === 'longtext' || f.type === 'list' || f.type === 'multi' ? 'span-all' : undefined}>
                <FieldInput field={f} value={draft.data[section.id]?.[f.key]} error={errors[f.id]} onChange={(v) => setDraft((p) => setValue(p, f.id, v))} />
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

function RecordList({ section }: { section: SectionDef }) {
  const { draft, setDraft, errors } = useProfile();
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
          {items.map((r, i) => (
            <details key={r.id} className="record" open={r.id === justAdded}>
              <summary>
                <span className="grow">{recordTitle(section.id, r)}</span>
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
                {fields.map((f) => (
                  <div key={f.id} data-field={f.id} className={f.type === 'longtext' || f.type === 'list' || f.type === 'multi' ? 'span-all' : undefined}>
                    <FieldInput field={f} value={r[f.key]} error={errors[`${f.id}#${r.id}`]} onChange={(v) => setDraft((p) => setValue(p, f.id, v, r.id))} />
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
