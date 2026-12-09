// Extension pages opened from the panel. The profile editor opens over the job page like a modal;
// where extensions cannot draw on the page (browser pages, the Web Store, PDFs) it opens as a
// centered popup window instead.
import { editorUrl } from '../ui/editor-link';
import { activeTab, showEditorInPage } from './page';

let editorWindow: number | undefined;

export const openDashboard = (hash = '') => chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html${hash}`) });

export async function openEditor(hash = '#/personal') {
  const tab = await activeTab();
  if (tab?.id && /^https?:/.test(tab.url ?? '') && (await showEditorInPage(tab.id, await editorUrl(hash)))) return;
  await openEditorWindow(await editorUrl(hash));
}

async function openEditorWindow(url: string) {
  if (editorWindow !== undefined) {
    try {
      const win = await chrome.windows.get(editorWindow, { populate: true });
      await chrome.tabs.update(win.tabs![0].id!, { url });
      await chrome.windows.update(editorWindow, { focused: true });
      return;
    } catch {
      // Closed by the user; open a new one.
    }
  }
  const cur = await chrome.windows.getCurrent();
  const width = Math.min(1080, (cur.width ?? 1280) - 80);
  const height = Math.min(780, (cur.height ?? 860) - 60);
  const win = await chrome.windows.create({
    url,
    type: 'popup',
    width,
    height,
    left: Math.round((cur.left ?? 0) + ((cur.width ?? width) - width) / 2),
    top: Math.round((cur.top ?? 0) + ((cur.height ?? height) - height) / 2),
  });
  editorWindow = win?.id;
}
