import type { FieldKind, ScannedField, ScannedOption } from './types';

const KEY_ATTR = 'data-openapply-key';
const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'search', 'range', 'color']);

const clean = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

export function visible(el: Element) {
  if ((el as HTMLInputElement).type === 'file') return !el.closest('[inert]'); // upload inputs are often hidden behind a styled button
  if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  const r = el.getBoundingClientRect();
  if (r.right < 0 || r.bottom < 0) return false; // off-screen honeypots
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  for (let n: Element | null = el; n; n = n.parentElement) {
    const st = getComputedStyle(n);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
  }
  return true;
}

const NOT_TEXT = 'input, select, textarea, script, style, option';

/** Rendered text only: upload widgets keep status lines like "Analyzing resume..." hidden in their label. */
function textOf(el: Element | null): string {
  if (!el) return '';
  // A label referenced by id may itself be hidden; then all of its text counts.
  const onlyShown = typeof el.checkVisibility === 'function' && el.checkVisibility({ visibilityProperty: true });
  let out = '';
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out += c.textContent;
      else if (c instanceof Element && !c.matches(NOT_TEXT) && (!onlyShown || c.checkVisibility({ visibilityProperty: true }))) {
        walk(c);
        out += ' ';
      }
    }
  };
  walk(el);
  return clean(out);
}

/** A searchable dropdown (react-select and the like): typing filters a list, and only a picked option counts. */
export const isCombobox = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox' && /^(list|both)$/.test(el.getAttribute('aria-autocomplete') ?? '');

/** The widget a site draws over a hidden <select> (iCIMS, Select2): a visible combobox right after it. */
export function widgetOf(el: Element): HTMLElement | null {
  if (!(el instanceof HTMLSelectElement) || el.multiple) return null;
  const next = el.nextElementSibling;
  const w = next?.matches('[role="combobox"]') ? next : next?.querySelector('[role="combobox"]');
  return w instanceof HTMLElement && !(w instanceof HTMLInputElement) && visible(w) ? w : null;
}

/** The option shown as chosen beside a combobox's (empty) input. */
const chosenOption = (el: HTMLInputElement) => clean(el.closest('[class*="control"]')?.querySelector('[class*="single-value"], [class*="singleValue"]')?.textContent);

function labelFor(el: HTMLElement): string {
  const byIds = (ids: string | null) =>
    clean(
      (ids ?? '')
        .split(/\s+/)
        .map((id) => (id ? textOf(el.ownerDocument.getElementById(id)) : ''))
        .join(' '),
    );
  const id = el.getAttribute('id');
  const forLabel = id ? [...el.ownerDocument.querySelectorAll('label')].find((l) => l.htmlFor === id) ?? null : null;
  return (
    byIds(el.getAttribute('aria-labelledby')) ||
    textOf(forLabel) ||
    textOf(el.closest('label')) ||
    clean(el.getAttribute('aria-label')) ||
    clean(el.getAttribute('title')) ||
    nearbyText(el)
  );
}

/** Text immediately before the control, for forms that skip <label>. */
function nearbyText(el: HTMLElement): string {
  let node: Element | null = el;
  for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
    let prev = node.previousElementSibling;
    while (prev && !clean(prev.textContent)) prev = prev.previousElementSibling;
    if (prev && !prev.querySelector('input, select, textarea')) return textOf(prev).slice(0, 200);
  }
  return '';
}

function groupLabel(el: HTMLElement): string {
  const group = el.closest('fieldset, [role="radiogroup"], [role="group"]');
  if (!group) return nearbyText(el.closest('label') ?? el) || labelFor(el);
  const legend = group.querySelector(':scope > legend');
  return textOf(legend) || clean(group.getAttribute('aria-label')) || clean(group.getAttribute('aria-labelledby') ? textOf(el.ownerDocument.getElementById(group.getAttribute('aria-labelledby')!)) : '') || nearbyText(group as HTMLElement);
}

function contextOf(el: HTMLElement): string {
  const parts: string[] = [];
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 10 && parts.length < 2; depth++, node = node.parentElement) {
    const heading = node.querySelector(':scope > legend, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > [role="heading"]');
    if (heading && !heading.contains(el)) parts.push(textOf(heading));
  }
  return parts.join(' | ').slice(0, 200);
}

/** The box's character limit: maxlength, else a hint in its description, placeholder or the counter right after it. */
function limitOf(el: HTMLElement): number | undefined {
  const max = (el as HTMLInputElement).maxLength;
  if (max > 0 && max < 100000) return max;
  const doc = el.ownerDocument;
  const described = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => (id ? textOf(doc.getElementById(id)) : ''));
  const after = [el.nextElementSibling, el.parentElement?.nextElementSibling].map((n) => (n && !n.querySelector('input, select, textarea') ? textOf(n) : ''));
  for (const t of [...described, clean(el.getAttribute('placeholder')), ...after]) {
    const m =
      t.match(/(?:max(?:imum)?|up to|limit(?:ed)? to|no more than|at most)\s*:?\s*(\d[\d,]{1,5})\s*(?:characters|chars)\b/i) ?? // "Max 500 characters"
      t.match(/\b(\d[\d,]{1,5})\s*(?:characters?|chars)\s*(?:max(?:imum)?|limit|or less|or fewer)\b/i) ?? // "500 characters max"
      t.match(/^\s*\d{1,5}\s*\/\s*(\d[\d,]{1,5})(?:\s*(?:characters|chars))?\s*$/i); // a "0/500" counter
    if (m) return Number(m[1].replace(/,/g, ''));
  }
  return undefined;
}

