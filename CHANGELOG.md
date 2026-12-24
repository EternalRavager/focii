# Changelog

## 2.0.0

A rebuild on Manifest V3. Version 1.0 cannot run in Chrome 139 or later. Data from 1.0 is not imported.

### Added

- Working site blocking, with a page that explains why a site is blocked
- Focus sessions that block your list or allow only chosen sites
- Daily limits with a warning
- Stats page with 7- and 30-day trends, replacing sample data
- JSON and CSV export, and JSON import
- Block, ignore and pause controls in the popup
- Dark mode, keyboard shortcuts, and keyboard and screen-reader support
- Unit tests

### Changed

- The background page is now a service worker that keeps its place when Chrome stops it
- History is stored per day in `chrome.storage.local`
- The idle threshold is 60 seconds instead of 30
- Ignoring a site hides its history instead of deleting it
- Charts are drawn locally instead of by Google Charts
- Quotes were replaced with ones that name their source
- Icons now match their declared sizes

### Fixed

- Time was counted while another app was in front
- Video watched without touching the mouse was not counted
- An entry such as `*.example.com` in the ignore list stopped all tracking
- Ignoring `x.com` also ignored `netflix.com` and deleted its history
- Visiting a local site named like a setting, such as `total`, corrupted data
- Break reminders appeared only while the popup was open
- An invalid chart limit broke the popup
- Site lists could contain duplicates, lose entries, and had no way to remove them
- Clearing data had no confirmation

### Removed

- Access to all websites, `webRequest` and `webRequestBlocking`
- Remote scripts and fonts, `unsafe-eval` and `unsafe-inline`
- Unused pages, styles and screenshot code
