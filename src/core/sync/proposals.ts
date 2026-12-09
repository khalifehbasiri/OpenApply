import { isEmpty, newId, now, records, recordTitle, setValue, stamp } from '../profile/model';
import { addSkills, findSkill } from '../profile/skills';
import type { Profile, ProvenanceSource, Value } from '../profile/types';
import { getField, getSection, policyOf } from '../registry/fields';

/**
 * "skills" adds a skill; a list section id ("work", "education") with `record` adds a whole record;
 * anything else is a field id (list fields need recordId).
 */
export interface Proposal {
  id: string;
  path: string;
  recordId?: string; // for a new record, set once it is applied
  record?: Record<string, Value>;
  review?: string[]; // fields of a new record to flag for the user (guessed or missing)
  auto?: boolean; // fills something empty: saved on import without asking
  label: string;
  kind: 'add' | 'modify' | 'conflict';
  previous?: Value;
  proposed: Value;
  source: { type: 'resume' | 'application'; documentId?: string; name?: string; url?: string };
  scope: 'global' | 'application';
  detectedAt: string;
  status: 'pending' | 'accepted' | 'rejected' | 'applied' | 'reverted';
  resolvedAt?: string;
}

export type NewProposal = Omit<Proposal, 'id' | 'detectedAt' | 'status' | 'kind' | 'label'> & { kind?: Proposal['kind'] };

const same = (a: Value, b: Value) => JSON.stringify(a ?? null).toLowerCase() === JSON.stringify(b ?? null).toLowerCase();

/** Build a proposal, or null when it would be a no-op or the field may not be synchronized. */
export function propose(p: Profile, input: NewProposal): Proposal | null {
  if (input.path === 'skills') {
    if (findSkill(records(p, 'skills'), String(input.proposed))) return null;
    return { ...input, id: newId('prop'), kind: 'add', label: 'New skill', detectedAt: now(), status: 'pending' };
  }
  const f = getField(input.path);
  if (!f || f.computed || !policyOf(f).sync) return null;
  const isList = getSection(f.section)?.list;
  const current = isList ? records(p, f.section).find((r) => r.id === input.recordId)?.[f.key] : p.data[f.section]?.[f.key];
  if (isList && !records(p, f.section).some((r) => r.id === input.recordId)) return null;
  if (same(current, input.proposed)) return null;
  return { ...input, id: newId('prop'), previous: current, kind: input.kind ?? (isEmpty(current) ? 'add' : 'modify'), label: f.label, detectedAt: now(), status: 'pending' };
}

/** A whole new list record, such as a job or a degree found in a resume. */
export function proposeRecord(section: string, fields: Record<string, Value>, source: Proposal['source']): Proposal | null {
  const s = getSection(section);
  if (!s?.list) return null;
  const record = Object.fromEntries(
    Object.entries(fields).filter(([k, v]) => {
      const f = getField(`${section}.${k}`);
      return !isEmpty(v) && !!f && !f.computed && policyOf(f).sync;
    }),
  );
  if (!Object.keys(record).length) return null;
  return { id: newId('prop'), path: section, record, label: `New ${s.label.toLowerCase()}`, kind: 'add', proposed: recordTitle(section, { id: '', ...record }), source, scope: 'global', detectedAt: now(), status: 'pending' };
}

/** Merge new proposals, skipping ones already pending or previously rejected. */
export function mergeProposals(existing: Proposal[], incoming: (Proposal | null)[]): Proposal[] {
  const key = (x: Proposal) => `${x.path}|${x.recordId ?? ''}|${JSON.stringify(x.proposed).toLowerCase()}`;
  const known = new Set(existing.filter((x) => x.status === 'pending' || x.status === 'rejected').map(key));
  const fresh = incoming.filter((x): x is Proposal => !!x && !known.has(key(x)) && (known.add(key(x)), true));
  return [...fresh, ...existing];
}

const sourceType = (p: Proposal): ProvenanceSource => (p.source.type === 'resume' ? 'resume' : 'application');

/** Apply several in order. One whose record was deleted since is marked rejected instead. */
export function applyProposals(profile: Profile, list: Proposal[]): { profile: Profile; done: Map<string, Proposal> } {
  const done = new Map<string, Proposal>();
  for (const prop of list) {
    try {
      const r = applyProposal(profile, prop);
      profile = r.profile;
      done.set(prop.id, r.proposal);
    } catch {
      done.set(prop.id, { ...prop, status: 'rejected', resolvedAt: now() });
    }
  }
  return { profile, done };
}

/** Apply an accepted proposal. The previous value stays on the proposal for revert. */
export function applyProposal(profile: Profile, prop: Proposal): { profile: Profile; proposal: Proposal } {
  let next: Profile;
  if (prop.path === 'skills') {
    next = structuredClone(profile);
    next.lists.skills = addSkills(records(profile, 'skills'), [String(prop.proposed)]).skills;
    stamp(next, 'skills', sourceType(prop), prop.source.documentId);
  } else if (prop.record) {
    // Newest first, like a resume: autofill reads the first record as the current or latest role.
    next = structuredClone(profile);
    const id = newId(prop.path);
    const list = records(next, prop.path);
    const when = (r: Record<string, Value>) => String(r.start ?? r.end ?? '');
    const at = list.findIndex((r) => when(r) < when(prop.record!));
    list.splice(at < 0 ? list.length : at, 0, { ...prop.record, id });
    next.lists[prop.path] = list;
    stamp(next, `${prop.path}:${id}`, sourceType(prop), prop.source.documentId);
    if (prop.review?.length) next.provenance[`${prop.path}:${id}`].review = [...prop.review];
    return { profile: next, proposal: { ...prop, recordId: id, status: 'applied', resolvedAt: now() } };
  } else {
    next = setValue(profile, prop.path, prop.proposed, prop.recordId, sourceType(prop), prop.source.documentId);
  }
  return { profile: next, proposal: { ...prop, status: 'applied', resolvedAt: now() } };
}

export function revertProposal(profile: Profile, prop: Proposal): { profile: Profile; proposal: Proposal } {
  let next: Profile;
  if (prop.path === 'skills') {
    const s = findSkill(records(profile, 'skills'), String(prop.proposed));
    next = { ...profile, lists: { ...profile.lists, skills: records(profile, 'skills').filter((x) => x !== s) } };
  } else if (prop.record) {
    next = { ...profile, lists: { ...profile.lists, [prop.path]: records(profile, prop.path).filter((r) => r.id !== prop.recordId) } };
  } else {
    next = setValue(profile, prop.path, prop.previous ?? null, prop.recordId, 'manual');
  }
  return { profile: next, proposal: { ...prop, status: 'reverted', resolvedAt: now() } };
}
