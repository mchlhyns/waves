# Build Chrome and Firefox packages into dist\ (Windows equivalent of build.sh).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$files = 'background.js', 'content.js', 'popup.html', 'popup.js', 'popup.css',
         'icon16.png', 'icon28.png', 'icon48.png', 'icon128.png'

if (Test-Path dist) { Remove-Item dist -Recurse -Force }
New-Item -ItemType Directory -Path dist\chrome, dist\firefox | Out-Null

Copy-Item $files dist\chrome\
Copy-Item manifest.json dist\chrome\manifest.json

Copy-Item $files dist\firefox\
Copy-Item manifest.firefox.json dist\firefox\manifest.json

Compress-Archive -Path dist\chrome\* -DestinationPath dist\waves-chrome.zip
Compress-Archive -Path dist\firefox\* -DestinationPath dist\waves-firefox.zip

Write-Host 'Built dist\waves-chrome.zip and dist\waves-firefox.zip'
