import { parseBackup, toCsv, toJson } from '../lib/backup.js';
import { normalizeDomain } from '../lib/domains.js';
import { RANGES, parseInRange } from '../lib/settings.js';
import {
  UserError, addToList, clearUsage, deleteUsageFor, getSettings, getUsage, importBackup, removeFromList, removeLimit,
  setLimit, updateSettings,
} from '../lib/storage.js';
import { dayKey } from '../lib/time.js';
import { $, h, renderOnChange, requestSync } from './dom.js';

const INVALID_SITE = 'Enter a site such as example.com.';
let statusTimer;

function showStatus(message, isError = false) {
  clearTimeout(statusTimer);
  $('status').textContent = message;
  $('status').classList.toggle('error', isError);
  statusTimer = setTimeout(() => ($('status').textContent = ''), isError ? 8000 : 2500);
}

/** Run a change and report how it went. Problems go to `onError`, or the status message. */
async function attempt(task, done = 'Saved', onError = (message) => showStatus(message, true)) {
  try {
    await task();
    showStatus(done);
    return true;
  } catch (error) {
    if (!(error instanceof UserError)) console.error('Focii:', error);
    onError(error instanceof UserError ? error.message : 'That could not be saved. Please try again.');
    return false;
  }
}

/** Ask before doing something. Resolves to null if cancelled, else { option }. */
function confirm({ title, text, ok, option, danger = false }) {
  const dialog = $('confirm');
  const checkbox = $('confirm-option').querySelector('input');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = ok;
  $('confirm-ok').className = danger ? 'danger' : 'primary';
  $('confirm-option').hidden = !option;
  $('confirm-option').querySelector('span').textContent = option ?? '';
  checkbox.checked = false;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => resolve(dialog.returnValue === 'ok' ? { option: checkbox.checked } : null),
      { once: true },
    );
  });
}

/** Shows a message under a field until it is edited. */
function fieldError(input, output) {
  const set = (message) => {
    output.textContent = message;
    output.hidden = !message;
    input.setAttribute('aria-invalid', String(Boolean(message)));
    if (message) input.focus();
  };
  input.setAttribute('aria-describedby', output.id);
  input.addEventListener('input', () => set(''));
  return set;
}

