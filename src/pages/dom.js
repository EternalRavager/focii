// Small helpers shared by the extension's pages.

/** Create an element. Text is always inserted as text, never parsed as HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.filter((child) => child !== null && child !== undefined));
  return el;
}

export function s(tag, attributes = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

export const $ = (id) => document.getElementById(id);

/** Ask the service worker to credit time up to now. Pages still work if it cannot. */
export async function requestSync() {
  try {
    await chrome.runtime.sendMessage({ type: 'sync' });
  } catch (error) {
    console.debug('Focii: showing the last saved numbers.', error);
  }
}

/** Run `render` now and whenever matching saved data changes. */
export function renderOnChange(render, matches = () => true) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(matches)) render();
  });
  return render();
}

export function percent(part, whole) {
  if (!whole) return '0%';
  const value = (part / whole) * 100;
  return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`;
}
