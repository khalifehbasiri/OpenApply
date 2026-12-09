import { describe, expect, it } from 'vitest';
import { countriesIn, toCountryCode } from './countries';
import { FIELDS, SECTIONS, getField, policyOf } from './fields';
import { SKILLS, lookupSkill } from './skills';

describe('field registry', () => {
  it('has unique ids that match section.key and known sections', () => {
    const ids = FIELDS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    const sections = new Set(SECTIONS.map((s) => s.id));
    for (const f of FIELDS) {
      expect(f.id).toBe(`${f.section}.${f.key}`);
      expect(sections.has(f.section)).toBe(true);
    }
  });

  it('gives every section at least one field', () => {
    for (const s of SECTIONS) expect(FIELDS.some((f) => f.section === s.id)).toBe(true);
  });

  it('computed fields have a derive function', () => {
    for (const f of FIELDS.filter((f) => f.computed)) expect(typeof f.derive).toBe('function');
  });

  it('never lets sensitive data into prompts or sync', () => {
    for (const f of FIELDS.filter((f) => f.sensitivity === 'sensitive')) {
      const p = policyOf(f);
      expect(p.prompt).toBe(false);
      expect(p.sync).toBe(false);
    }
    expect(policyOf(getField('selfId.disability')!).confirm).toBe(true);
  });

  it('keeps contact and identity out of prompts by default', () => {
    for (const id of ['contact.email', 'contact.phone', 'address.line1', 'personal.legalFirstName', 'references.email']) {
      expect(policyOf(getField(id)!).prompt).toBe(false);
    }
    expect(policyOf(getField('work.description')!).prompt).toBe(true);
  });

  it('does not define the same alias twice in one section', () => {
    for (const s of SECTIONS) {
      const seen = new Map<string, string>();
      for (const f of FIELDS.filter((f) => f.section === s.id)) {
        for (const a of f.aliases ?? []) {
          expect(seen.get(a), `"${a}" in ${f.id} and ${seen.get(a)}`).toBeUndefined();
          seen.set(a, f.id);
        }
      }
    }
  });
});

describe('skills dictionary', () => {
  it('keeps related technologies distinct', () => {
    expect(lookupSkill('js')?.name).toBe('JavaScript');
    expect(lookupSkill('java')?.name).toBe('Java');
    expect(lookupSkill('React Native')?.name).toBe('React Native');
    expect(lookupSkill('tflite')?.name).toBe('TensorFlow Lite');
    expect(lookupSkill('postgres')?.name).toBe('PostgreSQL');
    expect(lookupSkill('sql')?.name).toBe('SQL');
  });

  it('has no alias claimed by two skills', () => {
    const seen = new Set<string>();
    for (const s of SKILLS) for (const t of [s.name, ...s.aliases].map((x) => x.toLowerCase())) {
      expect(seen.has(t), t).toBe(false);
      seen.add(t);
    }
  });
});

describe('countries', () => {
  it('finds countries in question text', () => {
    expect(countriesIn('Are you legally authorized to work in the United States?')).toEqual(['US']);
    expect(countriesIn('Do you require sponsorship to work in Canada?')).toEqual(['CA']);
    expect(countriesIn('Are you authorized to work in the UK?')).toEqual(['GB']);
    expect(countriesIn('Are you authorized to work in this country?')).toEqual([]);
    expect(toCountryCode('Canada')).toBe('CA');
    expect(toCountryCode('us')).toBe('US');
  });
});
