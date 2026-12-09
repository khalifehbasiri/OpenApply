import { createContext, useCallback, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { COUNTRIES, CURRENCIES, TIMEZONES } from '../core/registry/countries';
import type { FieldDef } from '../core/registry/fields';
import { asBullets } from '../core/profile/model';
import type { Value } from '../core/profile/types';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden>
        O
      </span>
      OpenApply
    </span>
  );
}

export function Switch({ checked, onChange, label, help }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; help?: ReactNode }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden />
      <span className="stack sm" style={{ gap: 0 }}>
        <span style={{ fontWeight: 550 }}>{label}</span>
        {help && <span className="small faint">{help}</span>}
      </span>
    </label>
  );
}

export function TagInput({ value, onChange, placeholder, id }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; id?: string }) {
  const [draft, setDraft] = useState('');
  const commit = (text: string) => {
    const items = text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const i of items) if (!next.some((x) => x.toLowerCase() === i.toLowerCase())) next.push(i);
    if (next.length !== value.length) onChange(next);
    setDraft('');
  };
  return (
    <div className="tag-input">
      {value.map((t) => (
        <span className="chip" key={t}>
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>
            ×
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        placeholder={value.length ? '' : (placeholder ?? 'Type and press Enter')}
        onChange={(e) => (e.target.value.includes(',') ? commit(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(draft);
          } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && commit(draft)}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text');
          if (/[,\n]/.test(text)) {
            e.preventDefault();
            commit(text);
          }
        }}
      />
    </div>
  );
}

/** A job description as separate bullet points, the way application forms list them. */
function BulletsInput({ id, value, onChange }: { id: string; value: Value; onChange: (v: string[]) => void }) {
  const items = Array.isArray(value) ? value.map(String) : asBullets(value);
  return (
    <div className="bullets" role="group" aria-labelledby={`${id}-label`}>
      {items.map((b, i) => (
        <div key={i} className="bullet-row">
          <span aria-hidden className="bullet-dot">
            •
          </span>
          <textarea
            className="input"
            rows={Math.max(1, Math.ceil(b.length / 95))}
            value={b}
            aria-label={`Bullet point ${i + 1}`}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))}
          />
          <button type="button" className="btn ghost icon" aria-label={`Remove bullet point ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className="btn sm add-bullet" onClick={() => onChange([...items, ''])}>
        + Add bullet point
      </button>
    </div>
  );
}

const WIDE = ['longtext', 'list', 'multi', 'bullets'];
export const isWide = (f: FieldDef) => WIDE.includes(f.type);

const TRISTATE = [
  ['', '—'],
  ['YES', 'Yes'],
  ['NO', 'No'],
  ['UNKNOWN', 'Not sure'],
];

/** Renders any registry field. `flag` marks it red with a note, for values the user should check. */
export function FieldInput({ field, value, onChange, error, flag }: { field: FieldDef; value: Value; onChange: (v: Value) => void; error?: string; flag?: ReactNode }) {
  const id = useId();
  const listId = `${id}-list`;
  const str = value == null ? '' : String(value);
  const common = { id, 'aria-invalid': !!error || undefined, 'aria-describedby': field.help || error ? `${id}-hint` : undefined };
  let control: ReactNode;
  switch (field.type) {
    case 'longtext':
      control = <textarea className="input" {...common} value={str} onChange={(e) => onChange(e.target.value)} rows={4} />;
      break;
    case 'boolean':
      return <Switch checked={!!value} onChange={onChange} label={field.label} help={field.help} />;
    case 'tristate':
      control = (
        <select className="input" {...common} value={str} onChange={(e) => onChange(e.target.value || null)}>
          {TRISTATE.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      );
      break;
    case 'country':
    case 'currency':
    case 'timezone': {
      const opts = field.type === 'country' ? COUNTRIES.map((c) => [c.code, c.name]) : (field.type === 'currency' ? CURRENCIES : TIMEZONES).map((x) => [x, x]);
      control = (
        <select className="input" {...common} value={str} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {opts.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      );
      break;
    }
    case 'multi': {
      const sel = Array.isArray(value) ? value : [];
      control = (
        <div className="chips" role="group" aria-labelledby={`${id}-label`}>
          {field.options!.map((o) => (
            <button
              type="button"
              key={o}
              className={cx('chip selectable', sel.includes(o) && 'on')}
              aria-pressed={sel.includes(o)}
              onClick={() => onChange(sel.includes(o) ? sel.filter((x) => x !== o) : [...sel, o])}
            >
              {o}
            </button>
          ))}
        </div>
      );
      break;
    }
    case 'bullets':
      control = <BulletsInput id={id} value={value} onChange={onChange} />;
      break;
    case 'list':
      control = <TagInput id={id} value={Array.isArray(value) ? value : []} onChange={onChange} />;
      break;
    case 'enum':
      control = (
        <>
          <input className="input" {...common} list={listId} value={str} onChange={(e) => onChange(e.target.value)} placeholder="Choose or type" />
          <datalist id={listId}>
            {field.options!.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </>
      );
      break;
    default: {
      const type = { email: 'email', phone: 'tel', url: 'url', month: 'month', date: 'date', number: 'number' }[field.type as string] ?? 'text';
      control = (
        <input
          className="input"
          {...common}
          type={type}
          value={str}
          onChange={(e) => onChange(field.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
        />
      );
    }
  }
  return (
    <div className={cx('field', isWide(field) && 'span-all', !!flag && 'flagged')}>
      <label htmlFor={id} id={`${id}-label`}>
        {field.label}
      </label>
      {control}
      {(error || field.help) && (
        <span id={`${id}-hint`} className={error ? 'error' : 'help'}>
          {error ?? field.help}
        </span>
      )}
      {flag && (
        <div className="flag-note" role="note">
          {flag}
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p className="small">{children}</p>}
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

// --- Toasts ---
type Toast = { id: number; text: string; error?: boolean };
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

// --- Confirm dialog (native <dialog>: focus trap and Escape for free) ---
type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function AppProviders({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((text: string, error?: boolean) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const dialog = useRef<HTMLDialogElement>(null);
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((o: ConfirmOpts) => {
    setOpts(o);
    setTimeout(() => dialog.current?.showModal());
    return new Promise<boolean>((res) => (resolver.current = res));
  }, []);
  const close = (v: boolean) => {
    dialog.current?.close();
    resolver.current(v);
  };

  return (
    <ToastCtx.Provider value={toast}>
      <ConfirmCtx.Provider value={confirm}>
        {children}
        <dialog className="dialog" ref={dialog} onCancel={() => resolver.current(false)} aria-labelledby="confirm-title">
          {opts && (
            <>
              <div className="dialog-body stack sm">
                <h2 id="confirm-title">{opts.title}</h2>
                {opts.body && <div className="muted">{opts.body}</div>}
              </div>
              <div className="dialog-foot">
                <button className="btn" onClick={() => close(false)}>
                  Cancel
                </button>
                <button className={cx('btn', opts.danger ? 'danger' : 'primary')} onClick={() => close(true)} autoFocus>
                  {opts.confirm ?? 'Confirm'}
                </button>
              </div>
            </>
          )}
        </dialog>
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={cx('toast', t.error && 'error')}>
              {t.text}
            </div>
          ))}
        </div>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

/** Download a string or blob as a file (exports, backups, documents). */
export function download(name: string, data: string | Blob, type = 'application/json') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
