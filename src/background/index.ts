import { getSettings } from '../core/settings';
import { lock, shouldAutoLock } from '../core/vault/vault';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

chrome.alarms.create('autolock', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== 'autolock') return;
  const { autoLockMinutes } = await getSettings();
  if (await shouldAutoLock(autoLockMinutes)) await lock();
});
