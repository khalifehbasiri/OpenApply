import { elementFor } from './scan';
import type { FillInstruction, FillResult } from './types';

// Frameworks like React track the native value setter, so set through the prototype and fire events.
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function fillOne(ins: FillInstruction, doc: Document): FillResult {
  const el = elementFor(ins.key, doc);
  if (!el) return { key: ins.key, ok: false, reason: 'Field is no longer on the page' };
  if (el instanceof HTMLInputElement && el.type === 'password') return { key: ins.key, ok: false, reason: 'Password fields are never filled' };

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
    const dt = new DataTransfer();
    dt.items.add(new File([fromB64(ins.file.data)], ins.file.name, { type: ins.file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { key: ins.key, ok: true };
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.focus();
    setNativeValue(el, String(ins.value));
    el.blur();
    return { key: ins.key, ok: true };
  }
  return { key: ins.key, ok: false, reason: 'Unsupported control' };
}

/** Write approved values. Never submits, never clicks buttons, never touches password fields. */
export function fill(instructions: FillInstruction[], doc: Document = document): FillResult[] {
  return instructions.map((ins) => {
    try {
      return fillOne(ins, doc);
    } catch (e) {
      return { key: ins.key, ok: false, reason: String((e as Error).message) };
    }
  });
}

/** Scroll to and briefly outline a field, for "show me" in the review list. */
export function reveal(key: string, doc: Document = document) {
  const el = elementFor(key, doc);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const prev = el.style.outline;
  el.style.outline = '3px solid #b03a22';
  setTimeout(() => (el.style.outline = prev), 1600);
  return true;
}
