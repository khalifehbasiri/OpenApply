// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 20000 }); // search prompts wait 2s per item
import { fill, optionScore } from './fill';
import { looksLikeJobPage } from './detect';
import { addEntries, openEmptySection } from './entries';
import { expandSections, openSections } from './expand';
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
  it('reads character limits from maxlength, hints and counters', () => {
    document.body.innerHTML = `<form>
      <label for="a">Why us?</label><textarea id="a" maxlength="500"></textarea>
      <label for="b">Tell us more</label><textarea id="b" aria-describedby="bh"></textarea><p id="bh">Maximum 1,000 characters.</p>
      <label for="c">Anything else?</label><div><textarea id="c"></textarea><span>0/250</span></div>
      <label for="d">Notes</label><textarea id="d" placeholder="300 characters max"></textarea>
      <label for="e">Summary</label><textarea id="e"></textarea>
    </form>`;
    expect(scan().map((f) => f.maxLength)).toEqual([500, 1000, 250, 300, undefined]);
  });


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
  it('fills text, select and radio with input events', async () => {
    const fields = scan();
    const key = (label: string) => fields.find((f) => f.label === label)!;
    const events: string[] = [];
    document.getElementById('fn')!.addEventListener('input', () => events.push('input'));
    const radio = key('Are you legally authorized to work in Canada?');
    const res = await fill([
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

  it('never fills passwords and never submits', async () => {
    let submitted = false;
    document.querySelector('form')!.addEventListener('submit', (e) => ((submitted = true), e.preventDefault()));
    const pw = scan().find((f) => f.kind === 'password')!;
    expect((await fill([{ key: pw.key, value: 'hunter2' }]))[0]).toMatchObject({ ok: false });
    expect((document.querySelector('[name=pw]') as HTMLInputElement).value).toBe('');
    expect(submitted).toBe(false);
  });

  it('refuses options that do not exist', async () => {
    const deg = scan().find((f) => f.label === 'Degree')!;
    expect((await fill([{ key: deg.key, value: 'phd' }]))[0].ok).toBe(false);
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

  it('keeps headings, paragraphs and list items of a posting on their own lines', () => {
    document.head.innerHTML = `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Data Engineer', description: '<h2>About the role</h2><p>Build pipelines.</p><ul><li>Python</li><li>SQL</li></ul>' })}</script>`;
    expect(extractJob(document, 'https://jobs.example.com/1').description).toBe('About the role\nBuild pipelines.\n- Python\n- SQL');
  });

  it("reads the country from a posting's location line when there is no JSON-LD, but never from a form", () => {
    document.head.innerHTML = '';
    document.body.innerHTML = '<main><h1>C++ Software Engineer</h1><p>We sell to clients in the United States and Europe, from our office.</p><div>Engineering</div><div>North Vancouver, Canada</div></main>';
    // jsdom has no innerText, so lines come from the text content split on these breaks.
    document.querySelectorAll('main > *').forEach((e) => e.append('\n'));
    expect(extractJob(document, 'https://ats.example.com/jobs/1').countries).toEqual(['CA']);
    document.body.innerHTML = '<main><form><input name="phone"><div>Other - Outside Canada</div></form></main>';
    expect(extractJob(document, 'https://ats.example.com/jobs/1/apply').countries).toEqual([]);
  });
});

describe('job page detection', () => {
  const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');

  it('detects JSON-LD postings, applicant tracking systems and application forms', () => {
    expect(looksLikeJobPage(page('<script type="application/ld+json">{"@type":"JobPosting"}</script>'), 'https://example.com/x'))
      .toBe(true);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://boards.greenhouse.io/acme/jobs/1')).toBe(true);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://acme.wd5.myworkdayjobs.com/en-US/careers')).toBe(true);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://career17.sapsf.com/portalcareer?jr_id=1')).toBe(true); // SAP SuccessFactors
    expect(looksLikeJobPage(page('<input type="email"><input type="file">'), 'https://acme.com/form')).toBe(true);
    expect(looksLikeJobPage(page('<h1>Backend Engineer</h1>'), 'https://acme.com/careers/backend-engineer')).toBe(true);
  });

  it('ignores ordinary pages', () => {
    expect(looksLikeJobPage(page('<h1>News</h1><input type="email">'), 'https://news.example.com/article')).toBe(false);
    expect(looksLikeJobPage(page('<h1>Jobs report</h1>'), 'https://example.com/blog/jobsreport')).toBe(false);
    expect(looksLikeJobPage(page('<p>hi</p>'), 'https://notgreenhouse.io.example.com/')).toBe(false);
  });
});

/** A react-select-like dropdown: typing filters a list (shown after a delay, like a location search); only a click picks. */
function searchableDropdown(id: string, options: string[], delayMs = 0, { wholeQuery = false } = {}) {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<label id="${id}-label">${id}</label><div class="select__control"><div class="select__single-value"></div><input id="${id}" role="combobox" aria-autocomplete="list" aria-labelledby="${id}-label"></div><div id="${id}-listbox"></div>`,
  );
  const input = document.getElementById(id) as HTMLInputElement;
  const list = document.getElementById(`${id}-listbox`)!;
  const chosen = input.previousElementSibling!;
  input.addEventListener('input', () =>
    setTimeout(() => {
      input.setAttribute('aria-controls', `${id}-listbox`);
      const q = wholeQuery ? input.value.toLowerCase() : input.value.toLowerCase().split(',')[0];
      const hits = options.filter((o) => o.toLowerCase().includes(q));
      if (wholeQuery && !hits.length) return input.removeAttribute('aria-controls'); // like a location search: nothing found, no list
      list.innerHTML = hits.map((o) => `<div role="option">${o}</div>`).join('');
      list.querySelectorAll('[role=option]').forEach((o) =>
        o.addEventListener('click', () => {
          chosen.textContent = o.textContent;
          input.value = '';
          list.innerHTML = '';
        }),
      );
    }, delayMs),
  );
  return { input, chosen };
}

describe('searchable dropdowns', () => {
  it('picks the matching option instead of leaving typed text', async () => {
    const place = searchableDropdown('location', ['Ottawa South, Ontario, Canada', 'Ottawa, Ontario, Canada', 'Ottawa, Illinois, United States'], 150);
    const sponsor = searchableDropdown('sponsor', ['Yes', 'No']);
    const fields = scan();
    const key = (label: string) => fields.find((f) => f.label === label)!.key;
    const res = await fill([
      { key: key('location'), value: 'Ottawa, ON, Canada' },
      { key: key('sponsor'), value: 'No' },
    ]);
    expect(res.map((r) => r.ok)).toEqual([true, true]);
    expect(place.chosen.textContent).toBe('Ottawa, Ontario, Canada');
    expect(res[0].value).toBe('Ottawa, Ontario, Canada'); // what the panel records as filled, so learning sees no edit
    expect(sponsor.chosen.textContent).toBe('No');
    expect(scan().find((f) => f.label === 'sponsor')!.value).toBe('No'); // a picked option counts as filled
  });

  it('reports a list without a match and leaves no stray text', async () => {
    const { input, chosen } = searchableDropdown('gender', ['Man', 'Woman', 'Non-binary']);
    const res = await fill([{ key: scan().find((f) => f.label === 'gender')!.key, value: 'Decline to self-identify' }], document, 1500);
    expect(res[0]).toMatchObject({ ok: false });
    expect(input.value).toBe('');
    expect(chosen.textContent).toBe('');
  });

  it('tries the second answer when the list has no option for the first', async () => {
    const { chosen } = searchableDropdown('race', ['White', 'Black', 'Asian']);
    const res = await fill([{ key: scan().find((f) => f.label === 'race')!.key, value: 'Black or African American', alternatives: ['Black'] }], document, 1500);
    expect(res[0].ok).toBe(true);
    expect(chosen.textContent).toBe('Black');
  });

  it('retries with the city when the full place finds nothing', async () => {
    const { chosen } = searchableDropdown('city', ['Toronto, Ontario, Canada', 'Toronto, Ohio, United States'], 0, { wholeQuery: true });
    const res = await fill([{ key: scan().find((f) => f.label === 'city')!.key, value: 'Toronto, ON, Canada' }], document, 800);
    expect(res[0].ok).toBe(true);
    expect(chosen.textContent).toBe('Toronto, Ontario, Canada');
  });

  it('keeps the full answer typed in a suggestion box that never shows a list', async () => {
    document.body.insertAdjacentHTML('beforeend', '<label for="free">free</label><input id="free" role="combobox" aria-autocomplete="list">');
    const res = await fill([{ key: scan().find((f) => f.label === 'free')!.key, value: 'Ottawa, ON, Canada' }], document, 300);
    expect(res[0].ok).toBe(true);
    expect((document.getElementById('free') as HTMLInputElement).value).toBe('Ottawa, ON, Canada');
  });

  it('scores options by city, then region and country', () => {
    expect(optionScore('Ottawa, Ontario, Canada', 'Ottawa, ON, Canada')).toBeGreaterThan(optionScore('Ottawa, Illinois, United States', 'Ottawa, ON, Canada'));
    expect(optionScore('Ottawa South, Ontario, Canada', 'Ottawa, ON, Canada')).toBe(0);
    expect(optionScore('Yes, I will need sponsorship', 'Yes')).toBeGreaterThan(0);
    expect(optionScore('Bachelors', 'Bachelor')).toBeGreaterThan(0); // spelled differently on ATB
    expect(optionScore("Master's", 'Masters')).toBeGreaterThan(0);
    expect(optionScore('Class', 'Clas')).toBe(0);
    expect(optionScore('Canada', 'canada')).toBe(100);
    expect(optionScore('No', 'Not sure')).toBe(0);
  });
});

describe('labels', () => {
  it('reads only the text that is shown', () => {
    document.body.innerHTML = `<label>Resume/CV <span class="status">Analyzing resume...</span><input type="file" name="resume"></label>`;
    const shown = (el: Element) => !el.classList.contains('status');
    Element.prototype.checkVisibility = function (this: Element) {
      return shown(this);
    };
    try {
      expect(scan()[0].label).toBe('Resume/CV');
    } finally {
      delete (Element.prototype as Partial<Element>).checkVisibility;
    }
  });
});

describe('collapsed sections', () => {
  const section = (id: string, label: string, open = false) => {
    document.body.insertAdjacentHTML('beforeend', `<button aria-expanded="false" aria-controls="${id}">Section ${id}</button><div id="${id}" style="${open ? '' : 'display:none'}"><label for="${id}-in">${label}</label><input id="${id}-in"></div>`);
    const toggle = document.querySelector<HTMLElement>(`[aria-controls="${id}"]`)!;
    const region = document.getElementById(id)!;
    toggle.addEventListener('click', () => (region.style.display = region.style.display === 'none' ? '' : 'none')); // never updates aria-expanded
    return region;
  };

  it('opens sections whose fields are hidden, and leaves open ones alone', async () => {
    document.body.innerHTML = '';
    section('profile', 'Phone number');
    section('jobs', 'Desired start date', true);
    expect(scan().map((f) => f.label)).toEqual(['Desired start date']);
    await openSections(document, 600);
    expect(scan().map((f) => f.label).sort()).toEqual(['Desired start date', 'Phone number']);
  });

  it('uses an "Expand all sections" control when the page has one', async () => {
    document.body.innerHTML = '<a href="#">+ Expand all sections</a>';
    const a = section('profile', 'Phone number');
    const b = section('lang', 'Language');
    document.querySelector('a')!.addEventListener('click', (e) => (e.preventDefault(), [a, b].forEach((r) => (r.style.display = ''))));
    expect(expandSections(document)).toBe(1); // only the one control: section toggles could close what it opened
    expect(scan().map((f) => f.label)).toEqual(['Phone number', 'Language']);
  });

  it('ignores dropdowns and menus', () => {
    document.body.innerHTML = '<input role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="lb"><ul id="lb"></ul><button aria-expanded="false" aria-controls="menu">Menu</button><nav id="menu" style="display:none"><a href="/a">A</a></nav>';
    expect(expandSections(document)).toBe(0);
  });
});

/** An iCIMS-style dropdown: a hidden <select>, a link drawn over it, and a list that loads as you search. */
function widgetSelect(id: string, label: string, options: string[], search: boolean) {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<label for="${id}">${label}</label><select id="${id}" style="display:none"><option value="-1">— Make a Selection —</option></select>` +
      `<a id="${id}_w" role="combobox" tabindex="0" aria-label="${label}"><span class="text">— Make a Selection —</span></a>` +
      `<div id="${id}_c" style="display:none"><input type="text" class="s" role="combobox" aria-autocomplete="list" aria-controls="${id}_r" style="display:${search ? 'block' : 'none'}"><ul id="${id}_r" role="listbox"></ul></div>`,
  );
  const select = document.getElementById(id) as HTMLSelectElement;
  const box = document.getElementById(`${id}_c`)!;
  const list = document.getElementById(`${id}_r`)!;
  const show = (q: string) => {
    list.innerHTML = options.filter((o) => o.toLowerCase().includes(q.toLowerCase())).map((o) => `<li role="option">${o}</li>`).join('');
  };
  document.getElementById(`${id}_w`)!.addEventListener('click', () => {
    box.style.display = 'block';
    if (!search) show('');
  });
  box.querySelector('input')!.addEventListener('input', (e) => setTimeout(() => show((e.target as HTMLInputElement).value), 50));
  list.addEventListener('click', (e) => {
    const text = (e.target as HTMLElement).textContent!;
    select.innerHTML = `<option value="9" selected>${text}</option>`;
    document.querySelector(`#${id}_w .text`)!.textContent = text;
    box.style.display = 'none';
  });
  return select;
}

describe('dropdowns drawn over a hidden select (iCIMS)', () => {
  beforeEach(() => (document.body.innerHTML = ''));

  it('scans them and fills them by searching or picking from the list', async () => {
    const country = widgetSelect('country', 'Country', ['Canada', 'Cameroon', 'United States'], true);
    const consent = widgetSelect('consent', 'Consent to use of Automated Employment Decision Tools', ['Yes', 'No'], false);
    const fields = scan(document).filter((f) => ['Country', 'Consent to use of Automated Employment Decision Tools'].includes(f.label));
    expect(fields.map((f) => [f.label, f.kind, f.value])).toEqual([
      ['Country', 'text', ''],
      ['Consent to use of Automated Employment Decision Tools', 'text', ''],
    ]);
    const res = await fill([{ key: fields[0].key, value: 'Canada' }, { key: fields[1].key, value: 'No' }], document, 1500);
    expect(res.map((r) => [r.ok, r.value])).toEqual([
      [true, 'Canada'],
      [true, 'No'],
    ]);
    expect([country.selectedOptions[0].text, consent.selectedOptions[0].text]).toEqual(['Canada', 'No']);
    expect(scan(document).find((f) => f.label === 'Country')?.value).toBe('Canada');
  });
});

describe('Rippling forms', () => {
  // Trimmed from ats.rippling.com: question text several divs above its box, a <div role=combobox> with no form control,
  // and file inputs inside a label named by aria-labelledby.
  const FORM = `<form>
    <div><span id="f4-label">Résumé</span><div id="sr6">Total 0 file selected</div>
      <label aria-labelledby="sr6 f4-label"><input type="file" accept=".pdf"><button type="button">Drop or select (.doc / .docx / .pdf)</button></label></div>
    <div><span id="f51-label">Cover letter</span>
      <label aria-labelledby="f51-label"><input type="file" accept=".pdf"><button type="button">Drop or select (.doc / .docx / .pdf)</button></label></div>
    <div><div><div><p>Are you legally authorized (eligible to work) within the country for which you are applying?</p></div></div>
      <div data-testid="field"><div><div><div><div><div id="f55" role="combobox" aria-label="Select" aria-controls="f55-list" aria-expanded="false" tabindex="0"><p>Select</p></div></div></div></div></div></div></div>
    <div><div><div><p>What is your salary expectations range?</p></div></div>
      <div data-testid="field"><div><div><input id="f61" maxlength="50" name="syrfBZE633" autocomplete="off"></div></div></div></div>
  </form><div id="portal"></div>`;

  beforeEach(() => {
    document.body.innerHTML = FORM;
    const box = document.getElementById('f55')!;
    box.addEventListener('click', () => {
      const open = box.getAttribute('aria-expanded') !== 'true';
      box.setAttribute('aria-expanded', String(open));
      // The list is drawn far from the box, as Rippling does.
      document.getElementById('portal')!.innerHTML = open
        ? '<ul id="f55-list" role="listbox"><li role="option">Yes - I am eligible to work in the country where this role is posted</li><li role="option">No - I am not eligible</li></ul>'
        : '';
      document.querySelectorAll('[role=option]').forEach((o) => o.addEventListener('click', () => (box.querySelector('p')!.textContent = o.textContent)));
    });
  });

  it('finds every field with its real question', () => {
    const fields = scan();
    expect(fields.map((f) => [f.kind, f.label, f.maxLength])).toEqual([
      ['file', 'Total 0 file selected Résumé', undefined],
      ['file', 'Cover letter', undefined],
      ['text', 'Are you legally authorized (eligible to work) within the country for which you are applying?', undefined],
      ['text', 'What is your salary expectations range?', 50],
    ]);
    expect(fields[2].value).toBe('');
  });

  it('opens the dropdown and picks the option from its list', async () => {
    const key = scan()[2].key;
    const [r] = await fill([{ key, value: 'Yes' }], document, 1500);
    expect(r).toMatchObject({ ok: true, value: 'Yes - I am eligible to work in the country where this role is posted' });
    expect(scan()[2].value).toBe('Yes - I am eligible to work in the country where this role is posted');
  });
});

describe('JazzHR forms (applytojob.com)', () => {
  // Trimmed from willowglensystems.applytojob.com.
  const FORM = `<form>
    <div class="form-group"><label for="addr">Address</label>
      <div class="resumator-input"><input id="addr" placeholder="Address">
        <div class="row"><div class="col"><input id="city" placeholder="City"></div><div class="col"><input id="state" placeholder="State/Province"></div><div class="col"><input id="postal" placeholder="Postal"></div></div></div></div>
    <div class="form-group" id="resumator-resume"><label for="cv">Resume<i>*</i></label>
      <div id="options"><a id="choose-upload" href="#">Attach resume</a> or <a href="#">Paste resume</a></div>
      <div id="upload-wrapper" style="display: none"><div><input type="file" id="cv" name="resumator-resume-value"></div></div></div>
    <button type="submit">Submit</button>
  </form>`;

  beforeEach(() => {
    document.body.innerHTML = FORM;
    document.getElementById('choose-upload')!.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('upload-wrapper')!.style.display = 'block';
      document.getElementById('options')!.style.display = 'none';
    });
  });

  it('labels the City, State and Postal boxes by their placeholders, not the Address label above them', () => {
    expect(scan().map((f) => [f.label, f.placeholder])).toEqual([
      ['Address', 'Address'],
      ['', 'City'],
      ['', 'State/Province'],
      ['', 'Postal'],
      ['Resume*', ''],
    ]);
  });

  it('clicks "Attach resume" to show the hidden upload, then attaches the file', async () => {
    let submitted = false;
    document.querySelector('form')!.addEventListener('submit', (e) => ((submitted = true), e.preventDefault()));
    (globalThis as { DataTransfer?: unknown }).DataTransfer ??= class {
      items = { add() {} };
      files = [];
    };
    let attached = false;
    Object.defineProperty(document.getElementById('cv'), 'files', { set: () => (attached = document.getElementById('upload-wrapper')!.style.display === 'block') });
    const cv = scan().find((f) => f.kind === 'file')!;
    const [r] = await fill([{ key: cv.key, value: 'cv.pdf', file: { name: 'cv.pdf', type: 'application/pdf', data: btoa('%PDF') } }]);
    expect(r.ok).toBe(true);
    expect(document.getElementById('upload-wrapper')!.style.display).toBe('block');
    expect(attached).toBe(true); // shown first, then attached
    expect(submitted).toBe(false);
  });
});

describe('Dayforce forms (Ant Design)', () => {
  // Trimmed from jobs.dayforcehcm.com.
  const antSelect = (id: string, label: string, disabled = false) =>
    `<div><label for="${id}">${label}</label><div class="ant-select"><span><input id="${id}" role="combobox" type="search" aria-autocomplete="list" aria-controls="${id}_list" aria-expanded="false" ${disabled ? 'disabled' : ''} autocomplete="off"></span></div></div>`;
  const FORM = `<main>
    <div><label for="r1">Attachment:</label><span><input id="r1" type="file" style="display: none"><button type="button"><span>Import Resume</span></button></span></div>
    ${antSelect('country', 'Country')}${antSelect('state', 'State/Province', true)}
    <div test-id="work-history"><h2>Employment History</h2><button type="button"><span>Add Employment History</span></button>
      <form id="workHistory-0"><label for="t0">Position Title</label><input id="t0"></form></div>
    <div test-id="education"><h2>Education History</h2><button type="button"><span>Add Education History</span></button>
      <form><label for="s0">School</label><input id="s0"></form></div>
    <input type="search" placeholder="Search jobs">
  </main><div id="lists"></div>`;

  beforeEach(() => (document.body.innerHTML = FORM));

  it('scans type=search dropdowns (even locked ones) and names an "Attachment:" upload by its button', () => {
    expect(scan().map((f) => [f.kind, f.label])).toEqual([
      ['file', 'Import Resume'],
      ['text', 'Country'],
      ['text', 'State/Province'],
      ['text', 'Position Title'],
      ['text', 'School'],
    ]);
  });

  it('waits for a locked dropdown to unlock before filling it', async () => {
    const state = document.getElementById('state') as HTMLInputElement;
    state.addEventListener('input', () => {
      document.getElementById('lists')!.innerHTML = `<div id="state_list" role="listbox"><div role="option">Ontario</div></div>`;
    });
    setTimeout(() => (state.disabled = false), 200);
    const [r] = await fill([{ key: scan()[2].key, value: 'Ontario' }], document, 1500);
    expect(r).toMatchObject({ ok: true, value: 'Ontario' });
  });

  it("clicks only the section's own Add button", async () => {
    const work = scan().find((f) => f.label === 'Position Title')!;
    const clicks: string[] = [];
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => clicks.push(b.textContent!)));
    expect(await addEntries(work.key, 2, 'employ|work')).toBe(2);
    expect(clicks).toEqual(['Add Employment History', 'Add Employment History']);
  });

  it('labels questionnaire radios by their own question, not the fieldset around them all', () => {
    const q = (n: number, text: string) =>
      `<div><label>${n}. ${text}*</label><div class="ant-radio-group"><label><span><input type="radio" name="q${n}" value="1"></span><span>Yes</span></label><label><span><input type="radio" name="q${n}" value="0"></span><span>No</span></label></div></div>`;
    document.body.innerHTML = `<fieldset><legend>Questionnaire 3 of 3 Screening Questionnaire</legend>${q(2, 'Are you legally entitled to work in the required country?')}${q(3, 'Are you fluent in English?')}</fieldset>`;
    expect(scan().map((f) => [f.kind, f.label])).toEqual([
      ['radio', '2. Are you legally entitled to work in the required country?*'],
      ['radio', '3. Are you fluent in English?*'],
    ]);
  });

  it('scans a dropdown without search (read-only input) and picks from its list', async () => {
    document.body.innerHTML = `<div><label for="g">2. Gender</label><div class="ant-select"><input id="g" role="combobox" readonly aria-autocomplete="list" aria-controls="g_list"></div></div><div id="lists"></div>`;
    const box = document.getElementById('g')!;
    box.addEventListener('mousedown', () => {
      document.getElementById('lists')!.innerHTML = '<div id="g_list"><div role="option">Male</div><div role="option">Female</div><div role="option">Decline to Answer</div></div>';
      document.querySelectorAll('[role=option]').forEach((o) => o.addEventListener('click', () => box.setAttribute('data-picked', o.textContent!)));
    });
    const [f] = scan();
    expect(f.label).toBe('2. Gender');
    const [r] = await fill([{ key: f.key, value: 'Male' }], document, 1500);
    expect(r).toMatchObject({ ok: true, value: 'Male' });
    expect(box.getAttribute('data-picked')).toBe('Male');
  });

  it('matches a country inside a dialing-code option', () => {
    expect(optionScore('CA +1 Canada', 'Canada')).toBeGreaterThan(0);
    expect(optionScore('Yes, if needed', 'No')).toBe(0);
  });
});

