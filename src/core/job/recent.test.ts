import { describe, expect, it } from 'vitest';
import type { JobPosting } from '../../content/types';
import { isPosting, mergeFrames, pickJob } from './recent';

const job = (over: Partial<JobPosting>): JobPosting => ({ url: 'https://jobs.example.com/1', host: 'jobs.example.com', source: 'page', countries: [], description: '', likelyJob: true, ...over });

describe('recent job postings', () => {
  it('takes the posting from an iframe but keeps the address of the tab', () => {
    const top = job({ title: 'Careers', description: 'I have loved working here for ten years.' });
    const frame = job({ url: 'https://jobs.example.com/1?in_iframe=1', source: 'json-ld', title: 'Data Engineer', description: 'Build pipelines.' });
    expect(mergeFrames([top, frame])).toMatchObject({ url: 'https://jobs.example.com/1', title: 'Data Engineer', description: 'Build pipelines.' });
    expect(mergeFrames([top])).toBe(top);
    expect(mergeFrames([])).toBeNull();
  });

  it('keeps a page-read posting that names its country (boards without JSON-LD, like Rippling)', () => {
    const page = job({ title: 'C++ Software Engineer', countries: ['CA'] });
    const form = job({ url: 'https://jobs.example.com/1/apply', title: 'Apply' });
    expect([isPosting(page), isPosting(form), isPosting(job({ countries: ['CA'], likelyJob: false }))]).toEqual([true, false, false]);
    expect(pickJob(form, page)).toBe(page);
    expect(pickJob(page, job({ title: 'Older job', countries: ['US'] }))).toBe(page);
  });

  it('uses the posting the tab showed before on its application form', () => {
    const posting = job({ source: 'json-ld', title: 'Data Engineer' });
    const form = job({ url: 'https://jobs.example.com/1/apply', title: 'Job Specific Questions - Data Engineer' });
    expect(pickJob(form, posting)).toBe(posting);
    expect(pickJob(form)).toBe(form);
    // A posting on the page itself wins over the remembered one.
    const other = job({ source: 'json-ld', title: 'Designer' });
    expect(pickJob(other, posting)).toBe(other);
    // Not a job page: nothing, even with a posting remembered.
    expect(pickJob(job({ likelyJob: false }), posting)).toBeNull();
    expect(pickJob(null, posting)).toBeNull();
  });
});
