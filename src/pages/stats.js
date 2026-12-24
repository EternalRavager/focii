import { getSettings, getUsage } from '../lib/storage.js';
import { formatDuration, recentDays } from '../lib/time.js';
import { dayTotal, siteTotals, withoutIgnored } from '../lib/usage.js';
import { drawChart, formatDay } from './chart.js';
import { $, h, percent, requestSync } from './dom.js';

const SHORT_LIST = 15;
let days = 7;
let showAll = false;
let chartData = [];

function tile(label, value, note, noteClass = 'muted') {
  return h(
    'div',
    { class: 'card' },
    h('dt', {}, label),
    h('dd', { class: 'value host' }, value),
    note ? h('dd', { class: `small ${noteClass}` }, note) : null,
  );
}

function change(total, previous) {
  if (!previous) return ['No earlier data to compare'];
  const difference = Math.round(((total - previous) / previous) * 100);
  if (!difference) return [`Same as the previous ${days} days`];
  const less = difference < 0;
  return [`${less ? '↓' : '↑'} ${Math.abs(difference)}% vs previous ${days} days`, less ? 'good' : 'muted'];
}

function renderReport(usage) {
  const range = recentDays(days);
  const totals = range.map((day) => ({ day, seconds: dayTotal(usage, day) }));
  const total = totals.reduce((sum, d) => sum + d.seconds, 0);
  $('empty').hidden = total > 0;
  $('report').hidden = total === 0;
  if (!total) return;

  const previous = recentDays(days, Date.now(), days).reduce((sum, day) => sum + dayTotal(usage, day), 0);
  const activeDays = totals.filter((d) => d.seconds > 0).length;
  const sites = siteTotals(usage, range);
  $('tiles').replaceChildren(
    tile('Total time', formatDuration(total), ...change(total, previous)),
    tile('Daily average', formatDuration(total / activeDays), `Over ${activeDays} active ${activeDays === 1 ? 'day' : 'days'}`),
    tile('Top site', sites[0].host, `${formatDuration(sites[0].seconds)}, ${percent(sites[0].seconds, total)} of your time`),
  );

  chartData = totals;
  drawChart($('chart'), chartData);

  $('day-rows').replaceChildren(
    ...totals.toReversed().map(({ day, seconds }) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row' }, formatDay(day)),
        h('td', {}, formatDuration(seconds)),
        h('td', { class: 'host' }, siteTotals(usage, [day])[0]?.host ?? '–'),
      ),
    ),
  );

  $('site-rows').replaceChildren(
    ...sites.slice(0, showAll ? undefined : SHORT_LIST).map((site) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row', class: 'host' }, site.host),
        h('td', {}, formatDuration(site.seconds)),
        h('td', {}, percent(site.seconds, total)),
        h('td', {}, String(site.days)),
      ),
    ),
  );
  $('show-all').hidden = sites.length <= SHORT_LIST;
  $('show-all').textContent = showAll ? 'Show fewer' : `Show all ${sites.length} sites`;
}

async function render() {
  for (const button of document.querySelectorAll('[data-days]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.days) === days));
  }
  try {
    const [settings, usage] = await Promise.all([getSettings(), getUsage()]);
    renderReport(withoutIgnored(usage, settings.ignorelist));
    $('error').hidden = true;
  } catch (error) {
    console.error('Focii:', error);
    $('error').textContent = 'Your data could not be loaded. Reload this page to try again.';
    $('error').hidden = false;
  }
}

for (const button of document.querySelectorAll('[data-days]')) {
  button.addEventListener('click', () => {
    days = Number(button.dataset.days);
    render();
  });
}
$('show-all').addEventListener('click', () => {
  showAll = !showAll;
  render();
});
$('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());

await requestSync();
await render();

// Refresh on return rather than live, so the page does not change while being read.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  await requestSync();
  render();
});
let drawnWidth = $('chart').clientWidth;
new ResizeObserver(() => {
  const width = $('chart').clientWidth;
  if (width === drawnWidth || !chartData.length) return;
  drawnWidth = width;
  drawChart($('chart'), chartData);
}).observe($('chart'));
