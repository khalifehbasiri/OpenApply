import { useState } from 'react';
import { intentOf, type SavedAnswer } from '../../core/applications';
import { newId, now } from '../../core/profile/model';
import { normalize } from '../../core/recognition/text';
import { EmptyState, useConfirm, useToast } from '../../ui/components';
import { useRecord } from '../../ui/hooks';

type ScopeType = SavedAnswer['scope']['type'];
const scopeLabel = (s: SavedAnswer['scope']) => (s.type === 'company' ? `Only ${s.company}` : s.type === 'role' ? `Roles like ${s.role}` : 'Any application');

export function Answers() {
  const { data: answers, save } = useRecord<SavedAnswer[]>('answers', []);
  const confirm = useConfirm();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState({ question: '', answer: '', type: 'general' as ScopeType, target: '' });

  const update = (id: string, patch: Partial<SavedAnswer>) => save(answers.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const shown = answers.filter((a) => !q || normalize(`${a.question} ${a.answer}`).includes(normalize(q)));

  const add = async () => {
    if (!draft.question.trim() || !draft.answer.trim()) return;
    if (draft.type !== 'general' && !draft.target.trim()) return toast(`Enter the ${draft.type} this answer is for`, true);
    const scope: SavedAnswer['scope'] = draft.type === 'company' ? { type: 'company', company: draft.target.trim() } : draft.type === 'role' ? { type: 'role', role: draft.target.trim() } : { type: 'general' };
    await save([{ id: newId('ans'), question: draft.question.trim(), answer: draft.answer.trim(), intent: intentOf(draft.question), scope, createdAt: now() }, ...answers]);
    setDraft({ question: '', answer: '', type: 'general', target: '' });
    toast('Answer saved');
  };

  return (
    <div className="stack lg">
      <section className="card card-body stack sm">
        <h2>Add an answer</h2>
        <p className="small muted">Autofill reuses an answer only when the question matches exactly. Company and role answers apply only where they fit.</p>
        <input className="input" placeholder="Question, as forms ask it" aria-label="Question" value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
        <textarea className="input" rows={4} placeholder="Your answer" aria-label="Answer" value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
        <div className="row wrap">
          <select className="input" style={{ width: 'auto' }} aria-label="Use for" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as ScopeType })}>
            <option value="general">Any application</option>
            <option value="company">One company</option>
            <option value="role">One kind of role</option>
          </select>
          {draft.type !== 'general' && <input className="input grow" placeholder={draft.type === 'company' ? 'Company name' : 'Job title'} aria-label={draft.type === 'company' ? 'Company name' : 'Job title'} value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} />}
          <button className="btn primary" onClick={add} disabled={!draft.question.trim() || !draft.answer.trim()}>
            Save answer
          </button>
        </div>
      </section>

      {answers.length === 0 ? (
        <EmptyState title="No saved answers">Save answers from the side panel after the Prompt Builder or Learn from my edits, or add them here.</EmptyState>
      ) : (
        <section className="stack">
          <input className="input" type="search" placeholder="Search answers" aria-label="Search answers" value={q} onChange={(e) => setQ(e.target.value)} />
          {shown.map((a) => (
            <div key={a.id} className="card card-body stack sm">
              <div className="row wrap">
                <strong className="grow">{a.question}</strong>
                <span className="badge">{scopeLabel(a.scope)}</span>
                {a.intent && <span className="badge accent">{a.intent.replace(/_/g, ' ')}</span>}
              </div>
              <textarea className="input" rows={4} aria-label={`Answer to ${a.question}`} defaultValue={a.answer} onBlur={(e) => e.target.value !== a.answer && update(a.id, { answer: e.target.value })} />
              <div className="row between">
                <span className="small faint">Saved {new Date(a.createdAt).toLocaleDateString()}</span>
                <button className="btn ghost sm" onClick={async () => (await confirm({ title: 'Delete this answer?', body: a.question, confirm: 'Delete', danger: true })) && save(answers.filter((x) => x.id !== a.id))}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