function kindOf(el: HTMLElement): FieldKind | null {
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (el instanceof HTMLSelectElement) return el.multiple ? 'multiselect' : 'select';
  if (!(el instanceof HTMLInputElement)) return null;
  const t = el.type.toLowerCase();
  if (SKIP_TYPES.has(t)) return null;
  if (['email', 'tel', 'url', 'number', 'date', 'month', 'radio', 'checkbox', 'file', 'password'].includes(t)) return t as FieldKind;
  return 'text';
}

let counter = 0;
const keyOf = (el: Element) => el.getAttribute(KEY_ATTR) ?? (el.setAttribute(KEY_ATTR, `oa${++counter}`), el.getAttribute(KEY_ATTR)!);

const base = (el: HTMLElement) => ({
  name: clean([el.getAttribute('name'), el.getAttribute('id')].filter(Boolean).join(' ')),
  placeholder: clean(el.getAttribute('placeholder')),
  autocomplete: clean(el.getAttribute('autocomplete')),
  context: contextOf(el),
  required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
  maxLength: limitOf(el),
});

/** Describe every visible, enabled form control in this document. */
export function scan(doc: Document = document): ScannedField[] {
  const fields: ScannedField[] = [];
  const groups = new Map<string, HTMLInputElement[]>();
  const els = [...doc.querySelectorAll<HTMLElement>('input, select, textarea')].filter((el) => !(el as HTMLInputElement).disabled && !(el as HTMLInputElement).readOnly && (visible(el) || widgetOf(el)));

  for (const el of els) {
    const kind = kindOf(el);
    if (!kind) continue;
    if ((kind === 'radio' || kind === 'checkbox') && (el as HTMLInputElement).name) {
      const g = `${kind}:${(el as HTMLInputElement).name}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(el as HTMLInputElement);
      if (groups.get(g)!.length > 1) continue; // emitted once, below
    }
    const widget = kind === 'select' && !visible(el) ? widgetOf(el) : null;
    if (widget) {
      // Its list often loads as you search, so it is filled like a searchable dropdown: by the option's text.
      const s = el as HTMLSelectElement;
      fields.push({ key: keyOf(el), kind: 'text', label: labelFor(el), ...base(el), required: base(el).required || widget.getAttribute('aria-required') === 'true', options: [], value: s.value && s.value !== '-1' ? clean(s.selectedOptions[0]?.textContent) : '' });
    } else if (kind === 'select' || kind === 'multiselect') {
      const s = el as HTMLSelectElement;
      const options: ScannedOption[] = [...s.options].filter((o) => !o.disabled).map((o) => ({ value: o.value, label: clean(o.textContent) }));
      fields.push({ key: keyOf(el), kind, label: labelFor(el), ...base(el), options, value: kind === 'multiselect' ? [...s.selectedOptions].map((o) => o.value) : s.value });
    } else {
      fields.push({ key: keyOf(el), kind, label: labelFor(el), ...base(el), options: [], value: kind === 'file' || kind === 'password' ? '' : kind === 'checkbox' ? ((el as HTMLInputElement).checked ? 'true' : '') : (el as HTMLInputElement).value || (isCombobox(el) ? chosenOption(el) : '') });
    }
  }

  // Radio groups and named checkbox groups become one field with options.
  for (const [g, members] of groups) {
    const kind = g.startsWith('radio') ? 'radio' : members.length > 1 ? 'checkboxGroup' : 'checkbox';
    if (kind === 'checkbox') {
      const f = fields.find((x) => x.key === keyOf(members[0]))!;
      f.value = members[0].checked ? 'true' : '';
      continue;
    }
    const f = fields.find((x) => x.key === keyOf(members[0]))!;
    f.kind = kind;
    f.label = groupLabel(members[0]);
    f.options = members.map((m) => ({ value: keyOf(m), label: labelFor(m) || m.value }));
    f.value = kind === 'radio' ? (members.find((m) => m.checked) ? keyOf(members.find((m) => m.checked)!) : '') : members.filter((m) => m.checked).map(keyOf);
  }
  return fields;
}

// Keys are generated by keyOf ("oa" + digits); anything else is rejected rather than escaped.
export const elementFor = (key: string, doc: Document = document) => (/^oa\d+$/.test(key) ? doc.querySelector<HTMLElement>(`[${KEY_ATTR}="${key}"]`) : null);
