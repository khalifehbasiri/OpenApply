import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { reviewCount } from '../core/profile/model';
import { FIELDS, getSection } from '../core/registry/fields';
import { lock } from '../core/vault/vault';
import { AppProviders, Brand, Switch, cx, useConfirm, useToast } from '../ui/components';
import { frameAllowed, isEditorPage, isFramed, toOverlay, type OverlayMessage } from '../ui/editor-link';
import { useAppChrome, useSettings, useVaultStatus } from '../ui/hooks';
import { LockScreen } from '../ui/LockScreen';
import { Answers } from './pages/Answers';
import { Applications } from './pages/Applications';
import { Mappings } from './pages/Mappings';
import { Overview } from './pages/Overview';
import { SectionPage, sectionsOnPage } from './pages/SectionPage';
import { Settings } from './pages/Settings';
import { Skills } from './pages/Skills';
import { DocumentsWithSync, Updates } from './pages/Updates';
import { ProfileProvider, allowLeave, useProfile } from './profile-context';

interface Page {
  title: string;
  intro?: string;
  render: () => ReactNode;
  /** Pages that edit the shared profile draft show the save bar. */
  profile?: boolean;
}

const section = (title: string, page: string, intro?: string): Page => ({ title, intro, profile: true, render: () => <SectionPage page={page} /> });

export const PAGES: Record<string, Page> = {
  overview: { title: 'Overview', intro: 'Manage your profile and job applications from one place.', render: () => <Overview /> },
  updates: { title: 'Profile updates', intro: 'Changes found in your resumes and application edits. Review each one; accepted changes can be reverted.', render: () => <Updates /> },
  applications: { title: 'Applications', intro: 'Jobs you saved or applied to from the side panel, with the answers you gave.', render: () => <Applications /> },
  personal: section('Personal information', 'personal', 'Legal and preferred names are kept separate. Full name and initials are derived for you.'),
  contact: section('Contact & address', 'contact'),
  links: section('Professional links', 'links'),
  education: section('Education', 'education'),
  work: section('Work experience', 'work'),
  skills: { title: 'Skills', intro: 'Your skill tags power multiselect autofill and resume comparison.', profile: true, render: () => <Skills /> },
  certifications: section('Certifications', 'certifications'),
  languages: section('Languages', 'languages'),
  experienceBank: section('Experience Bank', 'experienceBank', 'Projects and stories the Prompt Builder can draw on for open-ended questions.'),
  references: section('References', 'references'),
  workAuth: section('Work authorization', 'workAuth', 'Add a record for every country you want to work in. OpenApply only answers when the country is clear.'),
  preferences: section('Career preferences', 'preferences'),
  compensation: section('Salary expectations', 'compensation', 'Expectations are context-dependent. A saved amount is only used when the currency and country match the job.'),
  availability: section('Availability', 'availability'),
  selfId: section('Self-identification', 'selfId'),
  additional: section('Additional information', 'additional', 'Anything else we should know? This is never sent anywhere unless you choose to include it.'),
  documents: { title: 'Resumes & documents', intro: 'Multiple resumes, cover letters, transcripts and certificates. The default resume is used for upload fields.', render: () => <DocumentsWithSync /> },
  answers: { title: 'Saved answers', intro: 'Reusable answers for questions forms ask again and again.', render: () => <Answers /> },
  mappings: { title: 'Learned mappings', intro: 'How OpenApply recognizes fields it could not identify on its own, plus your custom fields.', profile: true, render: () => <Mappings /> },
  writing: section('Prompt settings', 'writing', 'Writing preferences added to every prompt the Prompt Builder generates.'),
  registration: section('Registration', 'registration'),
  settings: { title: 'Settings', render: () => <Settings /> },
};

const NAV: [string, string[]][] = [
  ['Workspace', ['overview', 'updates', 'applications']],
  ['Autofill profile', ['personal', 'contact', 'links', 'education', 'work', 'skills', 'certifications', 'languages', 'experienceBank', 'references']],
  ['Preferences & eligibility', ['workAuth', 'preferences', 'compensation', 'availability', 'selfId', 'additional']],
  ['Application intelligence', ['documents', 'answers', 'mappings', 'writing']],
  ['Settings', ['registration', 'settings']],
];

