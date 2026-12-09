// The editor page is web-accessible so it can be shown over a job page. To stop a site from
// framing it on its own (clickjacking), a framed editor renders only with a one-time token that
// the side panel puts in session storage, which pages cannot read.
const TOKEN = 'editor.token';

export const isEditorPage = () => location.pathname.endsWith('/editor.html');
export const isFramed = () => window.top !== window;

/** A fresh editor URL. Call once per open. */
export async function editorUrl(hash = '#/personal') {
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ [TOKEN]: token });
  return `${chrome.runtime.getURL('editor.html')}?t=${token}${hash}`;
}

/** True when this document may render: top-level, or framed with the token the panel issued (used once). */
export async function frameAllowed(search = location.search, framed = isFramed()): Promise<boolean> {
  if (!framed) return true;
  const t = new URLSearchParams(search).get('t');
  const { [TOKEN]: expected } = await chrome.storage.session.get(TOKEN);
  if (!t || t !== expected) return false;
  await chrome.storage.session.remove(TOKEN);
  return true;
}

/** Messages between the framed editor and the overlay in the page. */
export type OverlayMessage = { openapply: 'ready' | 'close' | 'requestClose' };
export const toOverlay = (openapply: 'ready' | 'close') => window.parent.postMessage({ openapply } satisfies OverlayMessage, '*');
