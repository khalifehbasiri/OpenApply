import { useMemo, useState } from 'react';
import { records } from '../core/profile/model';
import type { Profile } from '../core/profile/types';
import { FIELDS, getSection } from '../core/registry/fields';

export type Scope = 'site' | 'everywhere';

const SPECIAL = [
  { target: 'openEnded', label: 'Open-ended question', hint: 'Prompt Builder' },
  { target: 'ignore', label: 'Ignore this field', hint: 'never fill' },
];

/** Training Mode: search every canonical field, your custom fields, or classify the question. */
export function MappingPicker({ profile, current, onSave, onCreateCustom, onCancel }: { profile: Profile; current: string | null; onSave: (target: string, scope: Scope) => void; onCreateCustom: (label: string, scope: Scope) => void; onCancel: () => void }) {
  const [q, setQ] = useState('');
  const [target, setTarget] = useState(current ?? '');
  const [scope, setScope] = useState<Scope>('everywhere');
  const options = useMemo(() => {
    const all = [
      ...SPECIAL,
      ...records(profile, 'custom').map((c) => ({ target: `custom:${c.id}`, label: String(c.label || 'Custom field'), hint: 'custom' })),
      ...FIELDS.filter((f) => !['skills.name', 'skills.aliases', 'skills.related', 'custom.label', 'custom.value', 'custom.aliases'].includes(f.id) && !f.id.startsWith('compensationContexts.')).map((f) => ({ target: f.id, label: f.label, hint: getSection(f.section)!.label })),
    ];
    const t = q.trim().toLowerCase();
    return t ? all.filter((o) => `${o.label} ${o.hint}`.toLowerCase().includes(t) || FIELDS.find((f) => f.id === o.target)?.aliases?.some((a) => a.includes(t))) : all;
  }, [q, profile]);

  return (
    <div className="picker" role="group" aria-label="Map this field">
      <input className="input" type="search" autoFocus placeholder="Search profile fields" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search profile fields" />
      <div className="picker-list">
        {options.slice(0, 80).map((o) => (
          <button key={o.target} aria-pressed={o.target === target} onClick={() => setTarget(o.target)}>
            {o.label}
            <small>{o.hint}</small>
          </button>
        ))}
        {q.trim() && (
          <button onClick={() => onCreateCustom(q.trim(), scope)}>
            + Create custom field “{q.trim()}”<small>saved in your profile</small>
          </button>
        )}
      </div>
      <div className="row wrap small">
        <label className="check">
          <input type="radio" name="scope" checked={scope === 'everywhere'} onChange={() => setScope('everywhere')} /> Everywhere
        </label>
        <label className="check">
          <input type="radio" name="scope" checked={scope === 'site'} onChange={() => setScope('site')} /> This site only
        </label>
      </div>
      <div className="row">
        <button className="btn primary sm" disabled={!target} onClick={() => onSave(target, scope)}>
          Save mapping
        </button>
        <button className="btn sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
