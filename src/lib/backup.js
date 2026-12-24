// Export and import formats.

import { normalizeDomain } from './domains.js';
import { normalizeSettings } from './settings.js';
import { isDayKey } from './time.js';

const FORMAT = 1;

export function toJson({ usage, settings }, now = new Date()) {
  const data = { app: 'focii', format: FORMAT, exportedAt: now.toISOString(), settings, usage };
  return JSON.stringify(data, null, 2);
}

// Unusual hostnames are possible in URLs; stop spreadsheets from running one as a formula.
function csvCell(text) {
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(usage) {
  const rows = Object.keys(usage)
    .sort()
    .flatMap((day) =>
      Object.entries(usage[day])
        .sort(([, a], [, b]) => b - a)
        .map(([host, seconds]) => `${day},${csvCell(host)},${seconds}`),
    );
  return ['date,site,seconds', ...rows].join('\r\n') + '\r\n';
}

/** Parse and validate a JSON backup. Throws an Error with a readable message. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (data?.app !== 'focii' || typeof data.usage !== 'object' || !data.usage) {
    throw new Error('That file is not a Focii backup.');
  }
  if (data.format !== FORMAT) {
    throw new Error('That backup was made by a different version of Focii.');
  }

  const usage = {};
  let skipped = 0;
  for (const [day, sites] of Object.entries(data.usage)) {
    if (!isDayKey(day) || !sites || typeof sites !== 'object') {
      skipped += 1;
      continue;
    }
    const valid = [];
    for (const [host, seconds] of Object.entries(sites)) {
      const ok =
        normalizeDomain(host) === host &&
        Number.isInteger(seconds) &&
        seconds > 0 &&
        seconds <= 90000; // a 25-hour day, when clocks go back
      if (ok) valid.push([host, seconds]);
      else skipped += 1;
    }
    if (valid.length) usage[day] = Object.fromEntries(valid);
  }
  return {
    usage,
    settings: data.settings ? normalizeSettings(data.settings) : null,
    skipped,
  };
}

/** Combine two usage sets. The larger value wins, so importing twice changes nothing. */
export function mergeUsage(current, incoming) {
  const merged = { ...current };
  for (const [day, sites] of Object.entries(incoming)) {
    const target = { ...merged[day] };
    for (const [host, seconds] of Object.entries(sites)) {
      target[host] = Math.max(Object.hasOwn(target, host) ? target[host] : 0, seconds);
    }
    merged[day] = target;
  }
  return merged;
}
