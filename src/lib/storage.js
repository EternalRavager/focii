// The only module that reads or writes saved data.
//
// chrome.storage.local:   settings, focus, limitNotices, usage:YYYY-MM-DD (one key per day)
// chrome.storage.session: tracking, breaks (see background/tracker.js)
//
// Every read-modify-write holds a Web Lock. Locks are shared by the service
// worker and all extension pages, so simultaneous changes cannot overwrite each other.

import { matchesAny } from './domains.js';
import { mergeUsage } from './backup.js';
import { isFocusActive } from './rules.js';
import { normalizeSettings } from './settings.js';
import { dayKey } from './time.js';

const USAGE = 'usage:';
const local = () => chrome.storage.local;
const locked = (task) => navigator.locks.request('focii-storage', task);

/** An expected problem whose message can be shown to the user. */
export class UserError extends Error {}

// --- Settings ---------------------------------------------------------------

export async function getSettings() {
  return normalizeSettings((await local().get('settings')).settings);
}

/** `change` receives a private copy to edit in place; throwing cancels the save. */
export function updateSettings(change) {
  return locked(async () => {
    const draft = await getSettings();
    change(draft);
    const settings = normalizeSettings(draft);
    await local().set({ settings });
    return settings;
  });
}

const LIST_NAMES = {
  blocklist: 'block list',
  allowlist: 'allowed sites',
  ignorelist: 'ignored sites',
};

export function addToList(list, domain) {
  return updateSettings((s) => {
    if (s[list].includes(domain)) {
      throw new UserError(`${domain} is already in your ${LIST_NAMES[list]}.`);
    }
    const limited = Object.keys(s.limits).find((d) => matchesAny(d, [domain]) || matchesAny(domain, [d]));
    if (list === 'ignorelist' && limited) {
      throw new UserError(`${limited} has a daily limit, which needs tracking. Remove the limit first.`);
    }
    s[list].push(domain);
  });
}

export function removeFromList(list, domain) {
  return updateSettings((s) => {
    s[list] = s[list].filter((d) => d !== domain);
  });
}

export function setLimit(domain, minutes) {
  return updateSettings((s) => {
    const ignored = s.ignorelist.find((d) => matchesAny(domain, [d]) || matchesAny(d, [domain]));
    if (ignored) {
      throw new UserError(`${ignored} is ignored, so its time is not counted. Stop ignoring it first.`);
    }
    s.limits[domain] = minutes;
  });
}

export function removeLimit(domain) {
  return updateSettings((s) => {
    delete s.limits[domain];
  });
}

// --- Usage ------------------------------------------------------------------

export async function getUsage() {
  const all = await local().get(null);
  return Object.fromEntries(
    Object.entries(all)
      .filter(([key]) => key.startsWith(USAGE))
      .map(([key, sites]) => [key.slice(USAGE.length), sites]),
  );
}

export async function getDay(day = dayKey()) {
  const key = USAGE + day;
  return (await local().get(key))[key] ?? {};
}

/** `parts` is the output of splitByDay(). */
export function addUsage(host, parts) {
  return locked(async () => {
    for (const { day, seconds } of parts) {
      const sites = await getDay(day);
      const before = Object.hasOwn(sites, host) ? sites[host] : 0;
      await local().set({ [USAGE + day]: { ...sites, [host]: before + seconds } });
    }
  });
}

export function clearUsage() {
  return locked(async () => {
    const keys = Object.keys(await local().get(null)).filter((key) => key.startsWith(USAGE));
    await local().remove([...keys, 'limitNotices']);
  });
}

/** Permanently delete recorded time for the given domains. Returns the number of sites deleted. */
export function deleteUsageFor(domains) {
  return locked(async () => {
    const deleted = new Set();
    for (const [day, sites] of Object.entries(await getUsage())) {
      const kept = {};
      for (const [host, seconds] of Object.entries(sites)) {
        if (matchesAny(host, domains)) deleted.add(host);
        else kept[host] = seconds;
      }
      if (Object.keys(kept).length === Object.keys(sites).length) continue;
      if (Object.keys(kept).length) await local().set({ [USAGE + day]: kept });
      else await local().remove(USAGE + day);
    }
    return deleted.size;
  });
}

export function importBackup({ usage, settings }, { replaceSettings }) {
  return locked(async () => {
    const merged = mergeUsage(await getUsage(), usage);
    const items = Object.fromEntries(Object.keys(usage).map((day) => [USAGE + day, merged[day]]));
    if (replaceSettings && settings) items.settings = settings;
    await local().set(items);
  });
}

// --- Focus sessions ---------------------------------------------------------

export async function getFocus() {
  return (await local().get('focus')).focus ?? null;
}

export function startFocus({ minutes, mode }) {
  return locked(async () => {
    const settings = await getSettings();
    if (mode === 'allow' && !settings.allowlist.length) {
      throw new UserError('Add at least one allowed site in Options first.');
    }
    if (mode === 'block' && !settings.blocklist.length) {
      throw new UserError('Add at least one site to your block list first.');
    }
    const now = Date.now();
    const focus = { startedAt: now, endsAt: now + minutes * 60_000, mode };
    // Remember the choices for next time.
    await local().set({ focus, settings: { ...settings, focusMinutes: minutes, focusMode: mode } });
    return focus;
  });
}

export function endFocus() {
  return locked(() => local().remove('focus'));
}

/** Remove a finished session and return it, or null if none has finished. */
export function takeFinishedFocus(now = Date.now()) {
  return locked(async () => {
    const focus = await getFocus();
    if (!focus || isFocusActive(focus, now)) return null;
    await local().remove('focus');
    return focus;
  });
}

// --- Limit warnings ---------------------------------------------------------

/** True the first time it is called for a domain and limit on a given day. */
export function claimLimitNotice(domain, minutes, day = dayKey()) {
  return locked(async () => {
    const { limitNotices } = await local().get('limitNotices');
    const sent = limitNotices?.day === day ? limitNotices.sent : [];
    const id = `${domain}:${minutes}`;
    if (sent.includes(id)) return false;
    await local().set({ limitNotices: { day, sent: [...sent, id] } });
    return true;
  });
}
