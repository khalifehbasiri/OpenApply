// Shows OpenApply in the page: the panel docked on the right, and the editor centered like a
// modal. Both are extension pages in cross-origin iframes, so the page can neither read nor script
// them. Each host lives in a closed shadow root only to keep page CSS from restyling it.

let current: (() => void) | null = null;

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; }
.backdrop { position: absolute; inset: 0; background: rgba(12, 15, 20, 0.55); }
iframe { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(1080px, 94vw); height: min(760px, 90vh);
  border: 0; border-radius: 16px; box-shadow: 0 24px 80px rgba(0, 0, 0, 0.35); background: transparent; color-scheme: normal; }`;

/** Resolves true once the editor reports it rendered, false if it never does (the panel then opens a window). */
export function openEditor(url: string, timeoutMs = 6000): Promise<boolean> {
  current?.();
  const host = document.createElement('openapply-editor');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';
  const frame = document.createElement('iframe');
  frame.title = 'OpenApply: your autofill information';
  frame.allow = 'clipboard-write'; // the Prompt Builder's Copy button
  frame.src = url;
  root.append(style, backdrop, frame);

  return new Promise((resolve) => {
    const close = () => {
      removeEventListener('message', onMessage);
      removeEventListener('keydown', onKey, true);
      host.remove();
      if (current === close) current = null;
      clearTimeout(timer);
      resolve(false);
    };
    // Unsaved changes live in the editor, so the page side only asks it to close.
    const ask = () => frame.contentWindow?.postMessage({ openapply: 'requestClose' }, new URL(frame.src).origin);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.openapply === 'ready') {
        clearTimeout(timer);
        frame.focus();
        resolve(true);
      }
      if (e.data?.openapply === 'close') close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), ask());
    const timer = setTimeout(close, timeoutMs);
    backdrop.addEventListener('click', ask);
    addEventListener('message', onMessage);
    addEventListener('keydown', onKey, true);
    current = close;
    document.documentElement.append(host);
  });
}

const PANEL_CSS = `
:host { all: initial; position: fixed; top: 0; right: 0; bottom: 0; z-index: 2147483647; }
iframe { display: block; width: min(400px, 100vw); height: 100%; border: 0; border-left: 1px solid rgba(0, 0, 0, 0.1); box-shadow: -10px 0 36px rgba(0, 0, 0, 0.16);
  background: transparent; color-scheme: normal; opacity: 0; transform: translateX(24px); pointer-events: none; transition: opacity 0.15s, transform 0.15s; }
iframe.ready { opacity: 1; transform: none; pointer-events: auto; }
@media (prefers-reduced-motion: reduce) { iframe { transition: none; } }`;

// Narrows the page so the panel sits beside it, not over it. On narrow windows the panel overlaps instead.
// shortcut: the page's own position:fixed bars still span the full width, fix per site if one matters.
// A width, not a margin: some pages (Dayforce) stay full width under a margin.
const PUSH_CSS = `@media (min-width: 800px) { html { width: calc(100% - 400px) !important; min-width: 0 !important; } }`;

let closePanel: (() => void) | null = null;

/** Docks the panel on the right of the page, or closes it if it is open. Resolves false if it never loads. */
export function togglePanel(url: string, timeoutMs = 6000): Promise<boolean> {
  if (closePanel) {
    closePanel();
    return Promise.resolve(true);
  }
  const host = document.createElement('openapply-panel');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = PANEL_CSS;
  const frame = document.createElement('iframe');
  frame.title = 'OpenApply';
  frame.allow = 'clipboard-write'; // the Prompt Builder's Copy button
  frame.src = url;
  root.append(style, frame);
  const push = document.createElement('style');
  push.textContent = PUSH_CSS;

  return new Promise((resolve) => {
    const close = () => {
      removeEventListener('message', onMessage);
      host.remove();
      push.remove();
      clearTimeout(timer);
      closePanel = null;
      resolve(false);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.openapply === 'ready') {
        clearTimeout(timer);
        frame.classList.add('ready');
        document.documentElement.append(push);
        resolve(true);
      }
      if (e.data?.openapply === 'close') close();
    };
    const timer = setTimeout(close, timeoutMs);
    addEventListener('message', onMessage);
    closePanel = close;
    document.documentElement.append(host);
  });
}