describe('Workday sections that start empty', () => {
  const section = (title: string, label: string) => `<div role="group"><h3>${title}</h3><p>If you do not wish to enter the information required, please click on the delete button.</p><button type="button" aria-label="${label}">Add</button></div>`;

  beforeEach(() => {
    document.body.innerHTML = `<h2>My Experience</h2>${section('Work Experience', 'Add Work Experience')}${section('Education', 'Add Education')}${section('Websites', 'Add Websites')}
      <div><h3>Resume/CV</h3><label for="up">Upload a file (5MB max)</label><div><input type="file" id="up"><button type="button">Select files</button></div></div>
      <div><h3>Social Network URLs</h3><label for="li">LinkedIn</label><input id="li"></div>`;
  });

  it("clicks the Add button under the matching heading, never another section's", () => {
    const clicked: string[] = [];
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => clicked.push(b.getAttribute('aria-label') ?? b.textContent!)));
    expect(openEmptySection('website|web site|\\burls?\\b')).toBe(true);
    expect(openEmptySection('educat|school')).toBe(true);
    expect(openEmptySection('certif|licen')).toBe(false);
    expect(clicked).toEqual(['Add Websites', 'Add Education']);
  });

  it('clicks typeless Add buttons outside a form, but never a typeless button inside one', () => {
    document.body.innerHTML = `<div><h3>Work Experience</h3><button>Add</button></div><form><h3>Education</h3><button>Add</button></form>`;
    const clicked: string[] = [];
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => (e.preventDefault(), clicked.push(b.parentElement!.tagName))));
    expect(openEmptySection('\\bwork')).toBe(true);
    expect(openEmptySection('educat')).toBe(false);
    expect(clicked).toEqual(['DIV']);
  });

  it('attaches a hidden upload without clicking its own "Select files" button (that opens the file picker)', async () => {
    let picker = false;
    document.querySelector('#up')!.setAttribute('style', 'display: none');
    document.querySelector('#up')!.nextElementSibling!.addEventListener('click', () => (picker = true));
    (globalThis as { DataTransfer?: unknown }).DataTransfer ??= class {
      items = { add() {} };
      files = [];
    };
    Object.defineProperty(document.getElementById('up'), 'files', { set: () => {} });
    const [r] = await fill([{ key: scan().find((f) => f.kind === 'file')!.key, value: 'cv.pdf', file: { name: 'cv.pdf', type: 'application/pdf', data: btoa('%PDF') } }]);
    expect([r.ok, picker]).toEqual([true, false]);
  });

  it('adds skills one at a time: type, Enter to search, Enter to confirm', async () => {
    document.body.innerHTML = `<div><label for="sk">Type to Add Skills</label><input id="sk"></div><ul id="results"></ul><div id="pills"></div>`;
    const box = document.getElementById('sk') as HTMLInputElement;
    const results = document.getElementById('results')!;
    const searched: string[] = [];
    box.addEventListener('keydown', (e) => {
      if (e.keyCode === 27) results.innerHTML = ''; // Escape closes the results
      if (e.keyCode !== 13) return; // like Workday: only the key code counts
      const first = results.querySelector('li');
      if (first) {
        if (first.textContent !== 'No Items.') document.getElementById('pills')!.append(`${first.textContent};`); // Enter confirms the highlighted result
        results.innerHTML = '';
        return;
      }
      searched.push(box.value);
      const hits = ['JavaScript', 'Java', 'Python'].filter((s) => s.toLowerCase().startsWith(box.value.toLowerCase()));
      results.innerHTML = (hits.length ? hits : ['No Items.']).map((h) => `<li role="option">${h}</li>`).join('');
    });
    const [r] = await fill([{ key: scan()[0].key, value: ['JavaScript', 'Cobol', 'Python'] }], document, 400);
    expect(searched).toEqual(['JavaScript', 'Cobol', 'Python']);
    expect(document.getElementById('pills')!.textContent).toBe('JavaScript;Python;');
    expect(r).toMatchObject({ ok: true, value: 'JavaScript, Cobol, Python' });
  });

  it("fills Workday's button dropdown and its search prompt", async () => {
    document.body.innerHTML = `<div><label for="deg">Degree</label><button id="deg" type="button" aria-haspopup="listbox">Select One</button></div>
      <div><label for="sch">School or University</label><input id="sch" data-uxi-widget-type="selectinput" placeholder="Search"></div><div id="popup"></div>`;
    const popup = document.getElementById('popup')!;
    const deg = document.getElementById('deg')!;
    deg.addEventListener('click', () => {
      popup.innerHTML = '<ul role="listbox"><li role="option">High School</li><li role="option">Bachelors Degree</li></ul>';
      popup.querySelectorAll('li').forEach((li) => li.addEventListener('click', () => ((deg.textContent = li.textContent), (popup.innerHTML = ''))));
    });
    const sch = document.getElementById('sch') as HTMLInputElement;
    sch.addEventListener('keydown', (e) => {
      if (e.keyCode !== 13) return;
      const hit = popup.querySelector('li');
      if (hit) return void ((sch.dataset.picked = hit.textContent!), (popup.innerHTML = ''));
      popup.innerHTML = `<ul role="listbox"><li role="option">${sch.value} University</li></ul>`;
    });
    const fields = scan();
    expect(fields.map((f) => [f.label, f.value])).toEqual([['Degree', ''], ['School or University', '']]);
    const res = await fill([{ key: fields[0].key, value: 'Bachelors Degree' }, { key: fields[1].key, value: 'Carleton' }], document, 600);
    expect(res.map((r) => r.ok)).toEqual([true, true]);
    expect([deg.textContent, sch.dataset.picked]).toEqual(['Bachelors Degree', 'Carleton University']);
  });

  it('names a generic upload by its section heading', () => {
    expect(scan().find((f) => f.kind === 'file')?.label).toBe('Resume/CV');
  });
});

