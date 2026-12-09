import { lookupSkill } from '../registry/skills';
import { newId } from './model';
import type { Rec } from './types';

/** Split pasted text (commas, semicolons, newlines, bullets, pipes) into skill names. */
export const parseSkillList = (text: string) =>
  [...new Set(text.split(/[,;\n\t|•·]+/).map((s) => s.replace(/^[-*\s]+/, '').trim()).filter((s) => s.length > 0 && s.length <= 60))];

const termsOf = (s: Rec) => [s.name, ...((s.aliases as string[] | undefined) ?? [])].map((t) => String(t).toLowerCase());

/** The saved skill this name refers to: exact name, a saved alias, or the same dictionary entry. */
export function findSkill(skills: Rec[], name: string): Rec | undefined {
  const t = name.trim().toLowerCase();
  const canonical = lookupSkill(name)?.name.toLowerCase();
  return skills.find((s) => termsOf(s).includes(t) || (canonical && termsOf(s).some((x) => lookupSkill(x)?.name.toLowerCase() === canonical)));
}

export function makeSkill(name: string): Rec {
  const known = lookupSkill(name);
  return { id: newId('skill'), name: known?.name ?? name.trim(), aliases: [], category: known?.category ?? 'other', proficiency: null, years: null, roles: [] };
}

/** Adds skills that are not already saved. Returns the new list and the names that were added. */
export function addSkills(skills: Rec[], names: string[]) {
  const next = [...skills];
  const added: string[] = [];
  for (const n of names) {
    if (!n.trim() || findSkill(next, n)) continue;
    const s = makeSkill(n);
    next.push(s);
    added.push(String(s.name));
  }
  return { skills: next, added };
}

/** Groups of saved skills that refer to the same thing (e.g. "JS" and "JavaScript"). */
export function duplicateGroups(skills: Rec[]): Rec[][] {
  const groups = new Map<string, Rec[]>();
  for (const s of skills) {
    const key = lookupSkill(String(s.name))?.name.toLowerCase() ?? String(s.name).toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Merge duplicates into the first skill; other names become aliases. */
export function mergeSkills(skills: Rec[], group: Rec[]): Rec[] {
  const [keep, ...rest] = group;
  const aliases = new Set([...((keep.aliases as string[]) ?? []), ...rest.flatMap((r) => [String(r.name), ...((r.aliases as string[]) ?? [])])]);
  aliases.delete(String(keep.name));
  const drop = new Set(rest.map((r) => r.id));
  return skills.filter((s) => !drop.has(s.id)).map((s) => (s.id === keep.id ? { ...s, aliases: [...aliases] } : s));
}
