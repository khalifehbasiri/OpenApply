// Shows the OpenApply editor centered over the page, like a modal. The editor is an extension
// page in a cross-origin iframe, so the page can neither read nor script it. The host lives in a
// closed shadow root only to keep page CSS from restyling it.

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
