import { describe, expect, it } from 'vitest';
import type { ScannedField } from '../../content/types';
import type { DocumentMeta } from '../documents/documents';
import { emptyKB } from '../learning/kb';
import { emptyProfile, setValue } from '../profile/model';
import type { Profile } from '../profile/types';
import { recognize } from '../recognition/recognize';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { otherRegionForm } from '../registry/countries';
import { applyPattern, emptyEntrySections, matchOption, missingEntries, promptRows, resolveAll, targetCounts, type JobContext } from './resolve';

let n = 0;
const field = (label: string, extra: Partial<ScannedField> = {}): ScannedField => ({ key: `oa${++n}`, kind: 'text', label, name: '', placeholder: '', autocomplete: '', context: '', options: [], required: false, value: '', ...extra });
const opts = (...labels: string[]) => [{ value: '', label: 'Select…' }, ...labels.map((l, i) => ({ value: `v${i}`, label: l }))];

function profile(): Profile {
  let p = emptyProfile();
  p = setValue(p, 'personal.legalFirstName', 'Ada');
  p = setValue(p, 'personal.legalLastName', 'Lovelace');
  p = setValue(p, 'contact.email', 'ada@example.com');
  p = setValue(p, 'contact.phone', '4165550123');
  p = setValue(p, 'compensation.expected', 150000);
  p = setValue(p, 'compensation.currency', 'CAD');
  p = setValue(p, 'selfId.gender', 'Woman');
  p.lists.workAuth = [
    { id: 'ca', country: 'CA', citizen: 'YES', authorized: 'YES', sponsorshipNow: 'NO', sponsorshipFuture: 'NO' },
    { id: 'us', country: 'US', citizen: 'NO', authorized: 'NO', sponsorshipNow: 'YES', sponsorshipFuture: 'YES' },
  ];
  p.lists.work = [
    { id: 'w1', company: 'Analytical Engines Ltd', title: 'Engineer' },
    { id: 'w2', company: 'Difference Co', title: 'Intern' },
  ];
  p.lists.skills = ['JavaScript', 'Python', 'React', 'PostgreSQL'].map((name, i) => ({ id: `s${i}`, name, aliases: [] }));
  return p;
}

function run(fields: ScannedField[], job: Partial<JobContext> = {}, settings: Partial<Settings> = {}, p = profile()) {
  const ctx = { profile: p, settings: { ...DEFAULT_SETTINGS, ...settings }, job: { host: 'jobs.example.com', ...job }, kb: emptyKB(), docs: [], answers: [] };
  const matches = fields.map((f) => recognize(f, { kb: ctx.kb, host: ctx.job.host, custom: [] }));
  return resolveAll(fields, matches, ctx);
}

describe('worked at this company before', () => {
  const ask = (label: string, extra: Partial<ScannedField>, company?: string, p?: Profile) => run([field(label, extra)], { company }, {}, p)[0];

  it('answers yes or no from your work history, typed or picked', () => {
    expect(ask('Have you ever been employed by this company?', { kind: 'select', options: opts('Yes', 'No') }, 'Analytical Engines Inc.')).toMatchObject({ status: 'ready', display: 'Yes' });
    expect(ask('Have you previously worked for Northwind?', { kind: 'radio', options: opts('Yes', 'No') }, 'Northwind')).toMatchObject({ display: 'No' });
    expect(ask('Have you previously worked for Northwind?', {}, 'Northwind')).toMatchObject({ display: 'No' });
  });

  it('reads differently worded options', () => {
    const o = opts('I am a current employee', 'I am a former employee', 'I have never worked here');
    expect(ask('Are you a current or former employee?', { kind: 'select', options: o }, 'Northwind').display).toBe('I have never worked here');
    expect(ask('Are you a current or former employee?', { kind: 'select', options: o }, 'Difference Co').display).toBe('I am a current employee');
    const past = profile();
    past.lists.work[1].end = '2020-05';
    expect(ask('Are you a current or former employee?', { kind: 'select', options: o }, 'Difference', past).display).toBe('I am a former employee');
  });

  it('finds a past employer named in the question when the company is unknown', () => {
    expect(ask('Have you ever worked at Difference Co?', { kind: 'radio', options: opts('Yes', 'No') })).toMatchObject({ display: 'Yes' });
    expect(ask('Have you previously worked for this company?', { kind: 'radio', options: opts('Yes', 'No') })).toMatchObject({ status: 'empty' });
  });
});

