// Cheap, read-only check for "this page is a job posting or an application form".
// Runs in the launcher on every page load, so it must stay small and touch nothing.

const ATS_HOST = /(^|\.)(greenhouse\.io|lever\.co|myworkdayjobs\.com|myworkdaysite\.com|ashbyhq\.com|icims\.com|taleo\.net|smartrecruiters\.com|jobvite\.com|bamboohr\.com|workable\.com|recruitee\.com|breezy\.hr|teamtailor\.com|jazzhr\.com|applytojob\.com|rippling-ats\.com|successfactors\.(com|eu)|sapsf\.(com|eu)|wellfound\.com)$/i;
const JOB_PATH = /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies)|apply|job-?postings?|viewjob)(\/|$|\?|-)/i;

export function looksLikeJobPage(doc: Document = document, url = location.href): boolean {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) if (/"JobPosting"/.test(s.textContent ?? '')) return true;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (ATS_HOST.test(u.hostname)) return true;
  // An application form: a file upload next to an email field.
  if (doc.querySelector('input[type="file"]') && doc.querySelector('input[type="email"], input[autocomplete="email"], input[name*="email" i]')) return true;
  return JOB_PATH.test(u.pathname) && !!doc.querySelector('h1');
}
