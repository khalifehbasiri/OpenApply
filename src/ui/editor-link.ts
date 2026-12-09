// The panel and the editor are web-accessible so they can be shown in a job page. To stop a site
// from framing them on its own (clickjacking), a framed page renders only with a one-time token
// that the extension puts in session storage, which pages and content scripts cannot read.
const TOKEN = 'frame.token';

export const isEditorPage = () => location.pathname.endsWith('/editor.html');
export const isFramed = () => window.top !== window;

/** A fresh URL for showing an extension page in a web page. Call once per open. */
export async function frameUrl(page: 'editor.html' | 'sidepanel.html', hash = '') {
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ [TOKEN]: token });
  return `${chrome.runtime.getURL(page)}?t=${token}${hash}`;
}

export const editorUrl = (hash = '#/personal') => frameUrl('editor.html', hash);

/** True when this document may render: top-level, or framed with the token the panel issued (used once). */
export async function frameAllowed(search = location.search, framed = isFramed()): Promise<boolean> {
  if (!framed) return true;
  const t = new URLSearchParams(search).get('t');
  const { [TOKEN]: expected } = await chrome.storage.session.get(TOKEN);
  if (!t || t !== expected) return false;
  await chrome.storage.session.remove(TOKEN);
  return true;
}

/** Messages between a framed page (editor or panel) and the content script that drew it. */
export type OverlayMessage = { openapply: 'ready' | 'close' | 'requestClose' };
export const toOverlay = (openapply: 'ready' | 'close') => window.parent.postMessage({ openapply } satisfies OverlayMessage, '*');
