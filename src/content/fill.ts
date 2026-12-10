import { elementFor, isCombobox, standalone, visible, widgetOf } from './scan';
import { submits } from './entries';
import type { FillInstruction, FillResult } from './types';
import { stem } from '../core/recognition/text';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** How well a list option fits the wanted text; 0 means it does not. */
export function optionScore(option: string, wanted: string): number {
  const o = norm(option);
  const w = norm(wanted);
  if (!o || !w) return 0;
  if (o === w) return 100;
  if (stem(option) === stem(wanted)) return 90; // "Bachelor" fits "Bachelors"
  const wParts = wanted.split(',').map(norm).filter(Boolean);
  if (wParts.length > 1) {
    // A place ("Ottawa, ON, Canada"): the city must match exactly, then count the shared parts ("ON" fits "Ontario").
    const oParts = option.split(',').map(norm).filter(Boolean);
    if (oParts[0] !== wParts[0]) return 0;
    return 50 + wParts.slice(1).filter((p) => oParts.slice(1).some((q) => q === p || q.startsWith(p))).length;
  }
  if (o.startsWith(`${w} `)) return 80; // "Yes" fits "Yes, I will need sponsorship"
  if (w.startsWith(`${o} `)) return 60;
  if (w.length >= 4 && ` ${o} `.includes(` ${w} `)) return 40; // "Canada" fits "CA +1 Canada"
  return 0;
}

const bestOption = (opts: HTMLElement[], wanted: string) => {
  let best: HTMLElement | null = null;
  let top = 0;
  for (const o of opts) {
    const s = optionScore(o.textContent ?? '', wanted);
    if (s > top) [best, top] = [o, s]; // ties keep the list's own order
  }
  return best;
};

/** The field's open list: its options, whether a list is showing at all (it may be empty), and its text so far. */
function listFor(el: HTMLInputElement, doc: Document): { opts: HTMLElement[]; open: boolean; text: string } {
  const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
  const box = id ? doc.getElementById(id) : null;
  if (box) return { opts: [...box.querySelectorAll<HTMLElement>('[role="option"]')], open: true, text: box.textContent ?? '' };
  for (let p = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
    const opts = [...p.querySelectorAll<HTMLElement>('[role="option"]')];
    if (opts.length) return { opts, open: true, text: opts.map((o) => o.textContent).join('|') };
  }
  return { opts: [], open: el.getAttribute('aria-expanded') === 'true', text: '' };
}

/** The best option once the list shows one; null for a list without a match; undefined if no list appeared (free text). */
async function waitForOption(el: HTMLInputElement, wanted: string, doc: Document, timeoutMs: number): Promise<HTMLElement | null | undefined> {
  let seen = false;
  let last: string | undefined;
  let since = 0;
  for (const start = Date.now(); Date.now() - start < timeoutMs; await sleep(100)) {
    const { opts, open, text } = listFor(el, doc);
    const best = bestOption(opts, wanted);
    if (best) return best;
    if (!open) continue;
    seen = true;
    // Settled without a match; "Loading..." turning into results or "No options" counts as a change.
    if (text !== last) [last, since] = [text, Date.now()];
    else if (Date.now() - since > 1000) return null;
  }
  return seen ? null : undefined;
}

/** Type to filter the list, then click the option that fits: these fields ignore typed text that was not picked. Answers are tried in order. */
async function fillCombobox(el: HTMLInputElement, answers: string[], key: string, doc: Document, timeoutMs: number): Promise<FillResult> {
  let listed = false; // a search that finds nothing may show no list, so only no list at all means free text
  for (const wanted of answers) {
    const city = wanted.split(',')[0].trim();
    for (const term of city && city !== wanted ? [wanted, city] : [wanted]) {
      focusIn(el);
      // Some lists (Greenhouse's location search) only search after a key press, not on input alone.
      const ch = term.at(-1)!;
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
      setNativeValue(el, term);
      el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
      const opt = await waitForOption(el, wanted, doc, timeoutMs);
      if (opt !== undefined) listed = true;
      if (opt) {
        for (const type of ['mousedown', 'mouseup']) opt.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        opt.click();
        await sleep(50);
        focusOut(el);
        return { key, ok: true, value: opt.textContent?.trim() };
      }
    }
  }
  if (!listed) {
    setNativeValue(el, answers[0]); // a plain suggestion box: keep the full answer typed
    focusOut(el);
    return { key, ok: true };
  }
  setNativeValue(el, '');
  focusOut(el);
  return { key, ok: false, reason: `No option in the list matches ${answers.map((a) => `"${a}"`).join(' or ')}` };
}