describe('where you live and work status', () => {
  const home = () => {
    let p = profile();
    p = setValue(p, 'address.city', 'Ottawa');
    p = setValue(p, 'address.region', 'Ontario');
    p = setValue(p, 'address.country', 'CA');
    return p;
  };
  const yn = { kind: 'radio' as const, options: opts('Yes', 'No') };

  it('answers residence questions from your address', () => {
    const ask = (q: string) => run([field(q, yn)], {}, {}, home())[0].display;
    expect(ask('Do you currently reside in Edmonton and are able to attend in-person meetings at ATB Place?')).toBe('No');
    expect(ask('Do you currently reside in Ottawa?')).toBe('Yes');
    expect(ask('Do you live in Ontario?')).toBe('Yes');
    expect(ask('Do you currently live outside Canada?')).toBe('No');
  });

  it('picks the work status option from work authorization', () => {
    const o = { kind: 'select' as const, options: opts('Canadian Citizen', 'Permanent Resident', 'Work Application in progress', 'Work permit valid for more than a year from date of application') };
    expect(run([field('What is your work status?', o)], { country: 'CA' })[0]).toMatchObject({ status: 'ready', display: 'Canadian Citizen' });
    const pr = profile();
    pr.lists.workAuth[0] = { id: 'ca', country: 'CA', citizen: 'NO', permanentResident: 'YES', authorized: 'YES' };
    expect(run([field('What is your work status?', o)], { country: 'CA' }, {}, pr)[0].display).toBe('Permanent Resident');
  });
});

describe('Prompt Builder questions', () => {
  it('takes questions autofill could not answer confidently, not ones it did', () => {
    const rows = run([field('Why are you interested in ATB?'), field('What is your work status?', { kind: 'select', options: opts('Canadian Citizen', 'Permanent Resident') }), field('Email')], { country: 'CA' });
    // A weak guess (a site's generic attribute name, an old mapping) must not hide an essay question.
    rows[0] = { ...rows[0], status: 'confirm', match: { ...rows[0].match, target: 'work.title', confidence: 0.5 }, instruction: { key: rows[0].field.key, value: 'Engineer' } };
    expect(promptRows(rows).map((r) => r.field.label)).toEqual(['Why are you interested in ATB?']);
  });

  it('takes pay fields when the posting states no pay, but never current salary', () => {
    const rows = run([field('Current Salary'), field('Expected Salary'), field('Desired pay'), field('Currency', { kind: 'select', options: opts('CAD', 'INR') })]);
    expect(promptRows(rows).map((r) => r.field.label)).toEqual(['Expected Salary', 'Desired pay']);
    expect(promptRows(rows, true)).toEqual([]);
  });
});

