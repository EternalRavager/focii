import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { installFakeChrome } from './fake-chrome.js';
import { syncTracking } from '../src/background/tracker.js';
import * as store from '../src/lib/storage.js';

let state;
const start = new Date(2026, 4, 1, 12, 0, 0).getTime();

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: start });
  state = installFakeChrome();
});

async function pass(seconds) {
  mock.timers.tick(seconds * 1000);
  await syncTracking();
}

test('time is credited to the site that was open', async () => {
  await syncTracking();
  await pass(30);
  state.tab = { ...state.tab, url: 'https://news.example.org/' };
  await pass(10);
  await pass(20);
  assert.deepEqual(await store.getDay(), { 'github.com': 40, 'news.example.org': 20 });
});

test('frequent events do not lose fractions of a second', async () => {
  await syncTracking();
  for (let i = 0; i < 100; i += 1) await pass(0.3);
  assert.deepEqual(await store.getDay(), { 'github.com': 30 });
});

test('overlapping calls do not double count', async () => {
  await syncTracking();
  mock.timers.tick(30_000);
  await Promise.all([syncTracking(), syncTracking(), syncTracking()]);
  assert.deepEqual(await store.getDay(), { 'github.com': 30 });
});

test('nothing is counted while Chrome is in the background', async () => {
  await syncTracking();
  state.window.focused = false;
  await pass(5);
  await pass(30);
  assert.deepEqual(await store.getDay(), { 'github.com': 5 });
});

test('idle time counts only while the tab plays audio, and never when locked', async () => {
  state.idle = 'idle';
  await syncTracking();
  await pass(30);
  assert.deepEqual(await store.getDay(), {});
  state.tab.audible = true;
  await syncTracking();
  await pass(30);
  assert.deepEqual(await store.getDay(), { 'github.com': 30 });
  state.idle = 'locked';
  await syncTracking();
  await pass(30);
  assert.deepEqual(await store.getDay(), { 'github.com': 30 });
});

test('sleeping computers add at most a minute', async () => {
  await syncTracking();
  await pass(8 * 3600);
  assert.deepEqual(await store.getDay('2026-05-01'), { 'github.com': 60 });
});

test('pausing and ignoring stop tracking', async () => {
  await store.updateSettings((s) => void (s.paused = true));
  await syncTracking();
  await pass(30);
  assert.equal(state.badge, 'off');
  await store.updateSettings((s) => void (s.paused = false));
  await store.addToList('ignorelist', 'github.com');
  await syncTracking();
  await pass(30);
  assert.deepEqual(await store.getDay(), {});
});

test('limits warn once, then block', async () => {
  await store.setLimit('github.com', 2);
  await syncTracking();
  await pass(30);
  await pass(30);
  await pass(30);
  assert.equal(state.notifications.length, 1);
  assert.match(state.notifications[0].title, /1m left on github\.com/);
  assert.equal(state.redirects.length, 0);
  await pass(30);
  assert.equal(state.redirects.length, 1);
  assert.match(state.redirects[0], /blocked\.html\?url=https%3A%2F%2Fgithub\.com%2F$/);
});

test('break reminders wait for focus sessions and reset after a rest', async () => {
  await store.updateSettings((s) => Object.assign(s, { breaksEnabled: true, breakMinutes: 5 }));
  await syncTracking();
  for (let i = 0; i < 8; i += 1) await pass(30);
  state.window.focused = false;
  await syncTracking();
  await pass(600);
  state.window.focused = true;
  await syncTracking();
  for (let i = 0; i < 9; i += 1) await pass(30);
  assert.equal(state.notifications.length, 0);
  await store.addToList('blocklist', 'x.com');
  await store.startFocus({ minutes: 1, mode: 'block' });
  await pass(30);
  assert.equal(state.notifications.length, 0);
  await pass(30);
  assert.equal(state.notifications.length, 1);
});

test('simultaneous settings changes are all kept', async () => {
  const sites = ['a.com', 'b.com', 'c.com', 'd.com'];
  await Promise.all(sites.map((site) => store.addToList('blocklist', site)));
  assert.deepEqual((await store.getSettings()).blocklist, sites);
  await assert.rejects(store.addToList('blocklist', 'a.com'), store.UserError);
});

test('limits and ignored sites cannot contradict each other', async () => {
  await store.setLimit('youtube.com', 30);
  await assert.rejects(store.addToList('ignorelist', 'm.youtube.com'), /daily limit/);
  await store.addToList('ignorelist', 'x.com');
  await assert.rejects(store.setLimit('x.com', 10), /is ignored/);
});

test('focus sessions need sites, and finish once', async () => {
  await assert.rejects(store.startFocus({ minutes: 25, mode: 'allow' }), /allowed site/);
  await store.addToList('allowlist', 'a.com');
  await store.startFocus({ minutes: 25, mode: 'allow' });
  assert.equal(await store.takeFinishedFocus(), null);
  mock.timers.tick(25 * 60_000);
  assert.equal((await store.takeFinishedFocus()).mode, 'allow');
  assert.equal(await store.takeFinishedFocus(), null);
});

test('usage can be deleted per site or entirely, leaving settings alone', async () => {
  await store.addToList('blocklist', 'x.com');
  await store.importBackup(
    { usage: { '2026-04-01': { 'a.com': 5 }, '2026-04-02': { 'm.a.com': 5, 'b.com': 6 } }, settings: null },
    { replaceSettings: true },
  );
  assert.equal(await store.deleteUsageFor(['a.com']), 2);
  assert.deepEqual(await store.getUsage(), { '2026-04-02': { 'b.com': 6 } });
  await store.clearUsage();
  assert.deepEqual(await store.getUsage(), {});
  assert.deepEqual((await store.getSettings()).blocklist, ['x.com']);
});
