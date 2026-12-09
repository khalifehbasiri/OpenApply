import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ScannedField } from '../content/types';
import { findApplication, intentOf, upsertApplication } from '../core/applications';
import { resolveAll, type FillRow, type RowStatus } from '../core/autofill/resolve';
import { loadBody } from '../core/documents/documents';
import { addFormatRule, addMapping, classifyEdits, displayValue, fromDisplay, type EditSuggestion } from '../core/learning/learn';
import { newId, now, records } from '../core/profile/model';
import { salaryLabel } from '../core/job/insights';
import { recognize } from '../core/recognition/recognize';
import { getField, getSection } from '../core/registry/fields';
import { mergeProposals, propose } from '../core/sync/proposals';
import { EmptyState, cx, useToast } from '../ui/components';
import { DocumentViewer } from '../ui/DocumentViewer';
import type { DocumentMeta } from '../core/documents/documents';
import { usePanel } from './context';
import { MappingPicker, type Scope } from './MappingPicker';
import { fillTab, revealField, scanTab } from './page';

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
    (fs: ScannedField[]) =>
      resolveAll(
        fs,
        fs.map((f) => recognize(f, { kb: p.kb.data, host: p.host, custom: custom ?? [] })),
        { profile: p.profile.data, settings: p.settings, job: p.jobContext, kb: p.kb.data, docs: p.docs, answers: p.answers.data },
      ),
    [custom, p.kb.data, p.host, p.profile.data, p.settings, p.jobContext, p.docs, p.answers.data],
  );
  const rows = useMemo(() => (fields ? resolveRows(fields) : []), [fields, resolveRows]);
  const { setQuestions } = p;
  useEffect(() => setQuestions(rows.filter((r) => r.status === 'openEnded').map((r) => ({ key: r.field.key, frameId: r.field.frameId ?? 0, text: r.field.label }))), [rows, setQuestions]);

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

  const scan = () =>
    run(async () => {
      if (!tabId) return;
      setFields(await scanTab(tabId));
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
      const fs = await scanTab(tabId);
      setFields(fs);
      setOverrides({});
      setFilled(new Map());
      setFailures({});
      setSuggestions(null);
      const all = resolveRows(fs);
      const ready = all.filter((r) => r.selected && r.instruction);
      if (ready.length) await fillRows(ready, all);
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

  const act = async (s: EditSuggestion, kind: 'format' | 'map' | 'propose' | 'application' | 'answer') => {
    const job = p.job ? { ...p.job, salary: salaryLabel(p.job.salary), country: p.jobCountry || p.job.countries[0] } : { url: p.tab?.url ?? '', title: p.tab?.title, description: '', company: undefined, location: undefined };
    if (kind === 'format') await p.kb.save(addFormatRule(p.kb.data, p.host, s.fieldId!, s.after));
    if (kind === 'map') await p.kb.save(addMapping(p.kb.data, s.field, s.suggestedTarget!, p.host, s.kind === 'mappingCorrection' ? 'site' : 'everywhere', p.profile.data));
    if (kind === 'propose') {
      const def = getField(s.fieldId!)!;
      const occurrence = rows.filter((r) => r.match.target === s.fieldId).findIndex((r) => r.field.key === s.key);
      const recordId = getSection(def.section)?.list ? records(p.profile.data, def.section)[Math.max(0, occurrence)]?.id : undefined;
      const prop = propose(p.profile.data, { path: def.id, recordId, proposed: fromDisplay(def, s.after) ?? s.after, source: { type: 'application', url: p.tab?.url }, scope: 'global' });
      if (!prop) return toast('Nothing to update for this field', true);
      await p.proposals.save(mergeProposals(p.proposals.data, [prop]));
      toast('Added to profile updates. Review it in the dashboard.');
    }
    if (kind === 'application') {
      const existing = findApplication(p.applications.data, job.url);
      const answers = [...(existing?.answers ?? []), { question: fieldName(s.field), answer: s.after, fieldId: s.fieldId, at: now() }];
      await p.applications.save(upsertApplication(p.applications.data, job, { answers }));
      toast('Saved with this application');
    }
    if (kind === 'answer') {
      await p.answers.save([...p.answers.data, { id: newId('ans'), question: fieldName(s.field), answer: s.after, intent: intentOf(s.field.label), scope: { type: 'general' }, createdAt: now() }]);
      toast('Saved as a reusable answer');
    }
    dismiss(s);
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
          <h3>What OpenApply learned from your edits</h3>
          {suggestions.length === 0 && <p className="small muted">No edits to learn from. Change a field on the page, then try again.</p>}
          {suggestions.map((s) => (
            <div key={s.key} className="callout stack sm">
              <div className="small">
                <strong>{fieldName(s.field)}</strong>: {s.before ? <><s className="faint">{s.before}</s> → </> : null}
                {s.after}
              </div>
              <div className="small muted">{s.explanation}</div>
              <div className="row wrap">
                {s.kind === 'formatting' && /\d/.test(s.after) && (
                  <button className="btn sm" onClick={() => act(s, 'format')}>
                    Remember format on this site
                  </button>
                )}
                {s.suggestedTarget && (
                  <button className="btn sm" onClick={() => act(s, 'map')}>
                    Map to {getField(s.suggestedTarget)?.label}
                  </button>
                )}
                {s.kind === 'missingMapping' && !s.suggestedTarget && (
                  <button className="btn sm" onClick={() => setMapping(s.key)}>
                    Map field
                  </button>
                )}
                {(s.kind === 'profileUpdate' || s.kind === 'missingValue') && p.settings.suggestProfileUpdates && (
                  <button className="btn sm" onClick={() => act(s, 'propose')}>
                    Propose profile update
                  </button>
                )}
                {(s.kind === 'applicationAnswer' || s.kind === 'openEnded' || s.kind === 'profileUpdate') && (
                  <button className="btn sm" onClick={() => act(s, 'application')}>
                    Save with this application
                  </button>
                )}
                {s.kind === 'openEnded' && (
                  <button className="btn sm" onClick={() => act(s, 'answer')}>
                    Save as reusable answer
                  </button>
                )}
                <button className="btn ghost sm" onClick={() => dismiss(s)}>
                  Dismiss
                </button>
              </div>
            </div>
          ))}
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