describe('uploads', () => {
  it('attaches files after every other field, since attaching may reload the page', async () => {
    document.body.innerHTML = '<label>Resume <input type="file" id="cv"></label><label>First name <input id="fn"></label>';
    const order: string[] = [];
    document.getElementById('fn')!.addEventListener('change', () => order.push('fn'));
    // jsdom has no DataTransfer: record the moment the file is attached instead.
    (globalThis as { DataTransfer?: unknown }).DataTransfer ??= class {
      items = { add() {} };
      files = [];
    };
    Object.defineProperty(document.getElementById('cv'), 'files', { set: () => order.push('cv') });
    const [cv, fn] = scan(document);
    const res = await fill([{ key: cv.key, value: '', file: { name: 'cv.pdf', type: 'application/pdf', data: btoa('%PDF') } }, { key: fn.key, value: 'Ada' }], document);
    expect(order).toEqual(['fn', 'cv']);
    expect(res.map((r) => r.key)).toEqual([cv.key, fn.key]); // results keep the order asked for
  });
});

describe('search prompts whose results cannot be read', () => {
  it('confirms the top result with a second Enter', async () => {
    document.body.innerHTML = `<div><label for="sk">Type to Add Skills</label><input id="sk"></div><div id="pills"></div>`;
    const box = document.getElementById('sk') as HTMLInputElement;
    let open = false;
    box.addEventListener('keydown', (e) => {
      if (e.keyCode !== 13) return;
      if (open) document.getElementById('pills')!.append(`${box.value};`); // results drawn without option roles
      open = !open;
    });
    const [r] = await fill([{ key: scan()[0].key, value: ['Java', 'Python'] }], document, 300);
    expect(document.getElementById('pills')!.textContent).toBe('Java;Python;');
    expect(r.ok).toBe(true);
  });
});