function removeButton(domain, onclick) {
  return h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${domain}`, onclick }, 'Remove');
}

// --- Site lists ---

const listItems = {};

for (const container of document.querySelectorAll('[data-list]')) {
  const { list, label, empty } = container.dataset;
  const input = h('input', {
    type: 'text', placeholder: 'example.com', 'aria-label': label, autocomplete: 'off', spellcheck: 'false',
  });
  const error = h('p', { class: 'error small', role: 'alert', id: `${list}-error`, hidden: true });
  const items = h('ul', { class: 'items', 'data-empty': empty });
  const form = h('form', { class: 'row wrap' }, input, h('button', {}, 'Add'));
  const setError = fieldError(input, error);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const domain = normalizeDomain(input.value);
    if (!domain) return setError(INVALID_SITE);
    if (await attempt(() => addToList(list, domain), `Added ${domain}`, setError)) input.value = '';
  });
  container.append(form, error, items);
  listItems[list] = items;
}

function renderItems(items, empty, rows) {
  items.replaceChildren(...(rows.length ? rows : [h('li', { class: 'none' }, empty)]));
}

function renderLists(settings) {
  for (const [list, items] of Object.entries(listItems)) {
    const rows = settings[list].map((domain) =>
      h(
        'li',
        {},
        h('span', { class: 'host' }, domain),
        removeButton(domain, () => attempt(() => removeFromList(list, domain), `Removed ${domain}`)),
      ),
    );
    renderItems(items, items.dataset.empty, rows);
  }
  $('delete-ignored').hidden = !settings.ignorelist.length;
}

// --- Limits ---

const setLimitError = fieldError($('limit-domain'), $('limit-error'));
$('limit-minutes').addEventListener('input', () => setLimitError(''));

$('limit-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const domain = normalizeDomain($('limit-domain').value);
  const minutes = parseInRange($('limit-minutes').value, 'limitMinutes');
  if (!domain) return setLimitError(INVALID_SITE);
  if (!minutes) return setLimitError('Choose a limit from 1 to 1440 minutes.');
  if (await attempt(() => setLimit(domain, minutes), `Limit set for ${domain}`, setLimitError)) {
    $('limit-domain').value = '';
  }
});

function renderLimits(limits) {
  const rows = Object.entries(limits).map(([domain, minutes]) =>
    h(
      'li',
      {},
      h('span', { class: 'host' }, domain),
      h('span', {}, `${minutes} min a day`),
      removeButton(domain, () => attempt(() => removeLimit(domain), `Removed the limit for ${domain}`)),
    ),
  );
  renderItems($('limits'), 'No daily limits. Adding a site again changes its limit.', rows);
}

// --- Switches, choices and numbers ---

const change = (key, value) => attempt(() => updateSettings((settings) => void (settings[key] = value)));

$('tracking').addEventListener('change', ({ target }) => change('paused', !target.checked));
for (const key of ['showBadge', 'breaksEnabled']) {
  $(key).addEventListener('change', ({ target }) => change(key, target.checked));
}
for (const radio of document.querySelectorAll('[name="blockWhen"]')) {
  radio.addEventListener('change', () => change('blockWhen', radio.value));
}
for (const input of document.querySelectorAll('[data-number]')) {
  input.addEventListener('change', async () => {
    const value = parseInRange(input.value, input.id);
    if (value) return change(input.id, value);
    const [min, max] = RANGES[input.id];
    showStatus(`Enter a whole number from ${min} to ${max}.`, true);
    input.value = (await getSettings())[input.id];
  });
}

// --- Data ---

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

$('export-json').addEventListener('click', () =>
  attempt(async () => {
    await requestSync();
    const [usage, settings] = await Promise.all([getUsage(), getSettings()]);
    download(`focii-backup-${dayKey()}.json`, 'application/json', toJson({ usage, settings }));
  }, 'Backup exported'),
);
$('export-csv').addEventListener('click', () =>
  attempt(async () => {
    await requestSync();
    download(`focii-history-${dayKey()}.csv`, 'text/csv', toCsv(await getUsage()));
  }, 'History exported'),
);

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  let backup;
  try {
    backup = parseBackup(await file.text());
  } catch (error) {
    showStatus(error.message, true);
    return;
  } finally {
    target.value = ''; // let the same file be chosen again
  }
  const count = Object.keys(backup.usage).length;
  const skipped = backup.skipped ? ` ${backup.skipped} unreadable entries will be skipped.` : '';
  const answer = await confirm({
    title: 'Import this backup?',
    text: `It holds ${count} ${count === 1 ? 'day' : 'days'} of history, which will be merged with yours. Where both have the same site and day, the longer time is kept.${skipped}`,
    option: backup.settings ? 'Also replace my settings' : undefined,
    ok: 'Import',
  });
  if (answer) await attempt(() => importBackup(backup, { replaceSettings: answer.option }), 'Backup imported');
});

$('clear').addEventListener('click', async () => {
  const answer = await confirm({
    title: 'Delete all history?',
    text: 'This permanently deletes all recorded time. Your settings and site lists are kept. Export a backup first if you might want it later.',
    ok: 'Delete history',
    danger: true,
  });
  if (answer) await attempt(clearUsage, 'History deleted');
});

$('delete-ignored').addEventListener('click', async () => {
  const { ignorelist } = await getSettings();
  const answer = await confirm({
    title: 'Delete records of ignored sites?',
    text: `This permanently deletes all recorded time for: ${ignorelist.join(', ')}.`,
    ok: 'Delete records',
    danger: true,
  });
  if (answer) await attempt(() => deleteUsageFor(ignorelist), 'Records deleted');
});

// --- Page ---

$('open-stats').addEventListener('click', () => (location.href = 'stats.html'));
$('shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

async function render() {
  try {
    const settings = await getSettings();
    renderLists(settings);
    renderLimits(settings.limits);
    $('tracking').checked = !settings.paused;
    $('showBadge').checked = settings.showBadge;
    $('breaksEnabled').checked = settings.breaksEnabled;
    $('breakMinutes').disabled = !settings.breaksEnabled;
    document.querySelector(`[name="blockWhen"][value="${settings.blockWhen}"]`).checked = true;
    for (const input of document.querySelectorAll('[data-number]')) {
      if (input !== document.activeElement) input.value = settings[input.id];
    }
  } catch (error) {
    console.error('Focii:', error);
    showStatus('Your settings could not be loaded. Reload this page to try again.', true);
  }
}

await renderOnChange(render, (key) => key === 'settings');
