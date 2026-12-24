// Decides whether a site is blocked right now, and why.

import { matchesAny, matchesDomain } from './domains.js';
import { secondsForDomain } from './usage.js';

export function isFocusActive(focus, now = Date.now()) {
  return Boolean(focus && focus.endsAt > now);
}

/** Every daily limit covering this host, with the least time remaining first. */
export function limitsFor(host, limits, todaySites) {
  return Object.entries(limits)
    .filter(([domain]) => matchesDomain(host, domain))
    .map(([domain, minutes]) => ({
      domain,
      minutes,
      remaining: Math.max(0, minutes * 60 - secondsForDomain(todaySites, domain)),
    }))
    .sort((a, b) => a.remaining - b.remaining);
}

/**
 * Returns null when allowed, otherwise { reason, limit? }.
 * A permanent block always wins, even over a focus session's allowed sites.
 */
export function evaluate(host, { settings, focus, todaySites, now = Date.now() }) {
  if (!host) return null;
  const listed = matchesAny(host, settings.blocklist);
  if (listed && settings.blockWhen === 'always') return { reason: 'blocklist' };

  if (isFocusActive(focus, now)) {
    if (focus.mode === 'block' && listed) return { reason: 'focus-block' };
    if (focus.mode === 'allow' && !matchesAny(host, settings.allowlist)) {
      return { reason: 'focus-allow' };
    }
  }

  const [limit] = limitsFor(host, settings.limits, todaySites);
  return limit && limit.remaining === 0 ? { reason: 'limit', limit } : null;
}

/** Warn 5 minutes before a limit, or 1 minute before when the limit itself is short. */
export function shouldWarn({ minutes, remaining }) {
  if (remaining <= 0 || minutes <= 1) return false;
  return remaining <= (minutes > 10 ? 300 : 60);
}