// While the side panel has focus, the page gets no focus events, and Workday keeps a typed value only when its box loses focus.
const focusIn = (el: HTMLElement) => {
  el.focus();
  if (!el.ownerDocument.hasFocus()) for (const t of ['focus', 'focusin']) el.dispatchEvent(new FocusEvent(t, { bubbles: t === 'focusin' }));
};
const focusOut = (el: HTMLElement) => {
  el.blur();
  if (!el.ownerDocument.hasFocus()) for (const t of ['blur', 'focusout']) el.dispatchEvent(new FocusEvent(t, { bubbles: t === 'focusout' }));
};

// Frameworks like React track the native value setter, so set through the prototype and fire events.
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const press = (el: Element) => {
  for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
  (el as HTMLElement).click();
};

/** A key press sites can read: Chrome drops keyCode from a script's event options, so it is set on the event itself. */
const key = (el: Element, k: 'Enter' | 'Escape') => {
  const code = k === 'Enter' ? 13 : 27;
  for (const type of ['keydown', 'keypress', 'keyup']) {
    const e = new KeyboardEvent(type, { key: k, code: k, bubbles: true, cancelable: true });
    for (const p of ['keyCode', 'which', 'charCode']) Object.defineProperty(e, p, { get: () => (p === 'charCode' && type !== 'keypress' ? 0 : code) });
    el.dispatchEvent(e);
  }
};

const chosen = (o: HTMLElement) => !o.isConnected || !visible(o) || o.getAttribute('aria-selected') === 'true' || !!o.querySelector('input:checked');

/** A search prompt that takes one item at a time (Workday skills, school): type it, Enter to search, Enter to confirm the match (else click it), then the next. */
async function fillTokens(el: HTMLInputElement, items: string[], k: string, doc: Document, timeoutMs: number): Promise<FillResult> {
  const added: string[] = [];
  for (const item of items) {
    // Only options drawn after this search are results: Workday draws chosen items (a School, earlier skills) as options too.
    const before = new Set(doc.querySelectorAll('[role="option"]'));
    focusIn(el);
    setNativeValue(el, item);
    key(el, 'Enter');
    let picked: HTMLElement | null = null;
    let listed = false;
    for (const start = Date.now(); !picked && Date.now() - start < Math.min(timeoutMs, 2000); await sleep(100)) {
      const { opts } = listFor(el, doc);
      const fresh = opts.filter((o) => !before.has(o));
      const shown = (fresh.length ? fresh : [...doc.querySelectorAll<HTMLElement>('[role="option"]')].filter((o) => visible(o) && !before.has(o)));
      listed ||= shown.length > 0;
      const best = bestOption(shown, item);
      if (best && optionScore(best.textContent ?? '', item) >= 80) picked = best;
    }
    if (!picked && !listed) {
      // Results we cannot read (Workday draws them without option roles): a second Enter confirms the top one.
      focusIn(el);
      key(el, 'Enter');
      added.push(item);
      await sleep(400);
    } else if (picked) {
      // Highlight the match, confirm it with Enter; click only if that did not take.
      picked.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      focusIn(el);
      key(el, 'Enter');
      await sleep(300);
      if (!chosen(picked)) press(picked);
      added.push(item);
      await sleep(200);
    } else {
      setNativeValue(el, '');
      key(el, 'Escape');
    }
  }
  focusOut(el);
  if (!added.length) return { key: k, ok: false, reason: `Not found in its list: ${items.join(', ')}` };
  return { key: k, ok: true, value: added.length < items.length ? `${added.join(', ')} (${items.length - added.length} not in its list)` : added.join(', ') };
}