describe('Workday work experience entry', () => {
  const ENTRY = `<div role="group" aria-labelledby="we"><h4 id="we">Work Experience</h4>
    <div data-automation-id="formField-jobTitle"><label for="workExperience-1--jobTitle"><span>Job Title<abbr>*</abbr></span></label><div id="jt"><input type="text" id="workExperience-1--jobTitle" name="jobTitle" value=""></div></div>
    <div data-automation-id="formField-startDate"><fieldset><legend><label><span>From<abbr>*</abbr></span></label></legend>
      <input role="spinbutton" aria-label="Month" id="workExperience-1--startDate-dateSectionMonth-input" value="">
      <input role="spinbutton" aria-label="Year" id="workExperience-1--startDate-dateSectionYear-input" value=""></fieldset></div>
    <button data-automation-id="add-button">Add Another</button></div>`;

  it('names the split date boxes after their legend', () => {
    document.body.innerHTML = ENTRY;
    expect(scan().map((f) => f.label)).toEqual(['Job Title*', 'From Month', 'From Year']);
  });

  it('keeps typed text when the page has no focus, and finds the box after Workday redraws it', async () => {
    document.body.innerHTML = ENTRY;
    // Like Workday: the value is kept only on focusout, then the box is redrawn from what was kept.
    let kept = '';
    const draw = () => {
      document.getElementById('jt')!.innerHTML = `<input type="text" id="workExperience-1--jobTitle" name="jobTitle" value="${kept}">`;
      document.getElementById('workExperience-1--jobTitle')!.addEventListener('focusout', (e) => ((kept = (e.target as HTMLInputElement).value), setTimeout(draw)));
    };
    draw();
    const [title] = scan();
    // While the side panel has focus, the page's own focus and blur do nothing.
    const { focus, blur } = HTMLElement.prototype;
    const hasFocus = document.hasFocus;
    HTMLElement.prototype.focus = () => {};
    HTMLElement.prototype.blur = () => {};
    document.hasFocus = () => false;
    try {
      const [r] = await fill([{ key: title.key, value: 'Engineer' }], document);
      expect(r.ok).toBe(true);
    } finally {
      Object.assign(HTMLElement.prototype, { focus, blur });
      document.hasFocus = hasFocus;
    }
    await new Promise((r) => setTimeout(r, 10));
    expect((document.getElementById('workExperience-1--jobTitle') as HTMLInputElement).value).toBe('Engineer');
    expect(await addEntries(title.key, 1, 'work')).toBe(1); // Add Another is still found from the redrawn box
  });
});

describe('Workday skills next to chosen items', () => {
  it('does not mistake chosen pills elsewhere for search results', async () => {
    document.body.innerHTML = `<ul role="listbox" aria-label="items selected"><li><div role="option">Carleton University</div></li></ul>
      <div><label for="sk">Type to Add Skills</label><input id="sk" data-uxi-widget-type="selectinput"></div><ul role="listbox" id="mine"></ul>`;
    const box = document.getElementById('sk') as HTMLInputElement;
    let open = false;
    box.addEventListener('keydown', (e) => {
      if (e.keyCode !== 13) return;
      // Results drawn without option roles; the second Enter adds the top one as a pill (an option).
      if (open) document.getElementById('mine')!.insertAdjacentHTML('beforeend', `<li><div role="option">${box.value}</div></li>`);
      open = !open;
    });
    const [r] = await fill([{ key: scan()[0].key, value: ['Java', 'Python'] }], document, 300);
    expect([...document.querySelectorAll('#mine [role="option"]')].map((o) => o.textContent)).toEqual(['Java', 'Python']);
    expect(r.ok).toBe(true);
  });
});
