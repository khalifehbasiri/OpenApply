import { describe, expect, it } from 'vitest';
import { asBullets, confirmField, emptyProfile, records, reviewCount, reviewNotes, setValue } from '../profile/model';
import { applyProposal, applyProposals, mergeProposals, revertProposal } from './proposals';
import { parseResume, resumeProposals } from './resume';
import { parseEducation, parseName, parseWork, resumeLines } from './resume-sections';

// Company line with the place right-aligned, title line with the dates right-aligned (tabs, as
// pdfLines produces them), bullets that wrap, and two titles at the same employer.
const RESUME = `JORDAN RIVERA
jordan@example.com | (613) 555-0199 | github.com/jrivera

W ORK E XPERIENCE
Northwind\tRemote
Software Engineer (Freelance)\tSep. 2026 – Dec. 2026
– Built an analytics pipeline that summarizes recurring customer questions, objections and purchase motivations into
merchant insights; added privacy filtering and admin review.
– Developed a React and TypeScript dashboard.
Harbour Survey Agency (HSA)\tOttawa, ON
Software Developer (internship)\tAug. 2024 – Dec. 2025
– Built a modular Python app for validating geographic names against the
GNBC REST API and geospatial matching.
– Led a three-person Agile team.
Programmer (internship)\tSep. 2023 – Aug. 2024
– Engineered a multithreaded Python storage explorer with SQLite to search and export
metadata across 420 TB+ of storage.
Lumen\tRemote
Frontend Developer\tMar. 2025 – May 2025
– Built a responsive Next.js site serving 20,000+ customers.

EDUCATION
Carleton University\tOttawa, ON
Bachelor of Computer Science (Honours), Minor in Mathematics\tSep. 2021 – May 2099
– GPA: 3.8/4.0
– Relevant Coursework: Data Structures, Algorithms, Operating Systems

PROJECTS
OpenThing\tJan 2024 – Present
– Not a job.
`;

describe('resume sections', () => {
  const lines = resumeLines(RESUME);

  it('reads every role, keeping two titles at the same employer as two records', () => {
    const work = parseWork(lines);
    expect(work.map((w) => [w.company, w.title])).toEqual([
      ['Northwind', 'Software Engineer'],
      ['Harbour Survey Agency (HSA)', 'Software Developer'],
      ['Harbour Survey Agency (HSA)', 'Programmer'],
      ['Lumen', 'Frontend Developer'],
    ]);
    expect(work[0]).toMatchObject({ employmentType: 'Freelance', location: 'Remote', arrangement: 'Remote', start: '2026-09', end: '2026-12' });
    expect(work[0].description).toEqual([
      'Built an analytics pipeline that summarizes recurring customer questions, objections and purchase motivations into merchant insights; added privacy filtering and admin review.',
      'Developed a React and TypeScript dashboard.',
    ]);
    expect(work[0].review).toBeUndefined(); // nothing guessed
    expect(work[2]).toMatchObject({ employmentType: 'Internship', location: 'Ottawa, ON', start: '2023-09', end: '2024-08' });
    expect(work[2].description).toEqual(['Engineered a multithreaded Python storage explorer with SQLite to search and export metadata across 420 TB+ of storage.']);
  });

  it('reads degrees with field, minor, GPA and coursework', () => {
    expect(parseEducation(lines)).toEqual([
      {
        school: 'Carleton University',
        degreeType: 'Bachelor',
        degreeName: 'Bachelor of Computer Science (Honours)',
        fieldOfStudy: 'Computer Science',
        minor: 'Mathematics',
        gpa: 3.8,
        gpaScale: 4,
        start: '2021-09',
        end: '2099-05',
        current: true,
        status: 'In progress',
        location: 'Ottawa, ON',
        coursework: 'Data Structures, Algorithms, Operating Systems',
      },
    ]);
  });

  it('reads the name and other common layouts', () => {
    expect(parseName(lines)).toEqual({ first: 'Jordan', last: 'Rivera' });
    // Title first with the dates, employer below; a single line with commas; "at"; ongoing roles.
    const other = resumeLines(`Experience
Research Assistant\tJune 2020 – Present
Texas Tech University\tLubbock, TX
- Explored methods.
Data Scientist at Shopify    2018 - 2020
Senior Engineer, Analytical Engines Ltd, 2015 - 2018
Education
B.Sc. Physics, McGill University, 2014`);
    expect(parseWork(other).map((w) => [w.title, w.company, w.start, w.end ?? null, w.current ?? false])).toEqual([
      ['Research Assistant', 'Texas Tech University', '2020-06', null, true],
      ['Data Scientist', 'Shopify', '2018-01', '2020-12', false],
      ['Senior Engineer', 'Analytical Engines Ltd', '2015-01', '2018-12', false],
    ]);
    expect(parseEducation(other)[0]).toMatchObject({ school: 'McGill University', degreeType: 'Bachelor', fieldOfStudy: 'Physics', end: '2014-12', status: 'Graduated' });
  });
});

