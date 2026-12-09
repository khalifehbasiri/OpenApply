import { describe, expect, it } from 'vitest';
import { completion, emptyProfile, setValue, validateProfile, valueOf } from './model';
import { addSkills, duplicateGroups, mergeSkills, parseSkillList } from './skills';

const withName = () => {
  let p = emptyProfile();
  p = setValue(p, 'personal.legalFirstName', 'María');
  p = setValue(p, 'personal.legalMiddleName', 'José');
  p = setValue(p, 'personal.legalLastName', 'García López');
  return p;
};

describe('profile values', () => {
  it('derives names without splitting or mixing legal and preferred', () => {
    let p = withName();
    expect(valueOf(p, 'personal.fullName')).toBe('María José García López');
    expect(valueOf(p, 'personal.middleInitial')).toBe('J');
    expect(valueOf(p, 'personal.preferredFirstName')).toBe('María');
    p = setValue(p, 'personal.preferredFirstName', 'Majo');
    expect(valueOf(p, 'personal.preferredFullName')).toBe('Majo García López');
    expect(valueOf(p, 'personal.legalFirstName')).toBe('María');
  });

  it('derives degree name from separate degree type and field', () => {
    const p = emptyProfile();
    p.lists.education.push({ id: 'e1', degreeType: 'Bachelor', fieldOfStudy: 'Computer Science' });
    expect(valueOf(p, 'education.degreeName', 0)).toBe('Bachelor of Computer Science');
  });

  it('resolves notice period at fill time rather than storing a date', () => {
    let p = emptyProfile();
    p = setValue(p, 'availability.noticeWeeks', 2);
    const expected = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    expect(valueOf(p, 'availability.earliestStart')).toBe(expected);
    expect(p.data.availability.earliestStart).toBeUndefined();
  });

  it('records provenance on manual edits', () => {
    const p = withName();
    expect(p.provenance['personal.legalFirstName'].source).toBe('manual');
    expect(p.provenance['personal.legalFirstName'].confirmedAt).toBeTruthy();
  });

  it('validates by type and allows empty values', () => {
    let p = emptyProfile();
    expect(validateProfile(p)).toEqual({});
    p = setValue(p, 'contact.email', 'not-an-email');
    p = setValue(p, 'links.linkedin', 'javascript:alert(1)');
    const errors = validateProfile(p);
    expect(errors['contact.email']).toBeTruthy();
    expect(errors['links.linkedin']).toBeTruthy();
  });

  it('does not penalize declining self-identification', () => {
    const before = completion(emptyProfile());
    let p = emptyProfile();
    p = setValue(p, 'selfId.gender', 'Decline to self-identify');
    expect(completion(p)).toEqual(before);
  });

  it('names what is missing and where to add it', () => {
    let p = emptyProfile();
    const missing = () => completion(p).missing;
    expect(missing().find((m) => m.field === 'contact.email')).toMatchObject({ page: 'contact' });
    expect(missing().find((m) => m.label === 'Work authorization')).toMatchObject({ page: 'workAuth' });
    p = setValue(p, 'contact.email', 'jordan@example.com');
    expect(missing().some((m) => m.field === 'contact.email')).toBe(false);
    expect(completion(p).done).toBe(completion(p).total - missing().length);
  });
});

describe('skills', () => {
  it('parses pasted lists and skips duplicates and aliases', () => {
    expect(parseSkillList('Python, JS; Go\n- Rust | SQL')).toEqual(['Python', 'JS', 'Go', 'Rust', 'SQL']);
    let { skills, added } = addSkills([], ['JavaScript', 'Java']);
    expect(added).toEqual(['JavaScript', 'Java']);
    ({ skills, added } = addSkills(skills, ['js', 'javascript', 'React', 'React Native']));
    expect(added).toEqual(['React', 'React Native']);
    expect(skills.map((s) => s.name)).toEqual(['JavaScript', 'Java', 'React', 'React Native']);
  });

  it('detects and merges alias duplicates', () => {
    const skills = [
      { id: 'a', name: 'JavaScript', aliases: [] },
      { id: 'b', name: 'ECMAScript', aliases: [] },
      { id: 'c', name: 'Java', aliases: [] },
    ];
    const groups = duplicateGroups(skills);
    expect(groups.map((g) => g.map((s) => s.id))).toEqual([['a', 'b']]);
    expect(mergeSkills(skills, groups[0])).toEqual([
      { id: 'a', name: 'JavaScript', aliases: ['ECMAScript'] },
      { id: 'c', name: 'Java', aliases: [] },
    ]);
  });
});