describe('Dayforce-style forms', () => {
  it('picks a dialing code by the phone country, and offers the other spelling of a province', () => {
    let p = setValue(profile(), 'contact.phoneCountry', 'CA');
    p = setValue(p, 'address.region', 'ON');
    const rows = run([field('Country dialing code'), field('State/Province')], {}, {}, p);
    expect(rows[0].instruction?.value).toBe('Canada');
    expect(rows[1].instruction).toMatchObject({ value: 'ON', alternatives: ['Ontario'] });
    expect(otherRegionForm('Ontario')).toBe('ON');
  });

  it('fills Confirm Email and the preferred contact method', () => {
    const p = setValue(profile(), 'contact.preferredMethod', 'Mobile phone');
    const rows = run([field('Confirm Email Address'), field('Preferred Contact Method', { kind: 'select', options: opts('Email', 'Mobile Phone', 'Home Phone') })], {}, {}, p);
    expect(rows.map((r) => [r.status, r.display])).toEqual([['ready', 'ada@example.com'], ['ready', 'Mobile Phone']]);
  });

  it('opens empty sections you have records for, and gives each Websites URL box the next site', () => {
    let p = setValue(profile(), 'links.github', 'https://github.com/ada');
    p = setValue(p, 'links.portfolio', 'https://ada.dev');
    expect(emptyEntrySections(run([field('First Name')], {}, {}, p), p)).toEqual([expect.stringContaining('employ'), expect.stringContaining('website')]);
    const rows = run([field('URL', { context: 'Websites' }), field('URL', { context: 'Websites' }), field('LinkedIn')], {}, {}, p);
    expect(rows.slice(0, 2).map((r) => r.instruction?.value)).toEqual(['https://github.com/ada', 'https://ada.dev']);
    expect(missingEntries(rows.slice(0, 1), p)).toEqual([expect.objectContaining({ section: 'websites', add: 1 })]);
  });

  it('sends a skill picker the skills as a list, a plain Skills box as text', () => {
    const [picker, box] = run([field('Type to Add Skills'), field('Skills', { kind: 'textarea' })]);
    expect(picker.instruction?.value).toEqual(['JavaScript', 'Python', 'React', 'PostgreSQL']);
    expect(box.instruction?.value).toBe('JavaScript, Python, React, PostgreSQL');
  });

  it("splits a work date across Workday's Month and Year boxes", () => {
    const p = profile();
    p.lists.work[0].start = '2021-03';
    const rows = run([field('From Month'), field('From Year')], {}, {}, p);
    expect(rows.map((r) => r.instruction?.value)).toEqual(['03', '2021']);
  });

  it('gives a newly added entry the next record, wherever the site puts it', () => {
    const first = run([field('Company')]);
    expect(first[0].instruction?.value).toBe('Analytical Engines Ltd');
    const f = field('Company');
    const ctx = { profile: profile(), settings: DEFAULT_SETTINGS, job: { host: 'x' }, kb: emptyKB(), docs: [], answers: [] };
    const [added] = resolveAll([f], [recognize(f, { kb: ctx.kb, host: 'x', custom: [] })], ctx, targetCounts(first));
    expect(added.instruction?.value).toBe('Difference Co');
  });

  it('puts the resume only in the last upload box for it', () => {
    const docs: DocumentMeta[] = [{ id: 'd1', name: 'resume.pdf', kind: 'resume', mime: 'application/pdf', size: 1, importedAt: '', modifiedAt: '', version: 1, tags: [], roles: [], isDefault: true }];
    const fields = [field('Import Resume', { kind: 'file' }), field('Resume', { kind: 'file' })];
    const ctx = { profile: profile(), settings: DEFAULT_SETTINGS, job: { host: 'x' }, kb: emptyKB(), docs, answers: [] };
    const rows = resolveAll(fields, fields.map((f) => recognize(f, { kb: ctx.kb, host: 'x', custom: [] })), ctx);
    expect(rows.map((r) => [r.status, !!r.instruction])).toEqual([['skipped', false], [expect.not.stringMatching('skipped'), true]]);
  });

  it('counts the job entries a page is missing', () => {
    const rows = run([field('Position Title'), field('Employer Name'), field('School')]);
    expect(missingEntries(rows, profile())).toEqual([{ section: 'work', key: rows[0].field.key, frameId: 0, add: 1, words: expect.any(String) }]);
  });
});

