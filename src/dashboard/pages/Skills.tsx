import { useMemo, useState } from 'react';
import { recordTitle, records, stamp } from '../../core/profile/model';
import { addSkills, duplicateGroups, findSkill, mergeSkills, parseSkillList } from '../../core/profile/skills';
import type { Rec } from '../../core/profile/types';
import { getField } from '../../core/registry/fields';
import { EmptyState, FieldInput, cx, useConfirm, useToast } from '../../ui/components';
import { useProfile } from '../profile-context';

const EDITABLE = ['category', 'proficiency', 'years', 'lastUsed', 'aliases', 'roles'];

export function Skills() {
  const { draft, setDraft } = useProfile();
  const toast = useToast();
  const confirm = useConfirm();
  const skills = records(draft, 'skills');
  const [q, setQ] = useState('');
  const [entry, setEntry] = useState('');
  const [bulk, setBulk] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const setSkills = (fn: (s: Rec[]) => Rec[]) =>
    setDraft((p) => {
      const next = { ...p, lists: { ...p.lists, skills: fn(records(p, 'skills')) } };
      stamp(next, 'skills', 'manual');
      return next;
    });

  const add = (names: string[]) => {
    const res = addSkills(skills, names);
    setSkills(() => res.skills);
    const skipped = names.length - res.added.length;
    toast(res.added.length ? `Added ${res.added.length} skill${res.added.length > 1 ? 's' : ''}${skipped ? `, ${skipped} already saved` : ''}` : 'Already in your skills');
  };

  const categories = useMemo(() => [...new Set(skills.map((s) => String(s.category ?? 'other')))].sort(), [skills]);
  const dupes = useMemo(() => duplicateGroups(skills), [skills]);
  const visible = skills.filter((s) => (!category || s.category === category) && (!q || [s.name, ...((s.aliases as string[]) ?? [])].some((t) => String(t).toLowerCase().includes(q.toLowerCase()))));
  const current = skills.find((s) => s.id === selected);
  const experiences = [...records(draft, 'work').map((r) => ({ id: r.id, label: recordTitle('work', r) })), ...records(draft, 'education').map((r) => ({ id: r.id, label: recordTitle('education', r) })), ...records(draft, 'projects').map((r) => ({ id: r.id, label: recordTitle('projects', r) }))];

  const update = (id: string, patch: Partial<Rec>) => setSkills((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (id: string, d: number) =>
    setSkills((list) => {
      const i = list.findIndex((s) => s.id === id);
      if (i + d < 0 || i + d >= list.length) return list;
      const n = [...list];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const rename = (id: string, name: string) => {
    const clash = findSkill(skills.filter((s) => s.id !== id), name);
    if (clash) return toast(`"${name}" is already saved as ${clash.name}`, true);
    update(id, { name });
  };

  return (
    <div className="stack lg">
      <section className="card card-body stack">
        <div className="row wrap">
          <form
            className="row grow"
            onSubmit={(e) => {
              e.preventDefault();
              if (entry.trim()) add(parseSkillList(entry));
              setEntry('');
            }}
          >
            <label className="sr-only" htmlFor="new-skill">
              Add a skill
            </label>
            <input id="new-skill" className="input grow" placeholder="Add a skill, e.g. PostgreSQL" value={entry} onChange={(e) => setEntry(e.target.value)} />
            <button className="btn primary">Add</button>
          </form>
          <label className="sr-only" htmlFor="filter-skill">
            Search skills
          </label>
          <input id="filter-skill" className="input" style={{ width: 220 }} type="search" placeholder={`Search ${skills.length} skills`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {categories.length > 1 && (
          <div className="chips" role="group" aria-label="Filter by category">
            {[null, ...categories].map((c) => (
              <button key={c ?? 'all'} className={cx('chip selectable', category === c && 'on')} aria-pressed={category === c} onClick={() => setCategory(c)}>
                {c ?? 'All'}
              </button>
            ))}
          </div>
        )}
        {dupes.length > 0 && (
          <div className="callout warning stack sm">
            <strong>Possible duplicates</strong>
            {dupes.map((g) => (
              <div className="row" key={g[0].id}>
                <span className="grow">{g.map((s) => s.name).join(' · ')}</span>
                <button className="btn sm" onClick={() => setSkills((list) => mergeSkills(list, g))}>
                  Merge into {g[0].name}
                </button>
              </div>
            ))}
          </div>
        )}
        {skills.length === 0 ? (
          <EmptyState title="No skills yet">Add them one at a time, paste a list below, or import a resume.</EmptyState>
        ) : (
          <div className="chips">
            {visible.map((s) => (
              <span key={s.id} className={cx('chip', s.id === selected && 'on')}>
                <button style={{ color: 'inherit', fontSize: 12.5, padding: 0 }} onClick={() => setSelected(s.id === selected ? null : s.id)} aria-expanded={s.id === selected}>
                  {s.name}
                </button>
                <button aria-label={`Remove ${s.name}`} onClick={() => setSkills((list) => list.filter((x) => x.id !== s.id))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {current && (
        <section className="card">
          <div className="card-head">
            <input className="input grow" aria-label="Skill name" defaultValue={String(current.name)} key={current.id} onBlur={(e) => e.target.value.trim() && e.target.value !== current.name && rename(current.id, e.target.value.trim())} />
            <button className="btn ghost icon" aria-label="Move earlier" onClick={() => move(current.id, -1)}>
              ←
            </button>
            <button className="btn ghost icon" aria-label="Move later" onClick={() => move(current.id, 1)}>
              →
            </button>
            <button className="btn sm" onClick={() => setSelected(null)}>
              Done
            </button>
          </div>
          <div className="card-body stack">
            <p className="small muted">Proficiency and years stay empty until you confirm them. They are never guessed.</p>
            <div className="grid">
              {EDITABLE.map((k) => {
                const f = getField(`skills.${k}`)!;
                return <FieldInput key={k} field={f} value={current[k]} onChange={(v) => update(current.id, { [k]: v })} />;
              })}
            </div>
            {experiences.length > 0 && (
              <div className="field">
                <span className="label">Used in</span>
                <div className="chips">
                  {experiences.map((x) => {
                    const on = ((current.related as string[]) ?? []).includes(x.id);
                    return (
                      <button key={x.id} className={cx('chip selectable', on && 'on')} aria-pressed={on} onClick={() => update(current.id, { related: on ? (current.related as string[]).filter((i) => i !== x.id) : [...((current.related as string[]) ?? []), x.id] })}>
                        {x.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="card card-body stack">
        <h2>Bulk import</h2>
        <p className="small muted">Paste skills separated by commas, semicolons or new lines. Known aliases are merged (JS → JavaScript); related technologies stay separate.</p>
        <textarea className="input" aria-label="Skills to import" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="Python, TypeScript, React, PostgreSQL, Docker" />
        <div className="row">
          <button className="btn" disabled={!bulk.trim()} onClick={() => (add(parseSkillList(bulk)), setBulk(''))}>
            Import {parseSkillList(bulk).length || ''} skills
          </button>
          {skills.length > 0 && (
            <button className="btn danger" onClick={async () => (await confirm({ title: 'Remove all skills?', body: 'You can still discard before saving.', confirm: 'Remove all', danger: true })) && setSkills(() => [])}>
              Remove all
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