/** A <select> behind a site's widget: open the widget, then search its list or pick from it. */
async function fillWidget(widget: HTMLElement, answers: string[], key: string, doc: Document, timeoutMs: number): Promise<FillResult> {
  press(widget);
  await sleep(150);
  const area = widget.parentElement ?? doc.body;
  const active = doc.activeElement;
  const search = [active, ...area.querySelectorAll('input')].find((i): i is HTMLInputElement => i instanceof HTMLInputElement && !i.readOnly && visible(i));
  if (search) return { ...(await fillCombobox(search, answers, key, doc, timeoutMs)), key };
  for (const start = Date.now(); Date.now() - start < timeoutMs; await sleep(100)) {
    // The list the widget names (often drawn elsewhere in the page), else options beside it.
    const list = doc.getElementById(widget.getAttribute('aria-controls') ?? widget.getAttribute('aria-owns') ?? '') ?? area;
    let opts = [...list.querySelectorAll<HTMLElement>('[role="option"]')].filter(visible);
    if (!opts.length) opts = [...doc.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')].filter(visible); // drawn in a popup elsewhere (Workday)
    const opt = answers.map((a) => bestOption(opts, a)).find(Boolean);
    if (opt) {
      press(opt);
      return { key, ok: true, value: opt.textContent?.trim() };
    }
  }
  press(widget); // close it again
  return { key, ok: false, reason: `No option in the list matches ${answers.map((a) => `"${a}"`).join(' or ')}` };
}

/** No ancestor is display:none. (visible() counts every file input as visible, since sites hide them behind styled buttons.) */
const rendered = (el: Element) => {
  for (let n: Element | null = el; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false;
  return true;
};

/** Clicks the field's own "Attach resume" / "Upload" toggle, the only kind of link filling may click. Never a submit button. */
function revealUpload(el: HTMLInputElement) {
  let group: Element | null = el.parentElement;
  for (let i = 0; group && i < 5; i++, group = group.parentElement) {
    const toggle = [...group.querySelectorAll<HTMLElement>('a, button, [role="button"]')].find(
      (b) => rendered(b) && !submits(b) && /^(attach|upload|choose|select|add)\b/i.test((b.textContent ?? '').trim()),
    );
    if (toggle) return toggle.click();
  }
}

const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function fillOne(ins: FillInstruction, doc: Document, timeoutMs: number): Promise<FillResult> {
  const el = elementFor(ins.key, doc);
  if (!el) return { key: ins.key, ok: false, reason: 'Field is no longer on the page' };
  if (el instanceof HTMLInputElement && el.type === 'password') return { key: ins.key, ok: false, reason: 'Password fields are never filled' };
  for (const start = Date.now(); (el as HTMLInputElement).disabled && Date.now() - start < timeoutMs; ) await sleep(100);
  if ((el as HTMLInputElement).disabled) return { key: ins.key, ok: false, reason: 'Field is still locked: it may need another answer first' };
  // A dropdown without search (Ant Design, showSearch off) keeps its input read-only: open it and click the option.
  if (el instanceof HTMLInputElement && Array.isArray(ins.value) && !['checkbox', 'radio', 'file'].includes(el.type)) return fillTokens(el, ins.value, ins.key, doc, timeoutMs);
  // A search prompt without combobox roles (Workday's School, Field of Study): typing alone is not an answer.
  if (el instanceof HTMLInputElement && (el.getAttribute('data-uxi-widget-type') === 'selectinput' || el.getAttribute('aria-haspopup') === 'listbox') && !isCombobox(el))
    return fillTokens(el, [String(ins.value), ...(ins.alternatives ?? [])].slice(0, 1), ins.key, doc, timeoutMs);
  if (el instanceof HTMLInputElement && el.readOnly && el.getAttribute('role') === 'combobox') return fillWidget(el, [String(ins.value), ...(ins.alternatives ?? [])], ins.key, doc, timeoutMs);
  if (isCombobox(el)) return fillCombobox(el, [String(ins.value), ...(ins.alternatives ?? [])], ins.key, doc, timeoutMs);
  const widget = el instanceof HTMLSelectElement && !visible(el) ? widgetOf(el) : standalone(el) ? el : null;
  if (widget) return fillWidget(widget, [String(ins.value), ...(ins.alternatives ?? [])], ins.key, doc, timeoutMs);

  if (el instanceof HTMLSelectElement) {
    const wanted = Array.isArray(ins.value) ? ins.value : [String(ins.value)];
    if (el.multiple) {
      for (const o of el.options) o.selected = wanted.includes(o.value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      if (![...el.options].some((o) => o.value === wanted[0])) return { key: ins.key, ok: false, reason: 'Option not available' };
      setNativeValue(el, wanted[0]);
    }
    return { key: ins.key, ok: true };
  }

  if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
    // Group values are the scan keys of the options to tick; a lone checkbox takes a boolean.
    if (typeof ins.value === 'boolean') {
      if (el.checked !== ins.value) el.click();
      return { key: ins.key, ok: true };
    }
    const keys = Array.isArray(ins.value) ? ins.value : [ins.value];
    for (const k of keys) {
      const opt = elementFor(k, doc) as HTMLInputElement | null;
      if (!opt) return { key: ins.key, ok: false, reason: 'Option not available' };
      if (!opt.checked) opt.click();
    }
    return { key: ins.key, ok: true };
  }

  if (el instanceof HTMLInputElement && el.type === 'file') {
    if (!ins.file) return { key: ins.key, ok: false, reason: 'No file' };
    // JazzHR hides the upload's whole area until "Attach resume" is clicked. An input hidden on its own sits behind a button that opens the file picker: never click that.
    if (el.parentElement && !rendered(el.parentElement)) revealUpload(el);
    const dt = new DataTransfer();
    dt.items.add(new File([fromB64(ins.file.data)], ins.file.name, { type: ins.file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { key: ins.key, ok: true };
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    focusIn(el);
    setNativeValue(el, String(ins.value));
    focusOut(el);
    return { key: ins.key, ok: true };
  }
  return { key: ins.key, ok: false, reason: 'Unsupported control' };
}

/**
 * Write approved values, one field at a time (a dropdown's list must close before the next opens).
 * Never submits, never clicks buttons (only options in a field's own list, and a hidden upload's own "Attach" toggle), never touches password fields.
 */
export async function fill(instructions: FillInstruction[], doc: Document = document, timeoutMs = 4000): Promise<FillResult[]> {
  // Files go last: some sites (iCIMS) submit and reload the page to parse a resume the moment it is attached.
  const isFile = (i: FillInstruction) => (elementFor(i.key, doc) as HTMLInputElement | null)?.type === 'file';
  const done = new Map<string, FillResult>();
  for (const ins of [...instructions.filter((i) => !isFile(i)), ...instructions.filter(isFile)]) {
    try {
      done.set(ins.key, await fillOne(ins, doc, timeoutMs));
    } catch (e) {
      done.set(ins.key, { key: ins.key, ok: false, reason: String((e as Error).message) });
    }
  }
  return instructions.map((i) => done.get(i.key)!);
}

/** Scroll to and briefly outline a field, for "show me" in the review list. */
export function reveal(key: string, doc: Document = document) {
  const el = elementFor(key, doc);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const prev = el.style.outline;
  el.style.outline = '3px solid #2d5a3d';
  setTimeout(() => (el.style.outline = prev), 1600);
  return true;
}
