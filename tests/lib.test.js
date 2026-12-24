import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeUsage, parseBackup, toCsv, toJson } from '../src/lib/backup.js';
import { hostFromUrl, matchesDomain, normalizeDomain } from '../src/lib/domains.js';
import { evaluate, limitsFor, shouldWarn } from '../src/lib/rules.js';
import { DEFAULT_SETTINGS, normalizeSettings, parseInRange } from '../src/lib/settings.js';
import { dayKey, formatCountdown, formatDuration, isDayKey, recentDays, splitByDay } from '../src/lib/time.js';
import { siteTotals, summarize, withoutIgnored } from '../src/lib/usage.js';

test('hostFromUrl keeps only web hosts', () => {
  assert.equal(hostFromUrl('https://www.GitHub.com/a?b#c'), 'github.com');
  assert.equal(hostFromUrl('http://localhost:3000/'), 'localhost');
  assert.equal(hostFromUrl('https://www.com/'), 'www.com');
  for (const url of ['chrome://settings', 'file:///C:/a.html', 'about:blank', '', undefined]) {
    assert.equal(hostFromUrl(url), null);
  }
});

test('normalizeDomain accepts what people type and rejects the rest', () => {
  for (const input of ['example.com', ' Example.com ', '*.example.com', 'https://www.example.com/x', 'example.com:80/y']) {
    assert.equal(normalizeDomain(input), 'example.com', input);
  }
  assert.equal(normalizeDomain('bücher.de'), 'xn--bcher-kva.de');
  for (const input of ['', '   ', 'two words', '***', 'a..b', '-a.com', 'ftp://a.com', 'javascript:alert(1)', null]) {
    assert.equal(normalizeDomain(input), null, String(input));
  }
});

test('rules match a domain and its subdomains only', () => {
  assert.ok(matchesDomain('m.youtube.com', 'youtube.com'));
  assert.ok(!matchesDomain('netflix.com', 'x.com'));
  assert.ok(!matchesDomain('youtube.com.evil.net', 'youtube.com'));
  assert.ok(!matchesDomain('example.com', 'com'));
});

test('dates use the local calendar', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.ok(isDayKey('2024-02-29'));
  assert.ok(!isDayKey('2026-02-30'));
  assert.deepEqual(recentDays(3, new Date(2026, 2, 1)), ['2026-02-27', '2026-02-28', '2026-03-01']);
  assert.deepEqual(recentDays(2, new Date(2026, 2, 1), 2), ['2026-02-26', '2026-02-27']);
});

test('time that crosses midnight is split between days', () => {
  const start = new Date(2026, 4, 1, 23, 59, 50).getTime();
  assert.deepEqual(splitByDay(start, 30), [
    { day: '2026-05-01', seconds: 10 },
    { day: '2026-05-02', seconds: 20 },
  ]);
  assert.deepEqual(splitByDay(start, 0), []);
});

test('durations are readable', () => {
  assert.deepEqual([0, 59, 60, 3600, 3900].map(formatDuration), ['0s', '59s', '1m', '1h', '1h 5m']);
  assert.equal(formatCountdown(61_000), '1:01');
  assert.equal(formatCountdown(3_661_000), '1:01:01');
});

test('settings are repaired whatever is stored', () => {
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULT_SETTINGS });
  const s = normalizeSettings({
    chartLimit: -5,
    blocklist: ['x.com', 'https://X.com', '***', 4],
    limits: { 'a.com': 30, 'b.com': 0, '??': 5 },
    paused: 'yes',
    focusMode: 'nope',
  });
  assert.equal(s.chartLimit, 7);
  assert.deepEqual(s.blocklist, ['x.com']);
  assert.deepEqual(s.limits, { 'a.com': 30 });
  assert.equal(s.paused, false);
  assert.equal(s.focusMode, 'block');
});

test('number fields reject anything but whole numbers in range', () => {
  assert.equal(parseInRange('12', 'chartLimit'), 12);
  for (const bad of ['-5', '0', '51', '1.5', '1e1', '', 'abc']) assert.equal(parseInRange(bad, 'chartLimit'), null, bad);
});

const usage = {
  '2026-05-01': { 'a.com': 100, 'b.com': 50 },
  '2026-05-02': { 'a.com': 200, 'c.com': 10, 'mail.b.com': 5 },
};

