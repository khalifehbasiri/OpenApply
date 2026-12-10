import { useCallback, useEffect, useMemo, useState } from 'react';
import type { JobPosting } from '../content/types';
import type { Application, SavedAnswer } from '../core/applications';
import type { JobContext } from '../core/autofill/resolve';
import type { DocumentMeta } from '../core/documents/documents';
import { emptyKB, type KB } from '../core/learning/kb';
import { completion, emptyProfile, reviewCount, upgradeProfile } from '../core/profile/model';
import type { Profile } from '../core/profile/types';
import { getSection } from '../core/registry/fields';
import type { Proposal } from '../core/sync/proposals';
import { lock } from '../core/vault/vault';
import { AppProviders, Brand } from '../ui/components';
import { frameAllowed, isFramed, toOverlay } from '../ui/editor-link';
import { useAppChrome, useRecord, useSettings, useVaultStatus } from '../ui/hooks';
import { LockScreen } from '../ui/LockScreen';
import { pickDocument } from '../core/documents/documents';
import { Autofill } from './Autofill';
import { PanelCtx, type PanelData } from './context';
import { JobCard } from './JobCard';
import { activeTab, jobFromTab } from './page';
import { isPosting, pickJob, recallJob, rememberJob } from '../core/job/recent';
import { Prompt } from './Prompt';
import { openDashboard, openEditor } from './windows';

type View = 'home' | 'review' | 'prompt';
const TITLES: Record<Exclude<View, 'home'>, string> = { review: 'Review fields', prompt: 'Answer questions' };

function Row({ title, sub, onClick, warn }: { title: string; sub: string; onClick: () => void; warn?: boolean }) {
  return (
    <button className="list-row" onClick={onClick}>
      <span className="grow">
        <strong>{title}</strong>
        <span className={warn ? 'sub warn' : 'sub'}>{sub}</span>
      </span>
      <span aria-hidden className="chev">
        ›
      </span>
    </button>
  );
}

const allowed = frameAllowed(); // checked once per document: the token is single-use
const closeFrame = () => toOverlay('close');

