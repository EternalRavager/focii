import { hostFromUrl } from '../lib/domains.js';
import { evaluate } from '../lib/rules.js';
import { getDay, getFocus, getSettings } from '../lib/storage.js';
import { formatCountdown, formatDuration } from '../lib/time.js';
import { $, renderOnChange } from './dom.js';
import { setUpQuote } from './quotes.js';

const url = new URLSearchParams(location.search).get('url');
const host = hostFromUrl(url); // null unless it is an http(s) address

function explain(block, focus) {
  const left = focus ? formatCountdown(focus.endsAt - Date.now()) : '';
  switch (block.reason) {
    case 'blocklist':
      return 'It is on your block list.';
    case 'focus-block':
      return `It is on your block list, and your focus session has ${left} left.`;
    case 'focus-allow':
      return `It is not on your allowed sites, and your focus session has ${left} left.`;
    case 'limit':
      return `You have reached today’s ${formatDuration(block.limit.minutes * 60)} limit for ${block.limit.domain}. It opens again at midnight.`;
  }
}

async function render() {
  if (!host) {
    $('reason').textContent = 'There is no site to go back to.';
    return;
  }
  try {
    const [settings, focus, todaySites] = await Promise.all([getSettings(), getFocus(), getDay()]);
    const block = evaluate(host, { settings, focus, todaySites });
    const title = block ? `${host} is blocked` : `${host} is available again`;
    if ($('title').textContent !== title) $('title').textContent = title;
    $('reason').textContent = block ? explain(block, focus) : '';
    $('open').hidden = Boolean(block);
  } catch (error) {
    console.error('Focii:', error);
    $('reason').textContent = 'Your settings could not be loaded. Reload this page to try again.';
  }
}

$('open').addEventListener('click', () => location.replace(url));
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('close').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent();
  await chrome.tabs.remove(tab.id);
});

setUpQuote($('quote'));
await renderOnChange(render);
// Keeps the countdown moving, and notices when a session ends or midnight passes.
setInterval(render, 1000);
