import { isEmpty, newId, now, records, setValue, stamp } from '../profile/model';
import { addSkills, findSkill } from '../profile/skills';
import type { Profile, ProvenanceSource, Value } from '../profile/types';
import { getField, getSection, policyOf } from '../registry/fields';

/** "skills" adds a skill; anything else is a field id (list fields need recordId). */
export interface Proposal {
  id: string;
  path: string;
  recordId?: string;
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

/** Merge new proposals, skipping ones already pending or previously rejected. */
export function mergeProposals(existing: Proposal[], incoming: (Proposal | null)[]): Proposal[] {
  const key = (x: Proposal) => `${x.path}|${x.recordId ?? ''}|${JSON.stringify(x.proposed).toLowerCase()}`;
  const known = new Set(existing.filter((x) => x.status === 'pending' || x.status === 'rejected').map(key));
  const fresh = incoming.filter((x): x is Proposal => !!x && !known.has(key(x)) && (known.add(key(x)), true));
  return [...fresh, ...existing];
}

const sourceType = (p: Proposal): ProvenanceSource => (p.source.type === 'resume' ? 'resume' : 'application');

/** Apply an accepted proposal. The previous value stays on the proposal for revert. */
export function applyProposal(profile: Profile, prop: Proposal): { profile: Profile; proposal: Proposal } {
  let next: Profile;
  if (prop.path === 'skills') {
    next = structuredClone(profile);
    next.lists.skills = addSkills(records(profile, 'skills'), [String(prop.proposed)]).skills;
    stamp(next, 'skills', sourceType(prop), prop.source.documentId);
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
  } else {
    next = setValue(profile, prop.path, prop.previous ?? null, prop.recordId, 'manual');
  }
  return { profile: next, proposal: { ...prop, status: 'reverted', resolvedAt: now() } };
}
