// A small in-memory stand-in for the chrome.* APIs used by storage.js and the background code.

function storageArea() {
  let data = {};
  const pick = (keys) => {
    if (keys === null || keys === undefined) return data;
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => Object.hasOwn(data, k)).map((k) => [k, data[k]]));
  };
  const tick = () => new Promise((resolve) => setImmediate(resolve)); // expose races
  return {
    async get(keys) {
      await tick();
      return structuredClone(pick(keys));
    },
    async set(items) {
      await tick();
      data = { ...data, ...structuredClone(items) };
    },
    async remove(keys) {
      await tick();
      for (const key of [keys].flat()) delete data[key];
    },
  };
}

export function installFakeChrome() {
  const state = {
    window: { id: 1, focused: true },
    tab: { id: 10, active: true, url: 'https://github.com/', audible: false },
    idle: 'active',
    badge: '',
    notifications: [],
    redirects: [],
  };
  globalThis.chrome = {
    storage: { local: storageArea(), session: storageArea() },
    windows: {
      async getLastFocused() {
        if (!state.window) throw new Error('No window');
        return state.window;
      },
    },
    tabs: {
      query: async () => (state.tab ? [state.tab] : []),
      get: async () => state.tab,
      update: async (id, { url }) => state.redirects.push(url),
    },
    idle: { queryState: async () => state.idle },
    action: {
      setBadgeText: async ({ text }) => void (state.badge = text),
      setBadgeBackgroundColor: async () => {},
    },
    notifications: { create: async (id, options) => state.notifications.push({ id, ...options }) },
    runtime: { getURL: (path) => `chrome-extension://focii/${path}` },
  };
  return state;
}
