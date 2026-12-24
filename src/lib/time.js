// Local-calendar helpers and duration formatting.

const pad = (n) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD, independent of the browser's locale. */
export function dayKey(time = Date.now()) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isDayKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return dayKey(dateFromKey(value)) === value;
}

export function dateFromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function nextMidnight(time) {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** The `count` day keys ending `offset` days before today, oldest first. */
export function recentDays(count, now = Date.now(), offset = 0) {
  const d = new Date(now);
  return Array.from({ length: count }, (_, i) =>
    dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset - (count - 1 - i))),
  );
}

/** Divide `seconds` starting at `start` between the calendar days they fall on. */
export function splitByDay(start, seconds) {
  const parts = [];
  let time = start;
  let left = seconds;
  while (left > 0) {
    const untilMidnight = Math.max(1, Math.ceil((nextMidnight(time) - time) / 1000));
    const take = Math.min(left, untilMidnight);
    parts.push({ day: dayKey(time), seconds: take });
    left -= take;
    time += take * 1000;
  }
  return parts;
}

/** "45s", "12m", "1h 5m" */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "24:59" or "1:04:59" */
export function formatCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
