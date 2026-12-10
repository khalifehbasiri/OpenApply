import { useEffect, useMemo, useState } from 'react';
import { intentOf, type SavedAnswer } from '../core/applications';
import { loadBody, pickDocument } from '../core/documents/documents';
import { newId, now } from '../core/profile/model';
import { buildPrompt, parseAnswers } from '../core/prompt/builder';
import { salaryLabel } from '../core/job/insights';
import { countryName } from '../core/registry/countries';
import { EmptyState, Switch, useToast } from '../ui/components';
import { DocumentViewer } from '../ui/DocumentViewer';
import { usePanel } from './context';
import { fillTab } from './page';

interface Question {
  text: string;
  key?: string;
  frameId?: number;
  maxLength?: number;
  on: boolean;
}

type ScopeType = SavedAnswer['scope']['type'];

export function Prompt() {
  const p = usePanel();
  const toast = useToast();
  const [manual, setManual] = useState<Question[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState('');
  const resumes = p.docs.filter((d) => d.kind === 'resume');
  const [resumeId, setResumeId] = useState<string>('');
  const [viewing, setViewing] = useState(false);
  const [includeAdditional, setIncludeAdditional] = useState(p.settings.promptIncludeAdditional);
  const [prompt, setPrompt] = useState('');
  const [reply, setReply] = useState('');
  const [answers, setAnswers] = useState<string[]>([]);
  const [scope, setScope] = useState<ScopeType>('company');

  useEffect(() => setResumeId((id) => id || pickDocument(p.docs, 'resume', p.settings.defaultResumeId)?.id || ''), [p.docs, p.settings.defaultResumeId]);

  const questions: Question[] = useMemo(() => [...p.questions.map((q) => ({ ...q, on: !off.has(q.text) })), ...manual], [p.questions, manual, off]);
  const active = questions.filter((q) => q.on);

  const build = async () => {
    const text = resumeId ? ((await loadBody(resumeId))?.text ?? '') : '';
    setPrompt(
      buildPrompt({
        job: { title: p.job?.title, company: p.job?.company, description: p.job?.description, location: p.job?.location, country: p.jobCountry ? countryName(p.jobCountry) : undefined, salary: salaryLabel(p.job?.salary) },
        resumeText: text,
        profile: p.profile.data,
        questions: active.map((q) => q.text),
        limits: active.map((q) => q.maxLength),
        includeAdditional,
      }),
    );
    setAnswers([]);
    setReply('');
  };

  const copy = async () => {
    const ok = await navigator.clipboard.writeText(prompt).then(
      () => true,
      () => {
        // Older pages framing the panel without clipboard permission: the classic copy command still works on a click.
        const t = Object.assign(document.createElement('textarea'), { value: prompt });
        document.body.append(t);
        t.select();
        const done = document.execCommand('copy');
        t.remove();
        return done;
      },
    );
    toast(ok ? 'Prompt copied. Paste it into the AI of your choice.' : 'Could not copy. Select the prompt and press Ctrl+C.', !ok);
  };

  const importReply = (text: string) => {
    setReply(text);
    setAnswers(parseAnswers(text, active.length));
  };

  const fillAnswer = async (q: Question, answer: string) => {
    if (!p.tab?.id || !q.key) return;
    const [r] = await fillTab(p.tab.id, [{ frameId: q.frameId ?? 0, instruction: { key: q.key, value: answer } }]);
    toast(r?.ok ? 'Answer filled. Review it on the page.' : (r?.reason ?? 'Could not fill'), !r?.ok);
  };

  const save = async (q: Question, answer: string) => {
    const s: SavedAnswer['scope'] = scope === 'company' ? { type: 'company', company: p.job?.company } : scope === 'role' ? { type: 'role', role: p.job?.title } : { type: 'general' };
    if (s.type !== 'general' && !(s.company || s.role)) return toast('No company or role detected on this page; save it as general instead.', true);
    await p.answers.save([...p.answers.data, { id: newId('ans'), question: q.text, answer, intent: intentOf(q.text), scope: s, createdAt: now() }]);
    toast('Answer saved');
  };

  const viewed = viewing && resumes.find((d) => d.id === resumeId);
  return (
    <>
      {viewed && <DocumentViewer doc={viewed} onClose={() => setViewing(false)} />}
      <section className="card card-body stack sm">
        <h3>Questions</h3>
        {questions.length === 0 && <p className="small muted">Scan the page on the Autofill tab to collect open-ended questions, or add your own.</p>}
        {questions.map((q, i) => (
          <label key={`${q.text}-${i}`} className="check small" style={{ alignItems: 'flex-start' }}>
            <input
              type="checkbox"
              checked={q.on}
              onChange={() => (q.key ? setOff((s) => (s.has(q.text) ? new Set([...s].filter((x) => x !== q.text)) : new Set([...s, q.text]))) : setManual((m) => m.map((x) => (x === q ? { ...x, on: !x.on } : x))))}
            />
            <span>
              {q.text}
              {q.maxLength && <span className="faint"> · max {q.maxLength.toLocaleString()} characters</span>}
            </span>
          </label>
        ))}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) setManual((m) => [...m, { text: draft.trim(), on: true }]);
            setDraft('');
          }}
        >
          <input className="input grow" placeholder="Add a question" aria-label="Add a question" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn sm">Add</button>
        </form>
      </section>

      <section className="card card-body stack sm">
        <div className="field">
          <label htmlFor="resume">Resume to include</label>
          <select id="resume" className="input" value={resumeId} onChange={(e) => setResumeId(e.target.value)}>
            <option value="">None</option>
            {resumes.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          {resumeId && (
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setViewing(true)}>
              View this resume
            </button>
          )}
        </div>
        <Switch checked={includeAdditional} onChange={setIncludeAdditional} label="Include “Additional information”" help="Off by default. Contact, identity and sensitive data are never included." />
        <button className="btn primary" disabled={active.length === 0} onClick={build}>
          Build prompt for {active.length} question{active.length === 1 ? '' : 's'}
        </button>
      </section>

      {prompt && (
        <section className="card card-body stack sm">
          <div className="row between">
            <h3>Your prompt</h3>
            <span className="small faint">{prompt.length.toLocaleString()} characters</span>
          </div>
          <p className="small muted">Read it before copying. This exact text is all an AI will see.</p>
          <textarea className="input mono" readOnly value={prompt} rows={10} aria-label="Generated prompt" />
          <button className="btn" onClick={copy}>
            Copy prompt
          </button>
          <div className="field">
            <label htmlFor="reply">Paste the AI's reply</label>
            <textarea id="reply" className="input" rows={5} value={reply} onChange={(e) => importReply(e.target.value)} placeholder="### Answer 1 …" />
          </div>
        </section>
      )}

      {answers.some(Boolean) && (
        <section className="card card-body stack sm">
          <div className="row between">
            <h3>Answers</h3>
            <select className="input" style={{ width: 'auto', height: 28 }} aria-label="Save answers for" value={scope} onChange={(e) => setScope(e.target.value as ScopeType)}>
              <option value="company">Save for this company</option>
              <option value="role">Save for this role</option>
              <option value="general">Save for any application</option>
            </select>
          </div>
          {active.map((q, i) => (
            <div key={`${q.text}-${i}`} className="stack sm">
              <div className="small" style={{ fontWeight: 600 }}>
                {q.text}
              </div>
              <textarea className="input" rows={5} value={answers[i] ?? ''} onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Answer to ${q.text}`} />
              {q.maxLength && (answers[i] ?? '').length > q.maxLength ? (
                <p className="small" role="alert" style={{ color: 'var(--danger)' }}>
                  {(answers[i] ?? '').length.toLocaleString()} of {q.maxLength.toLocaleString()} characters. Shorten it, or the site will cut it off.
                </p>
              ) : (
                q.maxLength && <p className="small faint">{(answers[i] ?? '').length.toLocaleString()} of {q.maxLength.toLocaleString()} characters</p>
              )}
              <div className="row">
                {q.key && (
                  <button className="btn sm" disabled={!answers[i] || (!!q.maxLength && answers[i].length > q.maxLength)} onClick={() => fillAnswer(q, answers[i])}>
                    Fill into page
                  </button>
                )}
                <button className="btn sm" disabled={!answers[i]} onClick={() => save(q, answers[i])}>
                  Save answer
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {!prompt && questions.length === 0 && <EmptyState title="Bring your own AI">OpenApply has no AI inside. It builds a reviewed prompt for the assistant you already use, then fills the answers you approve.</EmptyState>}
    </>
  );
}
