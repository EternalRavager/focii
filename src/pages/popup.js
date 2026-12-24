import { hostFromUrl, matchesAny } from '../lib/domains.js';
import { evaluate, isFocusActive, limitsFor } from '../lib/rules.js';
import { parseInRange } from '../lib/settings.js';
import {
  UserError, addToList, endFocus, getFocus, getSettings, getUsage, removeFromList, startFocus, updateSettings,
} from '../lib/storage.js';
import { dayKey, formatCountdown, formatDuration } from '../lib/time.js';
import { summarize, withoutIgnored } from '../lib/usage.js';
import { $, h, percent, renderOnChange, requestSync } from './dom.js';
import { setUpQuote } from './quotes.js';

let mode = 'today';
let host = null;
let focus = null;
let formReady = false;

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

/** Run something the user asked for, and show what went wrong if it fails. */
async function attempt(task) {
  showError('');
  try {
    await task();
  } catch (error) {
    if (!(error instanceof UserError)) console.error('Focii:', error);
    showError(error instanceof UserError ? error.message : 'That did not work. Please try again.');
  }
}

/** The site in the current tab. On Focii's blocked page, that is the blocked site. */
async function currentHost() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  const isBlockedPage = url.startsWith(chrome.runtime.getURL('src/pages/blocked.html'));
  return hostFromUrl(isBlockedPage ? new URL(url).searchParams.get('url') : url);
}

function siteNote(settings, todaySites) {
  if (matchesAny(host, settings.ignorelist)) return 'Ignored: time here is not counted.';
  const block = evaluate(host, { settings, focus, todaySites });
  if (block?.reason === 'limit') return `Daily limit of ${formatDuration(block.limit.minutes * 60)} reached.`;
  if (block?.reason === 'focus-allow') return 'Not on your allowed sites for this session.';
  if (block) return 'Blocked.';
  if (matchesAny(host, settings.blocklist)) return 'Blocked during focus sessions.';
  const [limit] = limitsFor(host, settings.limits, todaySites);
  return limit ? `${formatDuration(limit.remaining)} left of your ${formatDuration(limit.minutes * 60)} limit.` : '';
}

function renderSite(settings, todaySites) {
  $('site').hidden = !host;
  if (!host) return;
  const ignored = matchesAny(host, settings.ignorelist);
  const note = siteNote(settings, todaySites);
  $('site-host').textContent = host;
  $('site-time').textContent = ignored ? '' : `${formatDuration(todaySites[host] ?? 0)} today`;
  $('site-note').textContent = note;
  $('site-note').hidden = !note;

  for (const [id, list, add, remove] of [
    ['block', 'blocklist', 'Block site', 'Unblock'],
    ['ignore', 'ignorelist', 'Ignore site', 'Stop ignoring'],
  ]) {
    // A parent domain's rule may be the one that applies here.
    const rules = settings[list].filter((rule) => matchesAny(host, [rule]));
    $(id).textContent = rules.length ? remove : add;
    $(id).onclick = () =>
      attempt(async () => {
        if (!rules.length) await addToList(list, host);
        for (const rule of rules) await removeFromList(list, rule);
      });
  }
}

function renderCountdown() {
  const active = isFocusActive(focus);
  $('focus-form').hidden = active;
  $('focus-active').hidden = !active;
  $('focus-left').hidden = !active;
  if (active) $('focus-left').textContent = formatCountdown(focus.endsAt - Date.now());
}

function renderFocus(settings) {
  if (!formReady) {
    $('focus-minutes').value = settings.focusMinutes;
    $('focus-mode').value = settings.focusMode;
    formReady = true;
  }
  $('focus-note').textContent =
    focus?.mode === 'allow' ? 'Only your allowed sites will open.' : 'Your block list is on.';
  renderCountdown();
}

function renderUsage(usage, settings) {
  const { rows, total, other, otherCount, activeDays } = summarize(usage, {
    mode,
    today: dayKey(),
    limit: settings.chartLimit,
  });
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  $('total').textContent = total ? `${formatDuration(total)}${mode === 'average' ? ' a day' : ''}` : '';

  const items = rows.map((row) => ({ name: row.host, seconds: row.seconds }));
  if (otherCount) {
    items.push({ name: `${otherCount} other ${otherCount === 1 ? 'site' : 'sites'}`, seconds: other, isOther: true });
  }
  const longest = Math.max(...items.map((item) => item.seconds), 1);
  $('sites').replaceChildren(
    ...items.map(({ name, seconds, isOther }) => {
      const fill = h('span', { class: isOther && 'other' });
      fill.style.width = `${(seconds / longest) * 100}%`;
      return h(
        'li',
        { title: `${percent(seconds, total)} of the total` },
        h('span', { class: 'host' }, name),
        h('span', { class: 'time' }, formatDuration(seconds)),
        h('div', { class: 'bar', 'aria-hidden': 'true' }, fill),
      );
    }),
  );

  $('empty').hidden = items.length > 0;
  $('empty').textContent = settings.paused
    ? 'Tracking is paused.'
    : 'Nothing yet. Browse for a minute and your sites will show up here.';
  $('usage-note').hidden = mode === 'today' || !activeDays;
  $('usage-note').textContent = `Based on ${activeDays} ${activeDays === 1 ? 'day' : 'days'} with recorded time.`;
}

async function render() {
  try {
    const [settings, allUsage, currentFocus] = await Promise.all([getSettings(), getUsage(), getFocus()]);
    focus = currentFocus;
    $('tracking').checked = !settings.paused;
    $('tracking-label').textContent = settings.paused ? 'Paused' : 'Tracking';
    renderSite(settings, allUsage[dayKey()] ?? {});
    renderFocus(settings);
    renderUsage(withoutIgnored(allUsage, settings.ignorelist), settings);
  } catch (error) {
    console.error('Focii:', error);
    showError('Your data could not be loaded. Close this popup and try again.');
  }
}

$('tracking').addEventListener('change', ({ target }) =>
  attempt(() => updateSettings((settings) => void (settings.paused = !target.checked))),
);

for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', () => {
    mode = button.dataset.mode;
    render();
  });
}

$('focus-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const minutes = parseInRange($('focus-minutes').value, 'focusMinutes');
  attempt(async () => {
    if (!minutes) throw new UserError('Choose a session length from 1 to 240 minutes.');
    await startFocus({ minutes, mode: $('focus-mode').value });
  });
});
$('focus-end').addEventListener('click', () => attempt(endFocus));

$('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('open-stats').addEventListener('click', () =>
  attempt(() => chrome.tabs.create({ url: chrome.runtime.getURL('src/pages/stats.html') })),
);

setUpQuote($('quote'));
host = await currentHost();
await requestSync();
await renderOnChange(render);
setInterval(renderCountdown, 1000);
