import { describe, expect, it } from 'vitest';
import { emptyProfile, setValue } from '../profile/model';
import { buildPrompt, parseAnswers } from './builder';

describe('salary questions', () => {
  const build = (job: Parameters<typeof buildPrompt>[0]['job'], q = 'What is your salary expectations range?') => buildPrompt({ job, profile: emptyProfile(), questions: [q], includeAdditional: false });

  it('uses the posted pay when there is one', () => {
    const p = build({ title: 'C++ Software Engineer', company: 'Northwind', salary: 'CAD 90,000 – 110,000 per year' });
    expect(p).toContain('the posting states the pay (CAD 90,000 – 110,000 per year). Answer with a range inside it');
    expect(p).not.toContain('Glassdoor');
  });

  it('otherwise asks for real company figures, then realistic market numbers', () => {
    const p = build({ title: 'C++ Software Engineer', company: 'Northwind', location: 'North Vancouver', country: 'Canada' });
    expect(p).toContain('real, published pay for C++ Software Engineer at Northwind in North Vancouver, Canada');
    expect(p).toContain('use a realistic market range for the same title, seniority and location');
  });

  it('adds nothing for other questions', () => {
    expect(build({ title: 'Engineer' }, 'Why do you want to work here?')).not.toContain('Salary questions');
  });
});

describe('character limits', () => {
  it("tells the AI each box's limit", () => {
    const p = buildPrompt({ job: {}, profile: emptyProfile(), questions: ['Why us?', 'Anything else?'], limits: [500, undefined], includeAdditional: false });
    expect(p).toContain('Q1. Why us? (hard limit: 500 characters including spaces; stay under it)');
    expect(p).toContain('Q2. Anything else?\n');
    expect(p).toContain('### Q1. Why us?\n<your answer>');
  });
});

function profile() {
  let p = emptyProfile();
  p = setValue(p, 'personal.legalFirstName', 'Augusta');
  p = setValue(p, 'personal.legalLastName', 'Byron');
  p = setValue(p, 'contact.email', 'augusta@example.com');
  p = setValue(p, 'contact.phone', '416 555 0123');
  p = setValue(p, 'address.line1', '12 Marylebone Road');
  p = setValue(p, 'selfId.disability', 'No, I do not have a disability');
  p = setValue(p, 'selfId.gender', 'Woman');
  p = setValue(p, 'additional.anythingElse', 'I am relocating in spring.');
  p = setValue(p, 'writing.tone', 'Warm');
  p.lists.work = [{ id: 'w1', company: 'Analytical Engines Ltd', title: 'Engineer', description: 'Built distributed Go services.', supervisor: 'Charles Babbage' }];
  p.lists.workAuth = [{ id: 'a1', country: 'US', sponsorshipNow: 'YES', basis: 'H-1B visa' }];
  p.lists.references = [{ id: 'r1', name: 'Mary Somerville', email: 'mary@example.com', canShare: true }];
  p.lists.projects = [
    { id: 'p1', name: 'Vector search engine', description: 'Hybrid search over embeddings with PostgreSQL and pgvector', technologies: ['PostgreSQL', 'pgvector'] },
    { id: 'p2', name: 'Knitting pattern app', description: 'A hobby app for knitting patterns', technologies: ['Swift'] },
  ];
  p.lists.skills = [{ id: 's1', name: 'Go' }, { id: 's2', name: 'PostgreSQL' }];
  return p;
}

const RESUME = 'Augusta Byron\naugusta@example.com · +1 416 555 0123 · 12 Marylebone Road\nEngineer at Analytical Engines Ltd. Built distributed Go services.';

describe('prompt builder', () => {
  const prompt = buildPrompt({
    job: { title: 'Search Engineer', company: 'Northwind', description: 'Build hybrid search with PostgreSQL.' },
    resumeText: RESUME,
    profile: profile(),
    questions: ['Why do you want to work at Northwind?', 'Describe a technical challenge.'],
    includeAdditional: false,
  });

  it('includes the job, resume, background, relevant experience and questions', () => {
    expect(prompt).toContain('Title: Search Engineer');
    expect(prompt).toContain('Build hybrid search with PostgreSQL.');
    expect(prompt).toContain('Built distributed Go services.');
    expect(prompt).toContain('Skills: Go, PostgreSQL');
    expect(prompt).toContain('Vector search engine');
    expect(prompt.indexOf('Vector search engine')).toBeLessThan(prompt.indexOf('Knitting') === -1 ? Infinity : prompt.indexOf('Knitting'));
    expect(prompt).toContain('Q1. Why do you want to work at Northwind?');
    expect(prompt).toMatch(/^### Q2. /m);
    expect(prompt).toContain('Tone: Warm.');
  });

  it('excludes sensitive, contact and third-party information by default', () => {
    for (const secret of ['Augusta', 'Byron', 'augusta@example.com', '555 0123', 'Marylebone', 'disability', 'Woman', 'H-1B', 'Mary Somerville', 'mary@example.com', 'Charles Babbage', 'relocating']) {
      expect(prompt, secret).not.toContain(secret);
    }
  });

  it('includes additional information only when chosen', () => {
    const p = buildPrompt({ job: {}, profile: profile(), questions: ['Q'], includeAdditional: true });
    expect(p).toContain('I am relocating in spring.');
  });
});

describe('answer importer', () => {
  it('splits answers by heading', () => {
    const reply = 'Sure!\n### Answer 1\nBecause search.\n\n### Answer 2\nScaling a cluster.\nIt was hard.';
    expect(parseAnswers(reply, 2)).toEqual(['Because search.', 'Scaling a cluster.\nIt was hard.']);
    expect(parseAnswers('**Answer 2:**\nTwo\n**Answer 1:**\nOne', 2)).toEqual(['One', 'Two']);
    expect(parseAnswers('Just one answer.', 1)).toEqual(['Just one answer.']);
    // The current format: each question as its heading, the answer below it.
    const asked = '### Q1. Why are you interested in ATB?\nTheir credit risk team.\n\n### Q2. Describe a data quality issue (Q3 2024)?\nDuplicate rows.\nFixed upstream.';
    expect(parseAnswers(asked, 2)).toEqual(['Their credit risk team.', 'Duplicate rows.\nFixed upstream.']);
    expect(parseAnswers('**Q1. Why us?**\nOne', 1)).toEqual(['One']);
  });
});
