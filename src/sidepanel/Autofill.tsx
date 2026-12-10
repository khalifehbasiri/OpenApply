import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ScannedField } from '../content/types';
import { findApplication, intentOf, upsertApplication, type SavedAnswer } from '../core/applications';
import { emptyEntrySections, missingEntries, promptRows, targetCounts, resolveAll, type FillRow, type RowStatus } from '../core/autofill/resolve';
import { loadBody } from '../core/documents/documents';
import { addFormatRule, addMapping, classifyEdits, displayValue, fromDisplay, type EditSuggestion } from '../core/learning/learn';
import { newId, now, records, setValue } from '../core/profile/model';
import { salaryLabel } from '../core/job/insights';
import { recognize } from '../core/recognition/recognize';
import { normalize } from '../core/recognition/text';
import { getField, getSection } from '../core/registry/fields';
import { EmptyState, cx, useToast } from '../ui/components';
import { DocumentViewer } from '../ui/DocumentViewer';
import type { DocumentMeta } from '../core/documents/documents';
import { usePanel } from './context';
import { MappingPicker, type Scope } from './MappingPicker';
import { addEntriesTab, fillTab, openEmptySectionTab, revealField, scanTab } from './page';

const GROUPS: [RowStatus, string][] = [
  ['ready', 'Ready to fill'],
  ['confirm', 'Needs your confirmation'],
  ['ambiguous', 'Needs clarification'],
  ['openEnded', 'Open-ended questions'],
  ['unknown', 'Not recognized'],
  ['empty', 'Missing in your profile'],
  ['skipped', 'Skipped'],
];

const targetLabel = (t: string | null, customLabel?: string) => (!t ? '' : t === 'openEnded' ? 'Open-ended' : t === 'ignore' ? 'Ignored' : t.startsWith('custom:') ? customLabel || 'Custom field' : (getField(t)?.label ?? t));
const confBadge = (c: number) => (c >= 0.85 ? 'success' : c >= 0.6 ? 'accent' : 'warning');
const fieldName = (f: ScannedField) => f.label || f.placeholder || f.name || '(unlabeled field)';

export type View = 'home' | 'review';

/**
 * Owns the scan → fill → learn state. Home shows the one-click button and a summary;
 * review shows every field with its mapping, confidence and Training Mode controls.
 */
