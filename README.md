# Focii

A Chrome extension that shows where your time on the web goes, sets daily limits, and blocks distractions while you focus. Everything stays on your device: Focii makes no network requests.

## Features

- **Time per site** for today, your daily average, and all time, with today's minutes on the toolbar icon
- **Stats** with 7- and 30-day trends
- **Block list** that applies always or only during focus sessions
- **Focus sessions** of 1 to 240 minutes that block your list, or allow only the sites you choose
- **Daily limits** per site, with a warning before time runs out
- **Break reminders** at an interval you set
- **Export** to JSON or CSV, and import from JSON

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder (the one containing `manifest.json`).
3. Pin Focii from the puzzle-piece menu.

Requires Chrome 120 or later. There is no build step. After changing the code, click the reload icon on the Focii card.

| Shortcut | Action |
|---|---|
| Alt+Shift+F | Open Focii |
| Alt+Shift+O | Pause or resume tracking |

Change these at `chrome://extensions/shortcuts`.

## How it behaves

- Time counts when Chrome is the focused app and you have used the computer in the last minute. A tab playing audio counts without input, unless the screen is locked.
- A rule for `example.com` also covers its subdomains, but not `notexample.com`.
- The block list wins over the allowed sites when it is set to **Always**.
- Pausing stops time tracking only. Blocked sites stay blocked.
- Ignoring a site hides its history without deleting it. You can delete it in Options.
- A blocked site may receive a request before Focii redirects the tab.
- Focii does not run in Incognito windows.

## Permissions

| Permission | Why |
|---|---|
| `tabs`, `webNavigation` | See which site is open, and redirect blocked ones. Chrome describes this as "Read your browsing history". |
| `idle` | Stop counting when you step away |
| `alarms` | Save progress every 30 seconds and end focus sessions on time |
| `notifications` | Limit warnings, break reminders, and the end of a focus session |
| `storage` | Keep your history and settings on this device |

Focii does not ask for access to page content.

## Development

```
src/background/   service worker: tracking, blocking, notifications
src/lib/          shared logic; storage.js is the only module that touches saved data
src/pages/        popup, stats, options and blocked pages
tests/            unit tests
```

Run the tests with `npm test`. They need Node 24.5 or later and have no dependencies to install.

See [CHANGELOG.md](CHANGELOG.md) for what changed.
