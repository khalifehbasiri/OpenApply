import { getSettings } from '../core/settings';
import { lock, shouldAutoLock } from '../core/vault/vault';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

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

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'openapply:openPanel' || sender.id !== chrome.runtime.id || !sender.tab) return;
  // Called before any await: Chrome only allows open() while the click's user gesture is live.
  chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(
    () => reply({ ok: true }),
    () => reply({ ok: false }),
  );
  return true;
});

chrome.alarms.create('autolock', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== 'autolock') return;
  const { autoLockMinutes } = await getSettings();
  if (await shouldAutoLock(autoLockMinutes)) await lock();
});
