import { forgetJob, isPosting, rememberJob } from '../core/job/recent';
import { getSettings } from '../core/settings';
import { jobFromTab } from '../sidepanel/page';
import { lock, shouldAutoLock } from '../core/vault/vault';
import { frameUrl } from '../ui/editor-link';

// The panel docks inside the page, like a sidebar the site can neither read nor script. Chrome's
// side panel is the fallback where extensions cannot draw on a page (browser pages, the Web Store,
// PDFs); it is also on the toolbar icon's right-click menu.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  syncLauncher();
});

// The floating button runs only while its setting is on: no script is registered otherwise.
const LAUNCHER = { id: 'launcher', js: ['launcher.js'], matches: ['http://*/*', 'https://*/*'], runAt: 'document_idle' as const };
let syncing = Promise.resolve();
const syncLauncher = () =>
  (syncing = syncing
    .then(async () => {
      const { showLauncher } = await getSettings();
      if ((await chrome.scripting.getRegisteredContentScripts({ ids: [LAUNCHER.id] })).length) await chrome.scripting.unregisterContentScripts({ ids: [LAUNCHER.id] });
      if (showLauncher) await chrome.scripting.registerContentScripts([LAUNCHER]);
    })
    .catch(console.error));
chrome.storage.onChanged.addListener((changes, area) => area === 'local' && 'settings' in changes && syncLauncher());

const drawable = (url = '') => /^https?:/.test(url) && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)\//.test(url) && !/\.pdf([?#]|$)/i.test(url);
const sidePanelTabs = new Set<number>(); // pages that did not show the docked panel
chrome.tabs.onUpdated.addListener((id, info) => info.url && sidePanelTabs.delete(id));

type PageApi = { __openapply?: { togglePanel?: (url: string) => Promise<boolean> } };

/** Opens the docked panel in the tab, or closes it if open. False if the page would not show it. */
async function togglePanel(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] });
    const url = await frameUrl('sidepanel.html');
    const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: (u: string) => (globalThis as PageApi).__openapply?.togglePanel?.(u) ?? false, args: [url] });
    return r?.result === true;
  } catch {
    return false;
  }
}

/** Docked panel first; otherwise Chrome's side panel (which may need a second click: it wants a fresh user gesture). */
async function openPanel(tab: chrome.tabs.Tab): Promise<boolean> {
  if (await togglePanel(tab.id!)) return true;
  sidePanelTabs.add(tab.id!);
  return chrome.sidePanel.open({ windowId: tab.windowId }).then(
    () => true,
    () => false,
  );
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab.id) return;
  // Called before any await: Chrome only allows sidePanel.open() while the click's user gesture is live.
  if (!drawable(tab.url) || sidePanelTabs.has(tab.id)) return void chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
  void openPanel(tab);
});

/** Reads a job page the floating button reported and keeps its posting for the application pages that follow. */
async function capturePosting(tabId: number) {
  if (!(await getSettings()).detectJobs) return;
  const job = await jobFromTab(tabId).catch(() => null);
  if (job && isPosting(job)) await rememberJob(tabId, job);
}
chrome.tabs.onRemoved.addListener((id) => void forgetJob(id));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab?.id) return;
  if (msg?.type === 'openapply:jobPage' && sender.frameId === 0) return void capturePosting(sender.tab.id).catch(console.error);
  if (msg?.type !== 'openapply:togglePanel') return;
  openPanel(sender.tab).then((ok) => reply({ ok }));
  return true;
});

chrome.alarms.create('autolock', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== 'autolock') return;
  const { autoLockMinutes } = await getSettings();
  if (await shouldAutoLock(autoLockMinutes)) await lock();
});
