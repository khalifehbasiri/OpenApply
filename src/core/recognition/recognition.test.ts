import { describe, expect, it } from 'vitest';
import type { ScannedField } from '../../content/types';
import { emptyKB, signatureOf, type KB } from '../learning/kb';
import { recognize } from './recognize';

const field = (label: string, extra: Partial<ScannedField> = {}): ScannedField => ({ key: 'oa1', kind: 'text', label, name: '', placeholder: '', autocomplete: '', context: '', options: [], required: false, value: '', ...extra });
const ctx = (kb: KB = emptyKB()) => ({ kb, host: 'jobs.example.com', custom: [] });
const target = (label: string, extra?: Partial<ScannedField>, kb?: KB) => recognize(field(label, extra), ctx(kb)).target;

describe('recognition', () => {
  it('maps common labels to canonical fields', () => {
    expect(target('First Name *')).toBe('personal.legalFirstName');
    expect(target('Legal last name')).toBe('personal.legalLastName');
    expect(target('Full name')).toBe('personal.fullName');
    expect(target('Preferred name')).toBe('personal.preferredFirstName');
    expect(target('Company name')).toBe('work.company');
    expect(target('Email address')).toBe('contact.email');
    expect(target('LinkedIn Profile URL')).toBe('links.linkedin');
    expect(target('Zip/Postal Code')).toBe('address.postalCode');
    expect(target('Country Phone Code')).toBe('contact.phoneCountryCode');
    expect(target('Desired salary')).toBe('compensation.expected');
  });

  it('knows questions about working at the company before', () => {
    expect(target('Have you ever been employed by Kinaxis or any of its subsidiaries?', { kind: 'select' })).toBe('additional.workedHere');
    expect(target('Have you previously worked for this company?', { kind: 'radio' })).toBe('additional.workedHere');
    expect(target('Are you a current or former employee?', { kind: 'select' })).toBe('additional.workedHere');
    expect(target('I currently work here', { kind: 'checkbox' })).toBe('work.current');
    expect(target('Current employer')).toBe('work.company');
  });

  it('a full question is open-ended even when its attribute name looks like a field', () => {
    for (const q of ['Why are you interested in ATB?', 'What skills and experience do you have that would help you be successful in this role?', 'Can you describe a time you encountered a data quality issue and how you resolved it?']) {
      const m = recognize(field(q, { name: 'Position_Specific_Questions_3603_1', autocomplete: 'one-time-code' }), ctx());
      expect(m).toMatchObject({ target: null, openEnded: true });
    }
  });

  it('uses attribute names and autocomplete when labels are missing', () => {
    expect(target('', { name: 'applicant_lastName' })).toBe('personal.legalLastName');
    expect(target('Your details', { autocomplete: 'given-name' })).toBe('personal.legalFirstName');
    expect(target('', { kind: 'email' })).toBe('contact.email');
  });

  it('separates current, future and combined sponsorship questions', () => {
    expect(target('Do you require visa sponsorship?')).toBe('workAuth.sponsorshipNow');
    expect(target('Will you in the future require sponsorship?')).toBe('workAuth.sponsorshipFuture');
    expect(target('Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?')).toBe('workAuth.sponsorshipEver');
    expect(target('Are you legally authorized to work in the United States?')).toBe('workAuth.authorized');
  });

  it('uses section context to disambiguate', () => {
    expect(target('Start date', { context: 'Education' })).toBe('education.start');
    expect(target('Start date', { context: 'Work Experience' })).toBe('work.start');
    expect(target('Start date')).toBe('work.start');
  });

  it('flags sensitive questions and open-ended questions', () => {
    const g = recognize(field('Gender', { kind: 'select' }), ctx());
    expect(g).toMatchObject({ target: 'selfId.gender', sensitive: true });
    const q = recognize(field('Why do you want to work at Northwind?', { kind: 'textarea' }), ctx());
    expect(q).toMatchObject({ target: null, openEnded: true });
  });

  it('never maps password fields and keeps uploads to documents', () => {
    expect(recognize(field('Password', { kind: 'password' }), ctx()).target).toBeNull();
    expect(target('Resume/CV', { kind: 'file' })).toBe('documents.resume');
    expect(target('Cover letter', { kind: 'file' })).toBe('documents.coverLetter');
    expect(target('Resume', { kind: 'text' })).not.toBe('documents.resume');
  });

  it('uses personal mappings on later forms', () => {
    const unknown = field('Given appellation');
    expect(recognize(unknown, ctx()).target).toBeNull();
    const kb: KB = { ...emptyKB(), mappings: [{ signature: signatureOf(unknown), target: 'personal.legalFirstName', label: 'given appellation', createdAt: '' }] };
    expect(recognize(unknown, ctx(kb))).toMatchObject({ target: 'personal.legalFirstName', confidence: 1 });
    // Same label on another site, different attribute name: learned label still applies.
    expect(target('Given appellation', { name: 'q_17' }, kb)).toBe('personal.legalFirstName');
  });

  it('does not read a lone short word inside a long question as a field', () => {
    // "First Nations" is not a first name; "agree to the terms" is not an end date; a question about the company is not the company.
    expect(target('* Do you identify as an Indigenous Person (First Nations, Inuit, Metis)?')).toBe('selfId.indigenous');
    expect(target('* I agree to the terms above.')).toBeNull();
    expect(target('Eligibility to Work*', { context: 'Work experience' })).not.toBe('work.end');
    expect(target('Are you currently participating in any outside business activities that you intend to continue should you obtain employment with the company?')).toBeNull();
    // Short labels still match their single words.
    expect(target('First')).toBe('personal.legalFirstName');
    expect(target('To', { context: 'Work experience' })).toBe('work.end');
    expect(target('Are you a veteran?')).toBe('selfId.veteran');
  });

  it('knows Employment Equity questions', () => {
    expect(target('* Do you identify as a member of a visible minority?')).toBe('selfId.visibleMinority');
    expect(target('* Do you identify as a person with a visible or non-visible disability?')).toBe('selfId.disability');
    expect(target('Preferred Pronoun')).toBe('personal.pronouns');
  });

  it('recognizes custom fields by their labels', () => {
    const custom = [{ id: 'c1', label: 'Hacker News username', value: 'ada' }];
    expect(recognize(field('Hacker News username'), { ...ctx(), custom }).target).toBe('custom:c1');
  });
});
