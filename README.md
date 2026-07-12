# Waves

Browser extension that saves images to your Currents gallery via the AT Protocol.

Works in Chrome and Firefox from the same codebase — only the manifest differs:

- `manifest.json` — Chrome (MV3, background service worker)
- `manifest.firefox.json` — Firefox (MV3, background event page + gecko ID)

## Build

macOS / Linux:

```sh
./build.sh
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

Produces unpacked extensions in `dist/chrome/` and `dist/firefox/`, plus
`dist/waves-chrome.zip` and `dist/waves-firefox.zip`.

## Load for development

**Chrome:** `chrome://extensions` → enable Developer mode → "Load unpacked" →
select `dist/chrome/` (or the repo root, which uses the Chrome manifest).

**Firefox:** `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on…" →
select `dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox
closes, so you'll need to reload it each session.

Note: Firefox treats host permissions as optional, so the extension asks for
"Access your data for all websites" on first login/save — this is needed for the
background script to download image bytes from art-site CDNs.