function useActiveTab() {
  const [tab, setTab] = useState<chrome.tabs.Tab>();
  useEffect(() => {
    let own: number | undefined;
    const refresh = async () => {
      const t = await activeTab();
      own = t?.id;
      setTab(t);
    };
    // Docked in a page, the panel follows only its own tab.
    const onUpdated = (id: number, info: { status?: string; url?: string }, t: chrome.tabs.Tab) => (isFramed() ? id === own : t.active) && (info.status === 'complete' || info.url) && refresh();
    refresh();
    if (!isFramed()) chrome.tabs.onActivated.addListener(refresh);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(refresh);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);
  return tab;
}

function Panel() {
  const { settings } = useSettings();
  const tab = useActiveTab();
  const [view, setView] = useState<View>('home');
  const [job, setJob] = useState<JobPosting | null>(null);
  const [jobCountry, setJobCountry] = useState('');
  const [questions, setQuestions] = useState<PanelData['questions']>([]);

  const profile = useRecord<Profile>('profile', emptyProfile(), upgradeProfile);
  const kb = useRecord<KB>('kb', emptyKB());
  const docs = useRecord<DocumentMeta[]>('documents', []);
  const answers = useRecord<SavedAnswer[]>('answers', []);
  const applications = useRecord<Application[]>('applications', []);
  const proposals = useRecord<Proposal[]>('proposals', []);

  const detect = useCallback(async () => {
    setJob(null);
    setJobCountry('');
    setQuestions([]);
    if (!tab?.id || !settings.detectJobs || !/^https?:/.test(tab.url ?? '')) return;
    try {
      const here = await jobFromTab(tab.id);
      if (here && isPosting(here)) void rememberJob(tab.id, here);
      const j = pickJob(here, await recallJob(tab));
      setJob(j);
      if (j?.countries.length === 1) setJobCountry(j.countries[0]);
    } catch {
      // Restricted page; the Autofill tab explains when scanning.
    }
  }, [tab?.id, tab?.url, settings.detectJobs]);
  useEffect(() => {
    detect();
    setView('home');
  }, [detect]);

  const host = useMemo(() => {
    try {
      return new URL(tab?.url ?? '').host;
    } catch {
      return '';
    }
  }, [tab?.url]);
  const jobContext: JobContext = useMemo(
    () => ({ host, country: jobCountry || undefined, currency: job?.salary?.currency, title: job?.title, company: job?.company, employmentType: job?.employmentType }),
    [host, jobCountry, job],
  );
  const pending = proposals.data.filter((x) => x.status === 'pending').length;
  const toCheck = reviewCount(profile.data);
  const flaggedSection = Object.keys(profile.data.lists).find((s) => reviewCount(profile.data, [s]) > 0);
  const filled = completion(profile.data);
  const next = filled.missing[0];
  const missingText = next ? `Missing: ${filled.missing.slice(0, 3).map((m) => m.label).join(', ')}${filled.missing.length > 3 ? ` and ${filled.missing.length - 3} more` : ''}` : 'Profile complete';
  // Fields to check come first, then the first missing item, focused.
  const profileLink = flaggedSection ? (getSection(flaggedSection)?.page ?? flaggedSection) : next ? `${next.page}${next.field ? `?focus=${next.field}` : ''}` : 'personal';

  const data: PanelData = { tab, host, job, jobContext, jobCountry, setJobCountry, settings, profile, kb, docs: docs.data, answers, applications, proposals, questions, setQuestions };

  const resume = pickDocument(docs.data, 'resume', settings.defaultResumeId);
  const cover = pickDocument(docs.data, 'cover_letter');

  return (
    <PanelCtx.Provider value={data}>
      <div className="panel">
        <header className="panel-head">
          <Brand />
          <span className="grow" />
          <button className="btn ghost sm" onClick={() => openDashboard()}>
            Dashboard
          </button>
          <button className="btn ghost sm" onClick={() => lock()} aria-label="Lock vault">
            Lock
          </button>
          {isFramed() && (
            <button className="btn ghost sm icon" onClick={closeFrame} aria-label="Close OpenApply" title="Close">
              ×
            </button>
          )}
        </header>
        <main className="panel-body">
          {view !== 'home' && (
            <div className="row subhead">
              <button className="btn ghost sm" onClick={() => setView('home')}>
                ‹ Back
              </button>
              <h2>{TITLES[view]}</h2>
            </div>
          )}
          {view === 'home' && <JobCard />}
          {/* Stays mounted so the last scan survives moving between views. */}
          <div className="stack" hidden={view === 'prompt'}>
            <Autofill view={view === 'review' ? 'review' : 'home'} onReview={() => setView('review')} />
          </div>
          {view === 'home' && (
            <nav className="card list-card" aria-label="Your information">
              <Row
                title="Your autofill information"
                sub={toCheck ? `${toCheck} imported field${toCheck > 1 ? 's' : ''} to check` : `${filled.percent}% complete. ${missingText}`}
                warn={toCheck > 0}
                onClick={() => openEditor(`#/${profileLink}`)}
              />
              <Row title="Resume" sub={resume?.name ?? 'No resume yet: add one'} onClick={() => openEditor('#/documents')} />
              <Row title="Cover letter" sub={cover?.name ?? 'None'} onClick={() => openEditor('#/documents')} />
              <Row title="Answer questions with your AI" sub={questions.length ? `${questions.length} open-ended question${questions.length > 1 ? 's' : ''} on this page` : 'Build a private prompt for any AI'} onClick={() => setView('prompt')} />
              {pending > 0 && <Row title="Profile updates" sub={`${pending} suggested change${pending > 1 ? 's' : ''} to review`} onClick={() => openEditor('#/updates')} />}
            </nav>
          )}
          {view === 'prompt' && <Prompt />}
        </main>
        <footer className="panel-foot">Local only · No telemetry · You always submit yourself</footer>
      </div>
    </PanelCtx.Provider>
  );
}

export function App() {
  const status = useVaultStatus();
  const { settings } = useSettings();
  useAppChrome(settings.theme);
  const [ok, setOk] = useState<boolean>();
  useEffect(() => {
    allowed.then(setOk);
  }, []);
  useEffect(() => {
    if (ok && !status.loading && isFramed()) toOverlay('ready');
  }, [ok, status.loading]);
  if (status.loading || !ok) return null;
  if (!status.unlocked && isFramed())
    return (
      <AppProviders>
        <button className="btn ghost sm icon frame-close" onClick={closeFrame} aria-label="Close OpenApply" title="Close">
          ×
        </button>
        <LockScreen exists={status.exists} allowCreate={false} onOpenDashboard={() => openDashboard()} />
      </AppProviders>
    );
  return <AppProviders>{status.unlocked ? <Panel /> : <LockScreen exists={status.exists} allowCreate={false} onOpenDashboard={() => openDashboard()} />}</AppProviders>;
}
