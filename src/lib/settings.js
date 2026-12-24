// The settings shape, its defaults, and validation of anything read or imported.

import { normalizeDomain } from './domains.js';

export const RANGES = {
  chartLimit: [1, 50],
  limitMinutes: [1, 1440],
  breakMinutes: [5, 240],
  focusMinutes: [1, 240],
};

export const DEFAULT_SETTINGS = Object.freeze({
  paused: false,
  showBadge: true,
  chartLimit: 7,
  blocklist: [],
  blockWhen: 'always', // 'always' | 'focus'
  allowlist: [],
  ignorelist: [],
  limits: {}, // domain -> minutes per day
  focusMinutes: 25,
  focusMode: 'block', // 'block' | 'allow'
  breaksEnabled: false,
  breakMinutes: 50,
});

/** Whole number within the named range, or null. */
export function parseInRange(value, name) {
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  const [min, max] = RANGES[name];
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function domainList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(normalizeDomain).filter(Boolean))].sort();
}

function limitMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const entries = Object.entries(value)
    .map(([domain, minutes]) => [normalizeDomain(domain), parseInRange(minutes, 'limitMinutes')])
    .filter(([domain, minutes]) => domain && minutes)
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

/** Always returns a complete, valid settings object, whatever it is given. */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const bool = (key) => (typeof s[key] === 'boolean' ? s[key] : d[key]);
  const oneOf = (key, options) => (options.includes(s[key]) ? s[key] : d[key]);
  const number = (key) => parseInRange(s[key], key) ?? d[key];
  return {
    paused: bool('paused'),
    showBadge: bool('showBadge'),
    chartLimit: number('chartLimit'),
    blocklist: domainList(s.blocklist),
    blockWhen: oneOf('blockWhen', ['always', 'focus']),
    allowlist: domainList(s.allowlist),
    ignorelist: domainList(s.ignorelist),
    limits: limitMap(s.limits),
    focusMinutes: number('focusMinutes'),
    focusMode: oneOf('focusMode', ['block', 'allow']),
    breaksEnabled: bool('breaksEnabled'),
    breakMinutes: number('breakMinutes'),
  };
}