describe('autofill resolution', () => {
  it('fills basic fields and selects them for filling', () => {
    const [first, email] = run([field('First name'), field('Email')]);
    expect(first).toMatchObject({ status: 'ready', display: 'Ada', selected: true });
    expect(email).toMatchObject({ status: 'ready', display: 'ada@example.com' });
  });

  it('work authorization by country', () => {
    const yn = opts('Yes', 'No');
    const [ca, us] = run([field('Are you legally authorized to work in Canada?', { kind: 'radio', options: yn }), field('Are you legally authorized to work in the United States?', { kind: 'radio', options: yn })]);
    expect(ca).toMatchObject({ status: 'ready', display: 'Yes' });
    expect(us).toMatchObject({ status: 'ready', display: 'No' });
    const [spons] = run([field('Will you now or in the future require sponsorship?', { kind: 'select', options: yn })], { country: 'US' });
    expect(spons.display).toBe('Yes');
  });

  it('ambiguous jurisdiction is not filled', () => {
    const [r] = run([field('Are you legally authorized to work in this country?', { kind: 'radio', options: opts('Yes', 'No') })]);
    expect(r).toMatchObject({ status: 'ambiguous', selected: false });
    expect(r.instruction).toBeUndefined();
  });

  it('sensitive fields need opt-in and confirmation', () => {
    const g = () => field('Gender', { kind: 'select', options: opts('Man', 'Woman', 'Decline to self-identify') });
    expect(run([g()])[0]).toMatchObject({ status: 'skipped', selected: false });
    const optedIn = run([g()], {}, { useSelfIdentification: true })[0];
    expect(optedIn).toMatchObject({ status: 'confirm', display: 'Woman', selected: false });
  });

  it('never applies a salary in the wrong currency', () => {
    const [usd] = run([field('Desired salary')], { country: 'US' });
    expect(usd).toMatchObject({ status: 'empty' });
    expect(usd.note).toMatch(/CAD.*USD/);
    const [cad] = run([field('Desired salary')], { country: 'CA' });
    expect(cad).toMatchObject({ status: 'ready', display: '150000' });
  });

  it('prefers a matching context-specific salary', () => {
    const p = profile();
    p.lists.compensationContexts = [{ id: 'c1', country: 'US', currency: 'USD', expected: 180000 }];
    expect(run([field('Desired salary')], { country: 'US' }, {}, p)[0]).toMatchObject({ status: 'ready', display: '180000' });
  });

  it('skills multiselect uses exact names and aliases only', () => {
    const options = opts('Java', 'JavaScript', 'React Native', 'React', 'Postgres', 'Python');
    const [r] = run([field('Skills', { kind: 'multiselect', options })]);
    expect(r.display).toBe('JavaScript, Python, React, Postgres');
  });

  it('maps repeated fields to successive records', () => {
    const rows = run([field('Company', { context: 'Work experience' }), field('Company', { context: 'Work experience' })]);
    expect(rows.map((r) => r.display)).toEqual(['Analytical Engines Ltd', 'Difference Co']);
  });

  it('replaces values already on the page, unless asked to keep them', () => {
    const [r] = run([field('First name', { value: 'Augusta' })]);
    expect(r).toMatchObject({ selected: true, display: 'Ada' });
    expect(run([field('First name', { value: 'Augusta' })], {}, { keepPageValues: true })[0].selected).toBe(false);
  });

  it('uses the registration email on account creation forms and skips passwords', () => {
    const p = setValue(profile(), 'registration.email', 'jobs@example.com');
    const rows = run([field('Email'), field('Password', { kind: 'password' })], {}, {}, p);
    expect(rows[0].display).toBe('jobs@example.com');
    expect(rows[1]).toMatchObject({ status: 'skipped' });
  });

  it('formats phone numbers from placeholder patterns', () => {
    expect(run([field('Phone', { placeholder: '(555) 555-5555' })])[0].display).toBe('(416) 555-0123');
    expect(applyPattern('4165550123', '###-###-####')).toBe('416-555-0123');
    expect(applyPattern('123', '###-###-####')).toBeUndefined();
  });

  it("offers the phone's country to a country-code dropdown that carries the phone label", () => {
    const p = setValue(profile(), 'contact.phoneCountry', 'CA');
    expect(run([field('Mobile Phone')], {}, {}, p)[0].instruction?.alternatives).toEqual(['Canada']);
  });

  it('matches answers forms word differently (Man/Male, decline wordings)', () => {
    const gender = opts('Select an option', 'Male', 'Female', 'Non-binary', "Don't want to disclose", 'Transgender');
    expect(matchOption(gender, 'Man')?.label).toBe('Male');
    expect(matchOption(gender, 'Woman')?.label).toBe('Female');
    expect(matchOption(gender, 'Decline to self-identify')?.label).toBe("Don't want to disclose");
  });

  it('matches options without substituting different values', () => {
    expect(matchOption(opts("Bachelor's Degree", "Master's Degree"), 'Bachelor')?.label).toBe("Bachelor's Degree");
    expect(matchOption(opts('JavaScript'), 'Java')).toBeNull();
    expect(matchOption(opts('Yes', 'Yes, with conditions'), 'Yes')?.label).toBe('Yes');
    expect(matchOption(opts('High School', 'Bachelors', 'Masters'), 'Bachelor')?.label).toBe('Bachelors');
  });
});

