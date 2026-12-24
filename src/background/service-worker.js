// Connects browser events to the tracker and blocker.
// Listeners must be registered synchronously so that Chrome can wake the worker for them.

import { isFocusActive } from '../lib/rules.js';
import { getFocus, takeFinishedFocus, updateSettings } from '../lib/storage.js';
import { enforceTab, enforceUrl, enforceVisibleTabs } from './blocker.js';
import { notify } from './notify.js';
import { IDLE_SECONDS, syncTracking } from './tracker.js';

const CHECKPOINT = 'checkpoint';
const FOCUS_END = 'focus-end';

// Tabs and windows can close, or be mid-drag, while we work. The next event or checkpoint catches up.
const EXPECTED = /no (tab|window) with id|tabs cannot be (edited|queried) right now/i;

function run(task) {
  return task().catch((error) => {
    if (!EXPECTED.test(error?.message)) console.error('Focii:', error);
  });
}

async function finishFocusIfDue() {
  const finished = await takeFinishedFocus();
  // Stay quiet about sessions that ended while Chrome was closed.
  if (finished && Date.now() - finished.endsAt < 2 * 60_000) {
    const minutes = Math.round((finished.endsAt - finished.startedAt) / 60_000);
    await notify('focus', 'Focus session complete', `You focused for ${minutes} min. Nice work.`);
  }
}

async function applyFocusChange() {
  const focus = await getFocus();
  if (isFocusActive(focus)) await chrome.alarms.create(FOCUS_END, { when: focus.endsAt });
  else await chrome.alarms.clear(FOCUS_END);
}

async function checkpoint() {
  await finishFocusIfDue();
  await syncTracking();
  await enforceVisibleTabs();
}

async function start() {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  // Chrome does not guarantee that alarms survive a restart.
  if (!(await chrome.alarms.get(CHECKPOINT))) {
    await chrome.alarms.create(CHECKPOINT, { periodInMinutes: 0.5 });
  }
  await applyFocusChange();
  await checkpoint();
}

// start() runs every time the worker does. These two only make sure that Chrome
// wakes the worker after an install, an update or a browser restart.
chrome.runtime.onInstalled.addListener(() => {});
chrome.runtime.onStartup.addListener(() => {});
run(start);

chrome.alarms.onAlarm.addListener(() => run(checkpoint));
chrome.idle.onStateChanged.addListener(() => run(syncTracking));
chrome.windows.onFocusChanged.addListener(() => run(syncTracking));
chrome.tabs.onRemoved.addListener(() => run(syncTracking));

chrome.tabs.onActivated.addListener(({ tabId }) => {
  run(() => enforceTab(tabId));
  run(syncTracking);
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) run(() => enforceUrl(tabId, change.url));
  if (tab.active && (change.url || 'audible' in change)) run(syncTracking);
});

// Check before the request, and again on commit in case a fast page won the race.
for (const event of ['onBeforeNavigate', 'onCommitted']) {
  chrome.webNavigation[event].addListener(({ tabId, frameId, url, documentLifecycle }) => {
    // Prerendered pages are checked if and when they are shown.
    if (frameId === 0 && documentLifecycle !== 'prerender') run(() => enforceUrl(tabId, url));
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.focus) run(applyFocusChange);
  if (changes.settings || changes.focus) {
    run(syncTracking);
    run(enforceVisibleTabs);
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-tracking') return;
  run(() =>
    updateSettings((settings) => {
      settings.paused = !settings.paused;
    }),
  );
});

// Pages ask for this before reading usage, so they show up-to-the-second numbers.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'sync') return false;
  run(syncTracking).then(() => sendResponse({ ok: true }));
  return true;
});
