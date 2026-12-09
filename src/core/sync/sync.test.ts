import { describe, expect, it } from 'vitest';
import { emptyProfile, records, setValue } from '../profile/model';
import { applyProposal, mergeProposals, propose, revertProposal } from './proposals';
import { parseResume, resumeProposals } from './resume';

const RESUME = `Ada Lovelace
ada@example.com | +1 (416) 555-0123 | linkedin.com/in/ada-lovelace | github.com/ada | https://ada.dev

Experience
Senior Engineer, Analytical Engines Ltd, 2019 - 2024
Built Go services and React Native apps; migrated MySQL to PostgreSQL. Will go above and beyond.

Skills
Languages: Python, JavaScript, Java, R
Frameworks: React, LangGraph, Hybrid Search, Model Context Protocol (MCP)
`;

describe('resume parsing', () => {
  const facts = parseResume(RESUME);

  it('extracts contact details and links', () => {
    expect(facts.emails).toEqual(['ada@example.com']);
    expect(facts.phones[0]).toBe('+1 (416) 555-0123');
    expect(facts.links).toEqual({ linkedin: 'https://linkedin.com/in/ada-lovelace', github: 'https://github.com/ada', portfolio: 'https://ada.dev' });
  });

  it('keeps related technologies distinct and ignores everyday words', () => {
    const s = facts.skills;
    for (const k of ['Python', 'JavaScript', 'Java', 'R', 'React', 'React Native', 'Go', 'MySQL', 'PostgreSQL', 'LangGraph', 'Hybrid Search']) expect(s, k).toContain(k);
    expect(s.filter((x) => x === 'React')).toHaveLength(1);
    expect(s).not.toContain('Leadership');
  });
});

describe('profile synchronization', () => {
  const base = () => {
    let p = emptyProfile();
    p = setValue(p, 'contact.email', 'ada@example.com');
    p = setValue(p, 'links.github', 'https://github.com/ada/');
    p.lists.skills = [{ id: 's1', name: 'Python', aliases: [] }, { id: 's2', name: 'Kubernetes', aliases: [] }];
    p.lists.work = [{ id: 'w1', company: 'Old Co' }];
    return p;
  };

  it('never proposes deletions', () => {
    const props = resumeProposals(base(), parseResume('Skills\nPython'), { id: 'd1', name: 'tailored.pdf' });
    expect(props).toEqual([]);
  });

  it('proposes new skills only and new links', () => {
    const props = resumeProposals(base(), parseResume(RESUME), { id: 'd1', name: 'resume.pdf' });
    const skills = props.filter((x) => x.path === 'skills').map((x) => x.proposed);
    expect(skills).not.toContain('Python');
    expect(skills).toContain('LangGraph');
    expect(props.find((x) => x.path === 'links.linkedin')?.kind).toBe('add');
    expect(props.find((x) => x.path === 'links.github')).toBeUndefined(); // same URL, different format
    expect(props.find((x) => x.path === 'contact.email')).toBeUndefined();
  });

  it('applies and reverts with history', () => {
    const p = base();
    const prop = propose(p, { path: 'contact.email', proposed: 'new@example.com', source: { type: 'application' }, scope: 'global' })!;
    expect(prop).toMatchObject({ kind: 'modify', previous: 'ada@example.com' });
    const applied = applyProposal(p, prop);
    expect(applied.profile.data.contact.email).toBe('new@example.com');
    expect(applied.profile.provenance['contact.email'].source).toBe('application');
    const reverted = revertProposal(applied.profile, applied.proposal);
    expect(reverted.profile.data.contact.email).toBe('ada@example.com');
    expect(reverted.proposal.status).toBe('reverted');

    const skill = propose(p, { path: 'skills', proposed: 'Rust', source: { type: 'resume' }, scope: 'global' })!;
    const withSkill = applyProposal(p, skill).profile;
    expect(records(withSkill, 'skills').map((s) => s.name)).toContain('Rust');
    expect(records(revertProposal(withSkill, skill).profile, 'skills').map((s) => s.name)).not.toContain('Rust');
  });

  it('refuses sensitive fields and does not repeat rejected proposals', () => {
    const p = base();
    expect(propose(p, { path: 'selfId.gender', proposed: 'Woman', source: { type: 'application' }, scope: 'global' })).toBeNull();
    const a = propose(p, { path: 'skills', proposed: 'Rust', source: { type: 'resume' }, scope: 'global' })!;
    const rejected = [{ ...a, status: 'rejected' as const }];
    const again = propose(p, { path: 'skills', proposed: 'rust', source: { type: 'resume' }, scope: 'global' });
    expect(mergeProposals(rejected, [again])).toHaveLength(1);
  });
});

describe('resume links and skills', () => {
  it('does not read framework names as websites or profile links as skills', () => {
    const facts = parseResume('Built with Next.js and Node.js\ngithub.com/someone | https://someone.dev');
    expect(facts.links).toEqual({ github: 'https://github.com/someone', portfolio: 'https://someone.dev' });
    expect(facts.skills).toEqual(expect.arrayContaining(['Next.js', 'Node.js']));
    expect(facts.skills).not.toContain('GitHub');
    expect(parseResume('Call (613) 555-0199').phones).toEqual(['(613) 555-0199']);
  });
});