/** Pages in the editor the side panel opens over the job page ("Your autofill information"). */
const EDITOR_NAV = ['updates', 'personal', 'contact', 'links', 'education', 'work', 'skills', 'certifications', 'languages', 'experienceBank', 'references', 'workAuth', 'preferences', 'compensation', 'availability', 'selfId', 'additional', 'documents', 'registration'];
const isEditor = isEditorPage();
const allowed = frameAllowed(); // checked once per document: the token is single-use

/** What closing means here: ask the overlay to remove us, or close the popup window. The editor swaps in its unsaved-changes check. */
const closeNow = async () => (isFramed() ? toOverlay('close') : window.close());
const closer = { request: closeNow };

const pageOfSection = (id: string) => getSection(id)?.page ?? id;

function useRoute(fallback = 'overview') {
  const parse = () => {
    const [page, query] = location.hash.replace(/^#\/?/, '').split('?');
    return { page: PAGES[page] ? page : fallback, focus: new URLSearchParams(query).get('focus') };
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

function SettingsSearch() {
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const pages = Object.entries(PAGES)
      .filter(([, p]) => p.title.toLowerCase().includes(t))
      .map(([id, p]) => ({ href: `#/${id}`, label: p.title, where: 'Page' }));
    const fields = FIELDS.filter((f) => !f.computed && PAGES[pageOfSection(f.section)] && (f.label.toLowerCase().includes(t) || f.aliases?.some((a) => a.includes(t))))
      .slice(0, 12)
      .map((f) => ({ href: `#/${pageOfSection(f.section)}?focus=${f.id}`, label: f.label, where: getSection(f.section)!.label }));
    return [...pages, ...fields].slice(0, 14);
  }, [q]);
  return (
    <div>
      <label className="sr-only" htmlFor="search">
        Search profile and settings
      </label>
      <input id="search" className="input" type="search" placeholder="Search fields and settings" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <nav className="search-results" aria-label="Search results">
          {results.map((r) => (
            <a key={r.href} href={r.href} onClick={() => setQ('')}>
              {r.label}
              <span>{r.where}</span>
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Red count of imported fields to check on a profile page. */
function ReviewCount({ page }: { page: string }) {
  const { draft } = useProfile();
  const n = reviewCount(draft, sectionsOnPage(page).filter((s) => s.list).map((s) => s.id));
  return n ? <span className="nav-count" title={`${n} to check`}>{n}</span> : null;
}

/** Title, deep-link focus and the save action shared by both layouts. */
function usePage(fallback?: string) {
  const { page, focus } = useRoute(fallback);
  const current = PAGES[page];
  const profile = useProfile();
  const toast = useToast();
  const errorCount = Object.keys(profile.errors).length;

  useEffect(() => {
    document.title = `${current.title} · OpenApply`;
    if (!focus) return;
    const el = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(focus)}"]`);
    el?.closest('details')?.setAttribute('open', '');
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector<HTMLElement>('input, textarea, select, button')?.focus();
    el?.classList.add('flash');
  }, [page, focus, current.title]);

  const onSave = async () => ((await profile.save()) ? toast('Saved to your encrypted vault') : toast(`Fix ${errorCount} field${errorCount > 1 ? 's' : ''} first`, true));
  return { page, current, errorCount, onSave, ...profile };
}

function Editor() {
  const { page, current, dirty, discard, errorCount, onSave } = usePage('personal');
  const { settings, update } = useSettings();
  const confirm = useConfirm();
  const close = async () => {
    if (dirty && !(await confirm({ title: 'Close without saving?', body: 'Your unsaved changes will be lost.', confirm: 'Discard and close', danger: true }))) return;
    allowLeave();
    if (isFramed()) toOverlay('close');
    else window.close();
  };
  useEffect(() => {
    closer.request = close;
    return () => {
      closer.request = closeNow;
    };
  });

  return (
    <div className="editor">
      <header className="editor-head">
        <Brand />
        <h1 className="grow">Your autofill information</h1>
        <button className="btn ghost sm" onClick={close} aria-label="Close">
          ✕
        </button>
      </header>
      <div className="editor-banner">
        <Switch
          checked={settings.suggestProfileUpdates}
          onChange={(v) => update({ suggestProfileUpdates: v })}
          label="Suggest updates from your resumes and application edits"
          help="A new resume fills empty fields right away. Anything from a resume or a form edit that would change what you saved waits here for you to accept."
        />
      </div>
      <div className="editor-body">
        <nav className="editor-nav" aria-label="Profile sections">
          {EDITOR_NAV.map((id) => (
            <a key={id} href={`#/${id}`} className={cx('nav-item', id === page && 'active')} aria-current={id === page ? 'page' : undefined}>
              {PAGES[id].title}
              <ReviewCount page={id} />
            </a>
          ))}
        </nav>
        <main className="editor-main">
          <h2>{current.title}</h2>
          {current.intro && <p className="muted small">{current.intro}</p>}
          {current.render()}
        </main>
      </div>
      <footer className="editor-foot">
        {dirty && <span className="unsaved">Unsaved changes</span>}
        {errorCount > 0 && <span className="badge danger">{errorCount} to fix</span>}
        <span className="grow" />
        <button className="btn" onClick={discard} disabled={!dirty}>
          Discard
        </button>
        <button className="btn primary" onClick={onSave} disabled={!dirty}>
          Save changes
        </button>
      </footer>
    </div>
  );
}

function Shell() {
  const { page, current, dirty, discard, errorCount, onSave } = usePage();

  return (
    <div className="app">
      <aside className="sidebar">
        <Brand />
        <SettingsSearch />
        {NAV.map(([group, ids]) => (
          <nav className="nav-group" key={group} aria-label={group}>
            <h4>{group}</h4>
            {ids
              .filter((id) => PAGES[id])
              .map((id) => (
                <a key={id} href={`#/${id}`} className={cx('nav-item', id === page && 'active')} aria-current={id === page ? 'page' : undefined}>
                  {PAGES[id].title}
                  <ReviewCount page={id} />
                </a>
              ))}
          </nav>
        ))}
        <div className="vault-pill">
          <span className="dot" aria-hidden />
          <span className="grow">
            <strong>Vault unlocked</strong>
            <br />
            <span className="faint">Local only. No telemetry.</span>
          </span>
          <button className="btn sm" onClick={() => lock()}>
            Lock
          </button>
        </div>
      </aside>
      <main className="main">
        <div className="topbar">
          <h1 className="grow" style={{ fontSize: 18 }}>
            {current.title}
          </h1>
          {dirty && (
            <>
              <span className="unsaved">Unsaved changes</span>
              {errorCount > 0 && <span className="badge danger">{errorCount} to fix</span>}
              <button className="btn sm" onClick={discard}>
                Discard
              </button>
              <button className="btn primary sm" onClick={onSave}>
                Save changes
              </button>
            </>
          )}
        </div>
        <div className="content">
          {current.intro && (
            <div className="page-intro">
              <p>{current.intro}</p>
            </div>
          )}
          {current.render()}
        </div>
      </main>
    </div>
  );
}

/** Backdrop clicks and Escape ask to close; the editor decides (it may have unsaved changes). */
function useCloseRequests() {
  useEffect(() => {
    if (!isEditor) return;
    const onMessage = (e: MessageEvent<OverlayMessage>) => e.source === window.parent && e.data?.openapply === 'requestClose' && closer.request();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && closer.request();
    addEventListener('message', onMessage);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('message', onMessage);
      removeEventListener('keydown', onKey);
    };
  }, []);
}

export function App() {
  const [ok, setOk] = useState<boolean>();
  useEffect(() => {
    allowed.then((v) => {
      setOk(v);
      if (v && isFramed()) toOverlay('ready');
    });
  }, []);
  useCloseRequests();
  if (ok === false) return <p style={{ padding: 24, font: '14px system-ui' }}>Open your profile from the OpenApply side panel.</p>;
  if (ok === undefined) return null;
  return <Main />;
}

function Main() {
  const status = useVaultStatus();
  const { settings } = useSettings();
  useAppChrome(settings.theme);
  if (status.loading) return null;
  return (
    <AppProviders>
      {status.unlocked ? (
        <ProfileProvider>{isEditor ? <Editor /> : <Shell />}</ProfileProvider>
      ) : (
        <LockScreen exists={status.exists} allowCreate />
      )}
    </AppProviders>
  );
}
