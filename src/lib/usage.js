// Pure calculations over usage data: { "YYYY-MM-DD": { host: seconds } }.

import { matchesAny, matchesDomain } from './domains.js';

const sum = (values) => values.reduce((a, b) => a + b, 0);

/** Usage without ignored sites, and without days that end up empty. */
export function withoutIgnored(usage, ignorelist) {
  const result = {};
  for (const [day, sites] of Object.entries(usage)) {
    const kept = Object.entries(sites).filter(([host, s]) => s > 0 && !matchesAny(host, ignorelist));
    if (kept.length) result[day] = Object.fromEntries(kept);
  }
  return result;
}

/** Totals per site over the given days (default: all), longest first. */
export function siteTotals(usage, days = Object.keys(usage)) {
  const totals = new Map();
  for (const day of days) {
    for (const [host, seconds] of Object.entries(usage[day] ?? {})) {
      const site = totals.get(host) ?? { host, seconds: 0, days: 0 };
      site.seconds += seconds;
      site.days += 1;
      totals.set(host, site);
    }
  }
  return [...totals.values()].sort((a, b) => b.seconds - a.seconds || a.host.localeCompare(b.host));
}

export function dayTotal(usage, day) {
  return sum(Object.values(usage[day] ?? {}));
}

/** What the popup lists: the top sites, the remainder as `other`, and the total. */
export function summarize(usage, { mode, today, limit }) {
  const days = mode === 'today' ? [today] : Object.keys(usage);
  const activeDays = days.filter((day) => dayTotal(usage, day) > 0).length;
  const divisor = mode === 'average' ? Math.max(1, activeDays) : 1;
  const sites = siteTotals(usage, days);
  const total = sum(sites.map((s) => s.seconds)) / divisor;
  const rows = sites
    .slice(0, limit)
    .map(({ host, seconds }) => ({ host, seconds: seconds / divisor }));
  return {
    rows,
    total,
    other: Math.max(0, total - sum(rows.map((r) => r.seconds))),
    otherCount: Math.max(0, sites.length - limit),
    activeDays,
  };
}

/** Seconds spent today on a domain, including its subdomains. */
export function secondsForDomain(sites, domain) {
  return sum(
    Object.entries(sites ?? {})
      .filter(([host]) => matchesDomain(host, domain))
      .map(([, seconds]) => seconds),
  );
}
