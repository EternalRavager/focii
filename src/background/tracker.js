// Measures time on the current site.
//
// Chrome can stop the service worker at any moment, so nothing is kept in memory.
// chrome.storage.session holds the site being timed and when it was last credited.
// Every browser event, and an alarm every 30 seconds, calls syncTracking(), which
// credits the time since the last call and then works out what to time next.

import { hostFromUrl, matchesAny } from '../lib/domains.js';
import { isFocusActive, limitsFor, shouldWarn } from '../lib/rules.js';
import { addUsage, claimLimitNotice, getDay, getFocus, getSettings } from '../lib/storage.js';
import { formatDuration, splitByDay } from '../lib/time.js';
import { enforceVisibleTabs } from './blocker.js';
import { notify } from './notify.js';

export const IDLE_SECONDS = 60;
// Checkpoints are 30 seconds apart, so a longer gap means the computer was asleep.
const MAX_GAP_MS = 60_000;
// Stepping away for this long counts as a break.
const BREAK_RESET_MS = 5 * 60_000;

/** The site in front of the user, and whether its time should count. */
async function currentView(settings) {
  const none = { host: null, counting: false, focused: true };
  let window;
  try {
    window = await chrome.windows.getLastFocused();
  } catch {
    return none; // no windows are open
  }
  const [tab] = await chrome.tabs.query({ active: true, windowId: window.id });
  const host = hostFromUrl(tab?.url);
  if (!host || matchesAny(host, settings.ignorelist)) return { ...none, focused: window.focused };

  const state = await chrome.idle.queryState(IDLE_SECONDS);
  // Watching a video is not idling, but a locked screen always is.
  const present = state === 'active' || (state === 'idle' && tab.audible);
  return {
    host,
    focused: window.focused,
    counting: window.focused && present && !settings.paused,
  };
}

/** Credit the time since the last call. Returns the seconds credited. */
async function creditElapsed(previous, next, settings, now) {
  if (!previous) return { seconds: 0, since: now };
  const elapsed = Math.max(0, now - previous.since);
  const counted = Math.min(elapsed, MAX_GAP_MS);
  const sameSite = next.counting && next.host === previous.host;
  // Carry fractions of a second forward on the same site; round when leaving it.
  const seconds = sameSite ? Math.floor(counted / 1000) : Math.round(counted / 1000);
  if (seconds > 0 && !matchesAny(previous.host, settings.ignorelist)) {
    await addUsage(previous.host, splitByDay(previous.since, seconds));
  }
  const carry = sameSite && elapsed <= MAX_GAP_MS;
  return { seconds, since: carry ? previous.since + seconds * 1000 : now };
}

async function updateBadge(view, settings, focusing) {
  if (!settings.showBadge) return chrome.action.setBadgeText({ text: '' });
  if (settings.paused) {
    await chrome.action.setBadgeBackgroundColor({ color: '#666666' });
    return chrome.action.setBadgeText({ text: 'off' });
  }
  if (!view.host) {
    // Keep the last value while another app is in front.
    return view.focused ? chrome.action.setBadgeText({ text: '' }) : undefined;
  }
  const minutes = Math.floor(((await getDay())[view.host] ?? 0) / 60);
  const text = minutes < 100 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
  await chrome.action.setBadgeBackgroundColor({ color: focusing ? '#6a4ce2' : '#1b64be' });
  return chrome.action.setBadgeText({ text });
}

async function checkLimits(host, settings) {
  const limits = limitsFor(host, settings.limits, await getDay());
  if (limits[0]?.remaining === 0) return enforceVisibleTabs();
  for (const limit of limits.filter(shouldWarn)) {
    if (await claimLimitNotice(limit.domain, limit.minutes)) {
      await notify(
        `limit:${limit.domain}`,
        `${formatDuration(limit.remaining)} left on ${limit.domain}`,
        `It will be blocked for the rest of the day when you reach your ${formatDuration(limit.minutes * 60)} limit.`,
      );
    }
  }
}

async function checkBreak(seconds, settings, focusing, now) {
  if (!settings.breaksEnabled) return chrome.storage.session.remove('breaks');
  if (seconds <= 0) return;
  const { breaks } = await chrome.storage.session.get('breaks');
  const rested = !breaks || now - breaks.lastAt > BREAK_RESET_MS;
  let active = (rested ? 0 : breaks.seconds) + seconds;
  // During a focus session, hold the reminder until the session ends.
  if (active >= settings.breakMinutes * 60 && !focusing) {
    await notify(
      'break',
      'Time for a short break',
      `You have been browsing for ${formatDuration(active)}. Stand up, stretch, look away for a bit.`,
    );
    active = 0;
  }
  await chrome.storage.session.set({ breaks: { seconds: active, lastAt: now } });
}

/** Safe to call at any time and as often as needed; calls run one after another. */
export function syncTracking() {
  return navigator.locks.request('focii-tracker', async () => {
    const [settings, focus, { tracking }] = await Promise.all([
      getSettings(),
      getFocus(),
      chrome.storage.session.get('tracking'),
    ]);
    const view = await currentView(settings);
    const now = Date.now();
    const focusing = isFocusActive(focus, now);

    const { seconds, since } = await creditElapsed(tracking, view, settings, now);
    await chrome.storage.session.set({
      tracking: view.counting ? { host: view.host, since } : null,
    });

    await updateBadge(view, settings, focusing);
    if (view.counting) await checkLimits(view.host, settings);
    await checkBreak(seconds, settings, focusing, now);
  });
}
