// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fill } from './fill';
import { looksLikeJobPage } from './detect';
import { extractJob } from './job';
import { scan } from './scan';

const FORM = `
<form>
  <h2>Personal details</h2>
  <label for="fn">Forename *</label><input id="fn" name="applicant_first">
  <label>Email <input type="email" name="email" autocomplete="email"></label>
  <input name="pw" type="password" aria-label="Create password">
  <input type="hidden" name="csrf" value="x">
  <div style="display:none"><input name="honeypot" aria-label="Leave empty"></div>
  <fieldset><legend>Are you legally authorized to work in Canada?</legend>
    <label><input type="radio" name="auth" value="1"> Yes</label>
    <label><input type="radio" name="auth" value="0"> No</label>
  </fieldset>
  <label for="deg">Degree</label>
  <select id="deg"><option value="">Select…</option><option value="b">Bachelor's Degree</option><option value="m">Master's Degree</option></select>
  <label><input type="checkbox" name="terms"> I accept the terms</label>
  <label for="cl">Why do you want to work here?</label><textarea id="cl"></textarea>
  <input type="file" name="resume" aria-label="Resume/CV" style="display:none">
</form>`;

beforeEach(() => {
  document.body.innerHTML = FORM;
});

describe('scanner', () => {
  it('describes visible fields with labels and context, without values from the profile', () => {
    const fields = scan();
    const byLabel = Object.fromEntries(fields.map((f) => [f.label, f]));
    expect(byLabel['Forename *'].kind).toBe('text');
    expect(byLabel['Forename *'].context).toBe('Personal details');
    expect(byLabel['Email'].autocomplete).toBe('email');
    expect(byLabel['Are you legally authorized to work in Canada?'].kind).toBe('radio');
    expect(byLabel['Are you legally authorized to work in Canada?'].options.map((o) => o.label)).toEqual(['Yes', 'No']);
    expect(byLabel['Degree'].options).toHaveLength(3);
    expect(byLabel['Resume/CV'].kind).toBe('file');
    expect(fields.find((f) => f.name.includes('csrf'))).toBeUndefined();
    expect(fields.find((f) => f.name.includes('honeypot'))).toBeUndefined();
    expect(fields.find((f) => f.kind === 'password')).toBeTruthy();
  });
});

describe('filler', () => {
  it('fills text, select and radio with input events', () => {
    const fields = scan();
    const key = (label: string) => fields.find((f) => f.label === label)!;
    const events: string[] = [];
    document.getElementById('fn')!.addEventListener('input', () => events.push('input'));
    const radio = key('Are you legally authorized to work in Canada?');
    const res = fill([
      { key: key('Forename *').key, value: 'Ada' },
      { key: key('Degree').key, value: 'b' },
      { key: radio.key, value: radio.options[0].value },
      { key: key('Why do you want to work here?').key, value: 'Because.' },
    ]);
    expect(res.every((r) => r.ok)).toBe(true);
    expect((document.getElementById('fn') as HTMLInputElement).value).toBe('Ada');
    expect((document.getElementById('deg') as HTMLSelectElement).value).toBe('b');
    expect((document.querySelector('input[value="1"]') as HTMLInputElement).checked).toBe(true);
    expect(events).toEqual(['input']);
  });

  it('never fills passwords and never submits', () => {
    let submitted = false;
    document.querySelector('form')!.addEventListener('submit', (e) => ((submitted = true), e.preventDefault()));
    const pw = scan().find((f) => f.kind === 'password')!;
    expect(fill([{ key: pw.key, value: 'hunter2' }])[0]).toMatchObject({ ok: false });
    expect((document.querySelector('[name=pw]') as HTMLInputElement).value).toBe('');
    expect(submitted).toBe(false);
  });

  it('refuses options that do not exist', () => {
    const deg = scan().find((f) => f.label === 'Degree')!;
    expect(fill([{ key: deg.key, value: 'phd' }])[0].ok).toBe(false);
  });
});

describe('job extraction', () => {
  it('reads JSON-LD JobPosting', () => {
    document.head.innerHTML = `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'JobPosting',
          title: 'Senior Backend Engineer',
          hiringOrganization: { '@type': 'Organization', name: 'Northwind' },
          jobLocation: { '@type': 'Place', address: { addressLocality: 'Toronto', addressRegion: 'ON', addressCountry: 'CA' } },
          baseSalary: { '@type': 'MonetaryAmount', currency: 'CAD', value: { '@type': 'QuantitativeValue', minValue: 140000, maxValue: 170000, unitText: 'YEAR' } },
          employmentType: 'FULL_TIME',
          description: '<p>Build APIs in <b>Go</b>. We are unable to sponsor visas.</p>',
        },
      ],
    })}</script>`;
    const job = extractJob(document, 'https://jobs.example.com/123');
    expect(job).toMatchObject({ source: 'json-ld', title: 'Senior Backend Engineer', company: 'Northwind', countries: ['CA'], employmentType: 'FULL_TIME', salary: { currency: 'CAD', min: 140000, max: 170000, unit: 'YEAR' } });
    expect(job.description).toContain('unable to sponsor');
    expect(job.description).not.toContain('<p>');
  });
});

describe('job page detection', () => {
  const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');

  it('detects JSON-LD postings, applicant tracking systems and application forms', () => {
    expect(looksLikeJobPage(page('<script type="application/ld+json">{"@type":"JobPosting"}</script>'), 'https://example.com/x'))
      .toBe(true);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://boards.greenhouse.io/acme/jobs/1')).toBe(true);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://acme.wd5.myworkdayjobs.com/en-US/careers')).toBe(true);
    expect(looksLikeJobPage(page('<input type="email"><input type="file">'), 'https://acme.com/form')).toBe(true);
    expect(looksLikeJobPage(page('<h1>Backend Engineer</h1>'), 'https://acme.com/careers/backend-engineer')).toBe(true);
  });

  it('ignores ordinary pages', () => {
    expect(looksLikeJobPage(page('<h1>News</h1><input type="email">'), 'https://news.example.com/article')).toBe(false);
    expect(looksLikeJobPage(page('<h1>Jobs report</h1>'), 'https://example.com/blog/jobsreport')).toBe(false);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://notgreenhouse.io.example.com/')).toBe(false);
  });
});