test('summaries add up in every mode', () => {
  const today = summarize(usage, { mode: 'today', today: '2026-05-02', limit: 1 });
  assert.deepEqual(today.rows, [{ host: 'a.com', seconds: 200 }]);
  assert.deepEqual([today.other, today.otherCount, today.total], [15, 2, 215]);
  const average = summarize(usage, { mode: 'average', today: '2026-05-02', limit: 10 });
  assert.equal(average.total, 182.5);
  assert.equal(average.rows[0].seconds, 150);
  const all = summarize(usage, { mode: 'all', today: '2026-05-02', limit: 10 });
  assert.deepEqual([all.total, all.activeDays, all.other], [365, 2, 0]);
  assert.equal(summarize({}, { mode: 'average', today: '2026-05-02', limit: 7 }).total, 0);
});

test('ignored sites are hidden and empty days dropped', () => {
  assert.deepEqual(withoutIgnored({ d1: { 'a.com': 1 }, d2: { 'a.com': 1, 'c.com': 2 } }, ['a.com']), { d2: { 'c.com': 2 } });
  assert.equal(siteTotals(usage)[0].days, 2);
});

test('blocking rules', () => {
  const now = 1_000;
  const check = (host, settings, focus = null, todaySites = {}) =>
    evaluate(host, { settings: normalizeSettings(settings), focus, todaySites, now })?.reason ?? null;
  const block = { endsAt: 2_000, mode: 'block' };
  const allow = { endsAt: 2_000, mode: 'allow' };

  assert.equal(check('m.x.com', { blocklist: ['x.com'] }), 'blocklist');
  assert.equal(check('netflix.com', { blocklist: ['x.com'] }), null);
  assert.equal(check('x.com', { blocklist: ['x.com'], blockWhen: 'focus' }), null);
  assert.equal(check('x.com', { blocklist: ['x.com'], blockWhen: 'focus' }, block), 'focus-block');
  assert.equal(check('x.com', { blocklist: ['x.com'], blockWhen: 'focus' }, { ...block, endsAt: 999 }), null);
  assert.equal(check('docs.a.com', { allowlist: ['a.com'] }, allow), null);
  assert.equal(check('b.com', { allowlist: ['a.com'] }, allow), 'focus-allow');
  assert.equal(check('a.com', { allowlist: ['a.com'], blocklist: ['a.com'] }, allow), 'blocklist');
  assert.equal(check('a.com', { limits: { 'a.com': 1 } }, null, { 'a.com': 30, 'm.a.com': 30 }), 'limit');
  assert.equal(check('a.com', { limits: { 'a.com': 1 } }, null, { 'a.com': 59 }), null);
  assert.equal(check(null, { allowlist: ['a.com'] }, allow), null);
});

test('limit warnings', () => {
  const [limit] = limitsFor('a.com', { 'a.com': 30 }, { 'a.com': 1500 });
  assert.deepEqual(limit, { domain: 'a.com', minutes: 30, remaining: 300 });
  assert.ok(shouldWarn(limit));
  assert.ok(!shouldWarn({ minutes: 30, remaining: 301 }));
  assert.ok(!shouldWarn({ minutes: 5, remaining: 200 }));
  assert.ok(!shouldWarn({ minutes: 30, remaining: 0 }));
});

test('backups round-trip', () => {
  const settings = normalizeSettings({ blocklist: ['x.com'] });
  assert.deepEqual(parseBackup(toJson({ usage, settings })), { usage, settings, skipped: 0 });
  assert.deepEqual(mergeUsage(usage, usage), usage);
  assert.equal(mergeUsage(usage, { '2026-05-01': { 'a.com': 500 } })['2026-05-01']['a.com'], 500);
  assert.match(toCsv({ d: { '=cmd("a",1)': 5 } }), /d,"'=cmd\(""a"",1\)",5/);
  assert.match(toCsv(usage), /^date,site,seconds\r\n2026-05-01,a\.com,100\r\n/);
});

test('bad backups are rejected or cleaned', () => {
  assert.throws(() => parseBackup('{'), /not valid JSON/);
  assert.throws(() => parseBackup('null'), /not a Focii backup/);
  assert.throws(() => parseBackup('{"app":"focii","format":9,"usage":{}}'), /different version/);
  const dirty = { app: 'focii', format: 1, usage: { nope: {}, '2026-05-01': { 'a.com': 5, '=cmd()': 5, 'b.com': -1, 'c.com': '9' } } };
  assert.deepEqual(parseBackup(JSON.stringify(dirty)), { usage: { '2026-05-01': { 'a.com': 5 } }, settings: null, skipped: 4 });
});
