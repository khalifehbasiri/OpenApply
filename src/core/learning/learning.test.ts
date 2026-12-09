import { describe, expect, it } from 'vitest';
import type { ScannedField } from '../../content/types';
import type { FillRow } from '../autofill/resolve';
import { emptyProfile, setValue } from '../profile/model';
import { recognize } from '../recognition/recognize';
import { emptyKB } from './kb';
import { getField } from '../registry/fields';
import { addMapping, classifyEdits, exportTraining, fromDisplay } from './learn';

const field = (key: string, label: string, extra: Partial<ScannedField> = {}): ScannedField => ({ key, kind: 'text', label, name: '', placeholder: '', autocomplete: '', context: '', options: [], required: false, value: '', ...extra });

function profile() {
  let p = emptyProfile();
  p = setValue(p, 'personal.legalFirstName', 'Augusta');
  p = setValue(p, 'personal.preferredFirstName', 'Ada');
  p = setValue(p, 'personal.legalLastName', 'King');
  p = setValue(p, 'contact.email', 'ada.king@example.com');
  p = setValue(p, 'contact.phone', '4165550123');
  p = setValue(p, 'compensation.expected', 150000);
  return p;
}

const rowFor = (f: ScannedField, extra: Partial<FillRow> = {}): FillRow => ({ field: f, match: recognize(f, { kb: emptyKB(), host: 'x', custom: [] }), status: 'ready', selected: true, ...extra });

describe('classifies edits', () => {
  const p = profile();
  const cases: [string, ScannedField, string | undefined, string, string][] = [
    ['formatting', field('oa1', 'Phone'), '4165550123', '(416) 555-0123', 'formatting'],
    ['profile update', field('oa2', 'Phone'), '4165550123', '6475559999', 'profileUpdate'],
    ['mapping correction', field('oa3', 'Nickname'), 'Ada', 'Augusta', 'mappingCorrection'],
    ['application answer', field('oa4', 'Desired salary'), '150000', '175000', 'applicationAnswer'],
    ['missing profile value', field('oa8', 'Middle name'), undefined, 'Byron', 'missingValue'],
    ['missing mapping', field('oa5', 'Given appellation'), undefined, 'Augusta', 'missingMapping'],
  ];
  for (const [name, f, wrote, after, kind] of cases) {
    it(name, () => {
      const filled = new Map(wrote === undefined ? [] : [[f.key, wrote]]);
      const res = classifyEdits([rowFor(f)], [{ ...f, value: after }], filled, p);
      expect(res).toHaveLength(1);
      expect(res[0].kind).toBe(kind);
    });
  }

  it('suggests the matching field for unknown fields', () => {
    const f = field('oa6', 'Given appellation');
    const [s] = classifyEdits([rowFor(f)], [{ ...f, value: 'Augusta' }], new Map(), p);
    expect(s.suggestedTarget).toBe('personal.legalFirstName');
  });

  it('ignores untouched fields', () => {
    const f = field('oa7', 'First name');
    expect(classifyEdits([rowFor(f)], [{ ...f, value: 'Augusta' }], new Map([['oa7', 'Augusta']]), p)).toEqual([]);
  });
});

describe('learns from what the user filled in', () => {
  const p = profile();
  const yesNo = [{ value: '', label: 'Select…' }, { value: '1', label: 'Yes' }, { value: '0', label: 'No' }];

  it('turns a dropdown pick into the value the profile stores', () => {
    const f = field('oa20', 'Available for full time work?', { kind: 'select', options: yesNo });
    const [s] = classifyEdits([rowFor(f, { status: 'empty', selected: false })], [{ ...f, value: '0' }], new Map(), p);
    expect(s).toMatchObject({ kind: 'missingValue', fieldId: 'availability.fullTime', after: 'No' });
    expect(fromDisplay(getField('availability.fullTime')!, s.after)).toBe('NO');
  });

  it('does not take a yes or no for a mapping hint', () => {
    const q = setValue(p, 'availability.fullTime', 'YES');
    const f = field('oa21', 'Do you enjoy puzzles?', { kind: 'select', options: yesNo });
    const [s] = classifyEdits([rowFor(f)], [{ ...f, value: '1' }], new Map(), q);
    expect(s.suggestedTarget).toBeUndefined();
  });

  it('skips what the profile already says, and keeps answers that do not fit a field', () => {
    const f = field('oa22', 'First name');
    expect(classifyEdits([rowFor(f, { status: 'confirm', selected: false, display: 'Augusta' })], [{ ...f, value: 'Augusta' }], new Map(), p)).toEqual([]);
    const fullTime = field('oa23', 'Available for full time work?', { kind: 'select', options: [...yesNo, { value: '2', label: 'Part time only' }] });
    const [s] = classifyEdits([rowFor(fullTime, { status: 'empty', selected: false })], [{ ...fullTime, value: '2' }], new Map(), p);
    expect(s.kind).toBe('wrongField'); // offered as an answer to remember for this question
  });

  it('never takes a yes or no for another field, even a self-identification one', () => {
    const q = setValue(p, 'selfId.transgender', 'No');
    const f = field('oa24', 'Do you have relationships with any public officials?', { kind: 'select', options: yesNo });
    const [s] = classifyEdits([rowFor(f)], [{ ...f, value: '0' }], new Map(), q);
    expect(s).toMatchObject({ kind: 'newAnswer', after: 'No' });
    expect(s.suggestedTarget).toBeUndefined();
  });

  it('spots a wrong guess and self-identification answers', () => {
    const end = field('oa25', 'Leaving date');
    const [wrong] = classifyEdits([rowFor(end, { match: { target: 'work.end', confidence: 0.7, reason: '', alternatives: [], openEnded: false, sensitive: false } })], [{ ...end, value: 'No' }], new Map([['oa25', '12/2026']]), p);
    expect(wrong).toMatchObject({ kind: 'wrongField', before: '12/2026', after: 'No' });
    const gender = field('oa26', 'Gender Identity', { kind: 'select', options: [{ value: '', label: 'No Selection' }, { value: 'm', label: 'Man' }] });
    const [self] = classifyEdits([rowFor(gender, { status: 'skipped', selected: false })], [{ ...gender, value: 'm' }], new Map(), p);
    expect(self).toMatchObject({ kind: 'selfId', fieldId: 'selfId.gender', after: 'Man' });
  });

  it('reads page values back into stored ones', () => {
    expect(fromDisplay(getField('address.country')!, 'Canada')).toBe('CA');
    expect(fromDisplay(getField('compensation.expected')!, '$150,000')).toBe(150000);
    expect(fromDisplay(getField('compensation.expected')!, 'Negotiable')).toBeUndefined();
    expect(fromDisplay(getField('personal.legalFirstName')!, 'Augusta')).toBe('Augusta');
  });
});

describe('training export', () => {
  it('export contains no profile values', () => {
    const p = profile();
    let kb = emptyKB();
    kb = addMapping(kb, field('oa1', 'Hi Augusta! Your forename', { name: 'ada.king@example.com_fn', context: 'Call 416-555-0123' }), 'personal.legalFirstName', 'jobs.example.com', 'everywhere', p);
    const out = JSON.stringify(exportTraining(kb, p));
    for (const secret of ['Augusta', 'ada.king@example.com', '416-555-0123', '150000']) expect(out).not.toContain(secret);
    expect(out).toContain('personal.legalFirstName');
    expect(out).toContain('forename');
  });
});
