# Waves

Browser extension that saves images to your Currents gallery via the AT Protocol.

Works in Chrome and Firefox from the same codebase — only the manifest differs:

- `manifest.json` — Chrome (MV3, background service worker)
- `manifest.firefox.json` — Firefox (MV3, background event page + gecko ID)

## Build

```sh
./build.sh
```

Produces unpacked extensions in `dist/chrome/` and `dist/firefox/`, plus
`dist/waves-chrome.zip` and `dist/waves-firefox.zip` for store submission.

## Load for development

**Chrome:** `chrome://extensions` → enable Developer mode → "Load unpacked" →
select `dist/chrome/` (or the repo root, which uses the Chrome manifest).

**Firefox:** `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on…" →
select `dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox
closes; for a persistent install the zip must be signed via
[addons.mozilla.org](https://addons.mozilla.org/developers/) (unlisted
self-distribution works too).

Note: Firefox treats host permissions as optional, so the extension asks for
"Access your data for all websites" on first login/save — this is needed for the
background script to download image bytes from art-site CDNs.