export function Autofill({ view, onReview }: { view: View; onReview: () => void }) {
  const p = usePanel();
  const toast = useToast();
  const [fields, setFields] = useState<ScannedField[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [filled, setFilled] = useState<Map<string, string>>(new Map());
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [suggestions, setSuggestions] = useState<EditSuggestion[] | null>(null);
  const [mapping, setMapping] = useState<string | null>(null);
  const [viewing, setViewing] = useState<DocumentMeta | null>(null);
  const tabId = p.tab?.id;

  useEffect(() => {
    setFields(null);
    setSuggestions(null);
    setFilled(new Map());
    setError('');
  }, [tabId, p.tab?.url]);

  const custom = p.profile.data.lists.custom;
  const resolveRows = useCallback(
    (fs: ScannedField[], before?: Map<string, number>) =>
      resolveAll(
        fs,
        fs.map((f) => recognize(f, { kb: p.kb.data, host: p.host, custom: custom ?? [] })),
        { profile: p.profile.data, settings: p.settings, job: p.jobContext, kb: p.kb.data, docs: p.docs, answers: p.answers.data },
        before,
      ),
    [custom, p.kb.data, p.host, p.profile.data, p.settings, p.jobContext, p.docs, p.answers.data],
  );
  // Rows of entries added one at a time keep the record they were filled with (a site may put a new entry first).
  const [pinned, setPinned] = useState<Map<string, FillRow>>(new Map());
  const rows = useMemo(() => (fields ? resolveRows(fields).map((r) => pinned.get(r.field.key) ?? r) : []), [fields, resolveRows, pinned]);
  const { setQuestions } = p;
  useEffect(() => setQuestions(promptRows(rows, !!p.job?.salary).map((r) => ({ key: r.field.key, frameId: r.field.frameId ?? 0, text: r.field.label, maxLength: r.field.maxLength }))), [rows, setQuestions, p.job?.salary]);

  const isSelected = (r: FillRow) => !!r.instruction && (overrides[r.field.key] ?? r.selected);
  const selected = rows.filter(isSelected);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(String((e as Error).message));
    }
    setBusy(false);
  };

  /** Scan, first opening one entry per saved job and school where the page has an Add button for them. */
  const scanAll = async (tabId: number) => {
    let fs = await scanTab(tabId);
    // Sections with no entry yet first (Workday shows only "Add"), then the rest from each section's first entry.
    let opened = false;
    for (const words of emptyEntrySections(resolveRows(fs), p.profile.data)) opened = (await openEmptySectionTab(tabId, words)) || opened;
    if (opened) {
      await new Promise((r) => setTimeout(r, 800)); // let the new entries render
      fs = await scanTab(tabId);
    }
    return fs;
  };

  /** One entry at a time: Add, fill the new fields with the next record, then Add again. Returns every field now on the page. */
  const fillMoreEntries = async (tabId: number, fs: ScannedField[], all: FillRow[]) => {
    const pins = new Map<string, FillRow>();
    for (let round = 0; round < 20; round++) {
      const [m] = missingEntries(all, p.profile.data);
      if (!m || !(await addEntriesTab(tabId, m.frameId, m.key, 1, m.words))) break;
      await new Promise((r) => setTimeout(r, 500));
      const after = await scanTab(tabId);
      const known = new Set(fs.map((f) => f.key));
      const fresh = resolveRows(after.filter((f) => !known.has(f.key)), targetCounts(all));
      // The click must have produced a recognized entry, or clicking again would only stack empty ones.
      const still = missingEntries([...all, ...fresh], p.profile.data).find((x) => x.section === m.section)?.add ?? 0;
      if (!fresh.length || still >= m.add) break;
      for (const r of fresh) pins.set(r.field.key, r);
      const ready = fresh.filter((r) => r.selected && r.instruction);
      if (ready.length) await fillRows(ready, [...all, ...fresh]);
      [fs, all] = [after, [...all, ...fresh]];
    }
    setPinned(pins);
    return fs;
  };

  const scan = () =>
    run(async () => {
      if (!tabId) return;
      setFields(await scanAll(tabId));
      setOverrides({});
      setFilled(new Map());
      setFailures({});
      setSuggestions(null);
    });

  const fillRows = async (list: FillRow[], all: FillRow[]) => {
    if (!tabId) return;
    const items = [];
    for (const r of list) {
      let instruction = r.instruction!;
      if (r.docId) {
        const [body, meta] = [await loadBody(r.docId), p.docs.find((d) => d.id === r.docId)];
        if (!body || !meta) continue;
        instruction = { ...instruction, file: { name: meta.name, type: meta.mime, data: body.data } };
      }
      items.push({ frameId: r.field.frameId ?? 0, instruction });
    }
    const results = await fillTab(tabId, items);
    const ok = results.filter((x) => x.ok);
    setFilled((m) => new Map([...m, ...ok.map((o) => [o.key, o.value ?? all.find((r) => r.field.key === o.key)?.display ?? ''] as [string, string])]));
    setFailures((f) => ({ ...f, ...Object.fromEntries(results.filter((x) => !x.ok).map((x) => [x.key, x.reason ?? 'Failed'])) }));
    setOverrides((o) => ({ ...o, ...Object.fromEntries(ok.map((x) => [x.key, false])) }));
    toast(`Filled ${ok.length} field${ok.length === 1 ? '' : 's'}${results.length > ok.length ? `, ${results.length - ok.length} failed` : ''}. Review the page before submitting.`);
  };

  const fill = () => run(() => fillRows(selected, rows));

  /** One click: scan, then fill only what resolved as ready. Everything else waits for review. */
  const autofill = () =>
    run(async () => {
      if (!tabId) return;
      const fs = await scanAll(tabId);
      setFields(fs);
      setOverrides({});
      setFilled(new Map());
      setFailures({});
      setSuggestions(null);
      setPinned(new Map());
      const all = resolveRows(fs);
      const ready = all.filter((r) => r.selected && r.instruction);
      if (ready.length) await fillRows(ready, all);
      setFields(await fillMoreEntries(tabId, fs, all));
    });

  const learn = () =>
    run(async () => {
      if (!tabId) return;
      const after = await scanTab(tabId);
      // Questions that appeared after the scan (a choice can reveal more) are learned from too.
      const fresh = resolveRows(after.filter((f) => !rows.some((r) => r.field.key === f.key)));
      setSuggestions(classifyEdits([...rows, ...fresh], after, filled, p.profile.data));
    });

  const saveMapping = async (field: ScannedField, target: string, scope: Scope) => {
    await p.kb.save(addMapping(p.kb.data, field, target, p.host, scope, p.profile.data));
    setMapping(null);
    toast('Mapping saved. It applies to compatible forms from now on.');
  };

  const createCustom = async (field: ScannedField, label: string, scope: Scope) => {
    const id = newId('custom');
    const value = displayValue(field);
    const prof = structuredClone(p.profile.data);
    prof.lists.custom = [...records(prof, 'custom'), { id, label, value, aliases: [] }];
    await p.profile.save(prof);
    await saveMapping(field, `custom:${id}`, scope);
    if (!value) toast('Custom field created. Add its value in the dashboard.');
  };

  const dismiss = (s: EditSuggestion) => setSuggestions((list) => list?.filter((x) => x !== s) ?? null);

  const jobForRecord = () => (p.job ? { ...p.job, salary: salaryLabel(p.job.salary), country: p.jobCountry || p.job.countries[0] } : { url: p.tab?.url ?? '', title: p.tab?.title, description: '', company: undefined, location: undefined });

  /** Answers for these exact questions, used first next time (replacing an older answer to the same question). */
  const rememberAnswers = async (list: EditSuggestion[]) => {
    const fresh: SavedAnswer[] = list.map((s) => ({ id: newId('ans'), question: s.field.label, answer: s.after, intent: intentOf(s.field.label), scope: { type: 'general' }, createdAt: now() }));
    const replaced = (a: SavedAnswer) => a.scope.type === 'general' && fresh.some((f) => normalize(f.question) === normalize(a.question));
    await p.answers.save([...p.answers.data.filter((a) => !replaced(a)), ...fresh]);
  };

  /** Writes to the profile directly: the click is the review. Self-identification is still only filled after opting in. */
  const saveToProfile = async (list: EditSuggestion[]) => {
    let prof = p.profile.data;
    for (const s of list) {
      const def = getField(s.fieldId!)!;
      const occurrence = rows.filter((r) => r.match.target === s.fieldId).findIndex((r) => r.field.key === s.key);
      const recordId = getSection(def.section)?.list ? records(prof, def.section)[Math.max(0, occurrence)]?.id : undefined;
      prof = setValue(prof, def.id, fromDisplay(def, s.after) ?? s.after, recordId);
    }
    await p.profile.save(prof);
  };

  const selfIdNote = p.settings.useSelfIdentification ? '' : ' Self-identification answers are filled only after you turn them on in Settings.';

  const act = async (s: EditSuggestion, kind: 'format' | 'map' | 'profile' | 'application' | 'answer') => {
    if (kind === 'format') {
      await p.kb.save(addFormatRule(p.kb.data, p.host, s.fieldId!, s.after));
      toast(`Saved. On ${p.host}, “${getField(s.fieldId!)?.label}” is written like "${s.after}".`);
    }
    if (kind === 'map') {
      const site = s.kind === 'mappingCorrection';
      await p.kb.save(addMapping(p.kb.data, s.field, s.suggestedTarget!, p.host, site ? 'site' : 'everywhere', p.profile.data));
      toast(`Saved. This question is filled from “${getField(s.suggestedTarget!)?.label}”${site ? ` on ${p.host}` : ''} from now on.`);
    }
    if (kind === 'profile') {
      await saveToProfile([s]);
      toast(`Saved "${s.after}" to your profile as “${getField(s.fieldId!)?.label}”.${s.kind === 'selfId' ? selfIdNote : ''}`);
    }
    if (kind === 'application') {
      const job = jobForRecord();
      const existing = findApplication(p.applications.data, job.url);
      const answers = [...(existing?.answers ?? []), { question: fieldName(s.field), answer: s.after, fieldId: s.fieldId, at: now() }];
      await p.applications.save(upsertApplication(p.applications.data, job, { answers }));
      toast('Kept in this job\'s application record. Your profile is unchanged.');
    }
    if (kind === 'answer') {
      await rememberAnswers([s]);
      toast(`Saved. Next time a form asks this question, OpenApply answers "${s.after}".`);
    }
    dismiss(s);
  };

  // "Remember all": answers to questions OpenApply did not know, plus self-identification answers.
  const rememberable = (suggestions ?? []).filter((s) => s.field.label && ['newAnswer', 'wrongField', 'selfId'].includes(s.kind));
  const rememberAll = async () => {
    const answers = rememberable.filter((s) => s.kind !== 'selfId');
    const selfId = rememberable.filter((s) => s.kind === 'selfId');
    if (answers.length) await rememberAnswers(answers);
    if (selfId.length) await saveToProfile(selfId);
    setSuggestions((list) => list?.filter((x) => !rememberable.includes(x)) ?? null);
    toast(`Remembered ${rememberable.length} answer${rememberable.length === 1 ? '' : 's'}. OpenApply fills them next time.${selfId.length ? selfIdNote : ''}`);
  };

  const errorBox = error && (
    <div className="callout danger small" role="alert">
      {error}
    </div>
  );
  const noFields = fields?.length === 0 && <EmptyState title="No form fields found">Open the application form, then try again. Some forms load step by step.</EmptyState>;

  if (view === 'home') {
    const pending = (r: FillRow) => !filled.has(r.field.key);
    const review = rows.filter((r) => pending(r) && ['confirm', 'ambiguous', 'unknown'].includes(r.status)).length;
    const missing = rows.filter((r) => pending(r) && r.status === 'empty').length;
    const open = rows.filter((r) => pending(r) && r.status === 'openEnded').length;
    const failed = Object.keys(failures).length;
    return (
      <>
        <button className="btn primary autofill-btn" onClick={autofill} disabled={busy || !tabId}>
          {busy ? 'Filling…' : fields ? 'Autofill again' : 'Autofill'}
        </button>
        {errorBox}
        {noFields}
        {fields && fields.length > 0 && (
          <section className="card card-body stack sm" aria-live="polite">
            <strong>
              Filled {filled.size} of {fields.length} field{fields.length === 1 ? '' : 's'}
            </strong>
            <div className="row wrap">
              {review > 0 && <span className="badge warning">{review} to review</span>}
              {missing > 0 && <span className="badge">{missing} not in your profile</span>}
              {open > 0 && <span className="badge accent">{open} open question{open === 1 ? '' : 's'}</span>}
              {failed > 0 && <span className="badge danger">{failed} failed</span>}
            </div>
            <p className="small muted">Check the page before you submit. You always submit yourself.</p>
            <div className="row wrap">
              <button className="btn sm" onClick={onReview}>
                Review fields
              </button>
              {p.settings.learnFromCorrections && (
                <button
                  className="btn ghost sm"
                  onClick={() => {
                    onReview();
                    learn();
                  }}
                  disabled={busy}
                >
                  Learn from my inputs
                </button>
              )}
            </div>
          </section>
        )}
      </>
    );
  }

  return (
    <>
      {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}
      <div className="row between">
        <span className="small muted">{fields ? `${fields.length} fields on this page` : 'Not scanned yet'}</span>
        <button className="btn ghost sm" onClick={scan} disabled={busy || !tabId}>
          {busy && !fields ? 'Scanning…' : fields ? 'Rescan' : 'Scan this page'}
        </button>
      </div>
      {errorBox}
      {noFields}

      {fields &&
        GROUPS.map(([status, title]) => {
          const list = rows.filter((r) => r.status === status);
          if (!list.length) return null;
          const body = list.map((r) => (
            <div key={`${r.field.frameId}-${r.field.key}`} className={cx('fill-row')}>
              <input type="checkbox" checked={isSelected(r)} disabled={!r.instruction} aria-label={`Fill ${fieldName(r.field)}`} onChange={(e) => setOverrides((o) => ({ ...o, [r.field.key]: e.target.checked }))} />
              <div>
                <div className="lbl">{fieldName(r.field)}</div>
                {r.display && <div className="val">{r.display}</div>}
              </div>
              {r.match.target && r.match.target !== 'openEnded' ? <span className={`badge ${confBadge(r.match.confidence)}`}>{Math.round(r.match.confidence * 100)}%</span> : <span />}
              <div className="meta">
                {r.match.target && <span className="badge">{targetLabel(r.match.target, records(p.profile.data, 'custom').find((c) => `custom:${c.id}` === r.match.target)?.label as string)}</span>}
                {filled.has(r.field.key) && <span className="badge success">Filled</span>}
                {failures[r.field.key] && <span className="badge danger">{failures[r.field.key]}</span>}
                {r.note && <span className="note">{r.note}</span>}
                <button className="link-btn" onClick={() => tabId && revealField(tabId, r.field.frameId ?? 0, r.field.key)}>
                  Show
                </button>
                {r.docId && (
                  <button className="link-btn" onClick={() => setViewing(p.docs.find((d) => d.id === r.docId) ?? null)}>
                    View file
                  </button>
                )}
                {r.field.kind !== 'password' && (status === 'unknown' || p.settings.trainingMode) && (
                  <button className="link-btn" onClick={() => setMapping(mapping === r.field.key ? null : r.field.key)}>
                    {r.match.target ? 'Change mapping' : 'Map field'}
                  </button>
                )}
              </div>
              {mapping === r.field.key && (
                <MappingPicker profile={p.profile.data} current={r.match.target} onCancel={() => setMapping(null)} onSave={(t, scope) => saveMapping(r.field, t, scope)} onCreateCustom={(label, scope) => createCustom(r.field, label, scope)} />
              )}
            </div>
          ));
          return (
            <section className="fill-group" key={status}>
              {status === 'skipped' || status === 'empty' ? (
                <details>
                  <summary className="small muted" style={{ cursor: 'pointer' }}>
                    {title} ({list.length})
                  </summary>
                  <div style={{ marginTop: 6 }}>{body}</div>
                </details>
              ) : (
                <>
                  <h3>
                    {title} <span className="badge">{list.length}</span>
                  </h3>
                  {body}
                </>
              )}
            </section>
          );
        })}

      {suggestions && (
        <section className="card card-body stack sm">
          <h3>Learn from your answers</h3>
          {suggestions.length === 0 ? (
            <p className="small muted">Nothing new to learn. Fill in or change a field on the page, then try again.</p>
          ) : (
            <p className="small muted">You filled in or changed these fields. Choose what OpenApply should remember. Nothing is saved until you click.</p>
          )}
          {rememberable.length > 1 && (
            <button className="btn primary sm" onClick={rememberAll}>
              Remember all {rememberable.length} answers
            </button>
          )}
          {suggestions.map((s) => {
            const quoted = `"${s.after.length > 40 ? `${s.after.slice(0, 40)}…` : s.after}"`;
            const target = (id?: string) => `“${getField(id ?? '')?.label ?? ''}”`;
            const remember = s.field.label && (
              <button className="btn sm" onClick={() => act(s, 'answer')}>
                Remember {quoted} for this question
              </button>
            );
            return (
              <div key={s.key} className="callout stack sm">
                <strong className="small">{fieldName(s.field)}</strong>
                <div className="small">
                  {s.before ? (
                    <>
                      Changed <s className="faint">{s.before}</s> to <strong>{s.after}</strong>
                    </>
                  ) : (
                    <>
                      Your answer: <strong>{s.after}</strong>
                    </>
                  )}
                </div>
                <div className="small muted">
                  {s.explanation}
                  {s.kind === 'selfId' && selfIdNote}
                </div>
                <div className="row wrap">
                  {(s.kind === 'newAnswer' || s.kind === 'wrongField') && remember}
                  {s.kind === 'missingMapping' && (
                    <>
                      <button className="btn sm" onClick={() => act(s, 'map')}>
                        Always fill this from {target(s.suggestedTarget)}
                      </button>
                      {remember}
                    </>
                  )}
                  {s.kind === 'mappingCorrection' && (
                    <>
                      <button className="btn sm" onClick={() => act(s, 'map')}>
                        Fill it from {target(s.suggestedTarget)} on this site
                      </button>
                      {remember}
                    </>
                  )}
                  {s.kind === 'formatting' && (
                    <button className="btn sm" onClick={() => act(s, 'format')}>
                      Write it like this on this site
                    </button>
                  )}
                  {(s.kind === 'selfId' || s.kind === 'missingValue') && (
                    <button className="btn sm" onClick={() => act(s, 'profile')}>
                      Save {quoted} to your profile
                    </button>
                  )}
                  {s.kind === 'profileUpdate' && (
                    <>
                      <button className="btn sm" onClick={() => act(s, 'profile')}>
                        Update your profile to {quoted}
                      </button>
                      <button className="btn sm" onClick={() => act(s, 'application')}>
                        Only for this job
                      </button>
                    </>
                  )}
                  {s.kind === 'applicationAnswer' && (
                    <>
                      <button className="btn sm" onClick={() => act(s, 'application')}>
                        Keep it with this job only
                      </button>
                      {remember}
                    </>
                  )}
                  <button className="btn ghost sm" onClick={() => dismiss(s)}>
                    Not now
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {fields && fields.length > 0 && (
        <div className="sticky-actions">
          <button className="btn primary" onClick={fill} disabled={busy || selected.length === 0}>
            Fill {selected.length} selected
          </button>
          {p.settings.learnFromCorrections && (
            <button className="btn" onClick={learn} disabled={busy}>
              Learn from my inputs
            </button>
          )}
        </div>
      )}
    </>
  );
}
