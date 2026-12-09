import { describe, expect, it } from 'vitest';
import type { ScannedField } from '../../content/types';
import type { FillRow } from '../autofill/resolve';
import { emptyProfile, setValue } from '../profile/model';
import { recognize } from '../recognition/recognize';
import { emptyKB } from './kb';
import { addMapping, classifyEdits, exportTraining } from './learn';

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
