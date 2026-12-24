// Sends blocked sites to the blocked page.
//
// This redirects tabs rather than using declarativeNetRequest, whose redirects
// need access to every site. The "tabs" and "webNavigation" permissions suffice here.

import { hostFromUrl } from '../lib/domains.js';
import { evaluate } from '../lib/rules.js';
import { getDay, getFocus, getSettings } from '../lib/storage.js';

const BLOCKED_PAGE = 'src/pages/blocked.html';

/** Redirect the tab if `url` is currently blocked. */
export async function enforceUrl(tabId, url) {
  const host = hostFromUrl(url);
  if (!host) return;
  const [settings, focus, todaySites] = await Promise.all([getSettings(), getFocus(), getDay()]);
  if (!evaluate(host, { settings, focus, todaySites })) return;
  const target = `${chrome.runtime.getURL(BLOCKED_PAGE)}?url=${encodeURIComponent(url)}`;
  await chrome.tabs.update(tabId, { url: target });
}

export async function enforceTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  await enforceUrl(tab.id, tab.pendingUrl || tab.url);
}

/**
 * Check the visible tab of each window. Background tabs are left alone until
 * they are opened, so starting a session does not discard work in all of them.
 */
export async function enforceVisibleTabs() {
  const tabs = await chrome.tabs.query({ active: true });
  await Promise.all(tabs.map((tab) => enforceUrl(tab.id, tab.pendingUrl || tab.url)));
}