describe('second choices and the resume', () => {
  it('tries the second race answer when the form has none of the first', () => {
    let p = profile();
    p = setValue(p, 'selfId.race', ['Black or African American']);
    p = setValue(p, 'selfId.raceAlt', ['Black']);
    const race = field('Race', { kind: 'select', options: opts('White', 'Black', 'Asian') });
    const [row] = run([race], {}, { useSelfIdentification: true }, p);
    expect(row.display).toBe('Black');

    const ethnicity = field('Ethnicity');
    p = setValue(p, 'selfId.ethnicity', 'Caribbean');
    p = setValue(p, 'selfId.ethnicityAlt', 'Black or African American');
    const [text] = run([ethnicity], {}, { useSelfIdentification: true }, p);
    expect(text.instruction).toMatchObject({ value: 'Caribbean', alternatives: ['Black or African American'] }); // a searchable list tries both
  });

  it('answers a question with the answer saved for it, in a dropdown too', () => {
    const answers = [{ id: 'a1', question: 'Do you have relationships with any public officials?', answer: 'No', scope: { type: 'general' as const }, createdAt: '' }];
    const runWith = (f: ScannedField) => {
      const ctx = { profile: profile(), settings: DEFAULT_SETTINGS, job: { host: 'jobs.example.com' }, kb: emptyKB(), docs: [], answers };
      return resolveAll([f], [recognize(f, { kb: ctx.kb, host: ctx.job.host, custom: [] })], ctx)[0];
    };
    const select = runWith(field('* Do you have relationships with any public officials?', { kind: 'select', options: opts('Yes', 'No') }));
    expect(select).toMatchObject({ status: 'ready', selected: true, display: 'No', note: 'Your saved answer' });
    const combobox = runWith(field('Do you have relationships with any public officials?')); // searchable lists scan as text
    expect(combobox.instruction?.value).toBe('No');
    answers.push({ id: 'a2', question: 'I agree to the terms above.', answer: 'Yes', scope: { type: 'general' as const }, createdAt: '' });
    const agree = runWith(field('I agree to the terms above.', { kind: 'checkbox' }));
    expect(agree).toMatchObject({ status: 'confirm', selected: false, instruction: { value: true } }); // consent boxes wait for a look
  });

  it('attaches the default resume without asking, unless asked to', () => {
    const resume = field('Resume/CV ✱ Attach resume/CV', { kind: 'file', name: 'resume' });
    const ctxDocs: DocumentMeta[] = [{ id: 'd1', name: 'resume.pdf', kind: 'resume', mime: 'application/pdf', size: 1, importedAt: '', modifiedAt: '', version: 1, tags: [], roles: [], isDefault: true }];
    const runWithDocs = (settings: Partial<Settings>) => {
      const ctx = { profile: profile(), settings: { ...DEFAULT_SETTINGS, ...settings }, job: { host: 'jobs.lever.co' }, kb: emptyKB(), docs: ctxDocs, answers: [] };
      return resolveAll([resume], [recognize(resume, { kb: ctx.kb, host: ctx.job.host, custom: [] })], ctx)[0];
    };
    expect(runWithDocs({})).toMatchObject({ status: 'ready', selected: true, display: 'resume.pdf' });
    expect(runWithDocs({ askBeforeResume: true })).toMatchObject({ status: 'confirm', selected: false });
  });
});