describe('resume records sync', () => {
  const doc = { id: 'd1', name: 'resume.pdf' };

  it('proposes each job as a new record, applies newest first and reverts', () => {
    let profile = emptyProfile();
    const props = resumeProposals(profile, parseResume(RESUME), doc);
    const jobs = props.filter((p) => p.path === 'work');
    expect(jobs.map((p) => p.proposed)).toEqual([
      'Software Engineer at Northwind',
      'Software Developer at Harbour Survey Agency (HSA)',
      'Programmer at Harbour Survey Agency (HSA)',
      'Frontend Developer at Lumen',
    ]);
    expect(props.find((p) => p.path === 'personal.legalFirstName')?.proposed).toBe('Jordan');

    const applied = jobs.map((p) => {
      const r = applyProposal(profile, p);
      profile = r.profile;
      return r.proposal;
    });
    expect(records(profile, 'work').map((r) => r.start)).toEqual(['2026-09', '2025-03', '2024-08', '2023-09']);
    expect(profile.provenance[`work:${applied[0].recordId}`].source).toBe('resume');

    // Importing the same resume again proposes nothing new for jobs already saved.
    expect(resumeProposals(profile, parseResume(RESUME), doc).filter((p) => p.path.startsWith('work'))).toEqual([]);
    expect(mergeProposals(props, resumeProposals(emptyProfile(), parseResume(RESUME), doc))).toHaveLength(props.length);

    profile = revertProposal(profile, applied[1]).profile;
    expect(records(profile, 'work').map((r) => r.title)).toEqual(['Software Engineer', 'Frontend Developer', 'Programmer']);
  });

  it('fills only missing details of a job already saved', () => {
    const profile = emptyProfile();
    profile.lists.work = [{ id: 'w1', company: 'Northwind', title: 'Software Engineer', start: '2026-08' }];
    const props = resumeProposals(profile, parseResume(RESUME), doc).filter((p) => p.recordId === 'w1');
    expect(props.map((p) => p.path).sort()).toEqual(['work.arrangement', 'work.description', 'work.employmentType', 'work.end', 'work.location']);
  });
});

describe('first import and review flags', () => {
  const doc = { id: 'd1', name: 'resume.pdf' };

  it('saves into an empty profile without asking, and asks about later additions', () => {
    const first = resumeProposals(emptyProfile(), parseResume(RESUME), doc);
    expect(first.filter((p) => !p.auto).map((p) => p.path)).toEqual([]);

    const profile = emptyProfile();
    profile.lists.work = [{ id: 'w1', company: 'Northwind', title: 'Software Engineer' }];
    profile.lists.skills = [{ id: 's1', name: 'Python', aliases: [] }];
    profile.data.contact = { email: 'other@example.com' };
    const later = resumeProposals(profile, parseResume(RESUME), doc);
    const asked = (path: string) => later.filter((p) => p.path === path).every((p) => !p.auto);
    expect(asked('work') && asked('skills') && asked('contact.altEmail')).toBe(true);
    expect(later.find((p) => p.path === 'work.end' && p.recordId === 'w1')?.auto).toBe(true); // an empty detail of a saved job
    expect(later.find((p) => p.path === 'education')?.auto).toBe(true); // no education saved yet
  });

  it('flags guessed and missing details until edited or confirmed', () => {
    const text = 'Experience\nPlatform Engineer\tJan 2021 – Present\n- Ran things.\nData Scientist at Shopify    2018 - 2020\n- Built models.';
    const [platform, scientist] = resumeProposals(emptyProfile(), parseResume(text), doc).filter((p) => p.path === 'work');
    expect(platform.review).toEqual(['company']); // a title with no employer anywhere above it
    expect(scientist.review).toEqual(['start', 'end']); // only years

    let profile = applyProposals(emptyProfile(), [platform, scientist]).profile;
    const [a, b] = records(profile, 'work');
    expect(Object.keys(reviewNotes(profile, 'work', a))).toEqual(['company']);
    expect(reviewNotes(profile, 'work', b).start).toMatch(/year/);
    expect(reviewCount(profile)).toBe(3);

    profile = setValue(profile, 'work.company', 'Acme', a.id); // editing clears the flag
    profile = confirmField(profile, 'work', b.id, 'start'); // so does "Looks right"
    expect(reviewCount(profile)).toBe(1);
    profile = setValue(profile, 'work.title', 'Senior Data Scientist', b.id, 'resume'); // a non-manual change keeps it
    expect(reviewCount(profile)).toBe(1);
  });

  it('reads job descriptions saved as one text, one bullet per line', () => {
    expect(asBullets('- Built a thing\n• Shipped another\n\nLed a team')).toEqual(['Built a thing', 'Shipped another', 'Led a team']);
    expect(asBullets(['One', 'Two'])).toEqual(['One', 'Two']);
  });
});
