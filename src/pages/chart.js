// Column chart of time per day.

import { dateFromKey, formatDuration } from '../lib/time.js';
import { h, s } from './dom.js';

const HEIGHT = 240;
const MARGIN = { top: 12, right: 20, bottom: 28, left: 44 };
const MAX_COLUMN = 24;
const MINUTE = 60;
const HOUR = 3600;
const STEPS = [MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR];

const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export const formatDay = (day) => longDate.format(dateFromKey(day));

function column(x, y, width, height) {
  const r = Math.min(4, height, width / 2);
  return `M${x},${y + height}V${y + r}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}V${y + height}Z`;
}

/** @param {{ day: string, seconds: number }[]} data oldest first */
export function drawChart(container, data) {
  const width = Math.max(280, container.clientWidth);
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const longest = Math.max(...data.map((d) => d.seconds), 1);
  const step = STEPS.find((candidate) => longest / candidate <= 4) ?? STEPS.at(-1);
  const top = Math.ceil(longest / step) * step;
  const yOf = (seconds) => MARGIN.top + plotHeight * (1 - seconds / top);
  const band = plotWidth / data.length;
  const barWidth = Math.min(MAX_COLUMN, band - 2);

  const svg = s('svg', {
    viewBox: `0 0 ${width} ${HEIGHT}`,
    height: HEIGHT,
    role: 'group',
    'aria-label': 'Time per day. Use the arrow keys to move between days.',
  });
  for (let value = 0; value <= top; value += step) {
    const y = yOf(value);
    svg.append(
      s('line', { class: value ? 'grid' : 'axis', x1: MARGIN.left, x2: width - MARGIN.right, y1: y, y2: y }),
      s('text', { x: MARGIN.left - 8, y: y + 4, 'text-anchor': 'end' }, value ? formatDuration(value) : '0'),
    );
  }

  const tooltip = h('div', { id: 'tooltip', hidden: true, 'aria-hidden': 'true' });
  const labelEvery = Math.ceil(data.length / Math.min(data.length, Math.floor(plotWidth / 56)));
  const format = data.length > 7 ? shortDate : weekday;

  const columns = data.map(({ day, seconds }, i) => {
    const center = MARGIN.left + band * (i + 0.5);
    const y = yOf(seconds);
    const fromEnd = data.length - 1 - i; // always label the latest day
    if (fromEnd % labelEvery === 0) {
      svg.append(s('text', { x: center, y: HEIGHT - 8, 'text-anchor': 'middle' }, format.format(dateFromKey(day))));
    }
    const group = s('g', {
      class: 'column',
      role: 'img',
      tabindex: fromEnd === 0 ? 0 : -1,
      'aria-label': `${formatDay(day)}: ${formatDuration(seconds)}`,
    });
    group.append(s('rect', { class: 'hit', x: center - band / 2, y: MARGIN.top, width: band, height: plotHeight }));
    if (seconds > 0) {
      const height = Math.max(1, MARGIN.top + plotHeight - y);
      group.append(s('path', { class: 'mark', d: column(center - barWidth / 2, MARGIN.top + plotHeight - height, barWidth, height) }));
    }

    const show = () => {
      tooltip.replaceChildren(h('strong', {}, formatDuration(seconds)), h('span', { class: 'muted small' }, formatDay(day)));
      tooltip.hidden = false;
      const left = Math.min(Math.max(0, center - tooltip.offsetWidth / 2), width - tooltip.offsetWidth);
      tooltip.style.transform = `translate(${left}px, ${Math.max(0, y - tooltip.offsetHeight - 8)}px)`;
    };
    const hide = () => (tooltip.hidden = true);
    group.addEventListener('pointerenter', show);
    group.addEventListener('pointerleave', hide);
    group.addEventListener('focus', show);
    group.addEventListener('blur', hide);
    return group;
  });

  svg.addEventListener('keydown', (event) => {
    const current = columns.indexOf(event.target);
    const target = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: columns.length - 1 }[event.key];
    if (current < 0 || !columns[target]) return;
    event.preventDefault();
    columns[current].setAttribute('tabindex', -1);
    columns[target].setAttribute('tabindex', 0);
    columns[target].focus();
  });

  svg.append(...columns);
  container.replaceChildren(svg, tooltip);
}
