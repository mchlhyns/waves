#!/bin/sh
# Build Chrome and Firefox packages into dist/.
set -e
cd "$(dirname "$0")"

FILES="background.js content.js popup.html popup.js popup.css icon16.png icon28.png icon48.png icon128.png"

rm -rf dist
mkdir -p dist/chrome dist/firefox

cp $FILES dist/chrome/
cp manifest.json dist/chrome/manifest.json

cp $FILES dist/firefox/
cp manifest.firefox.json dist/firefox/manifest.json

(cd dist/chrome && zip -qr ../waves-chrome.zip .)
(cd dist/firefox && zip -qr ../waves-firefox.zip .)

echo "Built dist/waves-chrome.zip and dist/waves-firefox.zip"
