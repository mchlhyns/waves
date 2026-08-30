// Parker popup script

let currentImageUrl = null;
let currentAvatarUrl = null;
let collectionsLoaded = false;

// ── Messaging ─────────────────────────────────────────────────────────────────

function send(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, response => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (response?.error) return reject(new Error(response.error));
      resolve(response);
    });
  });
}

// Firefox MV3 treats host_permissions as optional (not granted at install), and the
// background script needs them to fetch image bytes cross-origin. Request them during
// a user gesture; in Chrome they're granted at install so this resolves silently.
async function ensureHostPermissions() {
  try {
    const ext = typeof browser !== 'undefined' ? browser : chrome;
    await ext.permissions.request({ origins: ['https://*/*', 'http://*/*'] });
  } catch {}
}

// ── State helpers ─────────────────────────────────────────────────────────────

const states = ['loading', 'login', 'settings', 'form', 'success', 'error'];
function showState(name) {
  for (const s of states) {
    document.getElementById(`state-${s}`).classList.toggle('hidden', s !== name);
  }
  document.getElementById('settings-icon').classList.toggle('hidden', name !== 'form');
}

function showError(msg) {
  document.getElementById('global-error-msg').textContent = msg;
  showState('error');
}

// ── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  showState('loading');

  let state;
  try {
    state = await send({ action: 'getState' });
  } catch (err) {
    showError(err.message);
    return;
  }

  if (!state.session?.accessJwt) {
    // Pre-fill PDS if we have settings
    if (state.settings?.pdsUrl) {
      document.getElementById('login-pds').value = state.settings.pdsUrl;
    }
    showState('login');
    return;
  }

  await loadForm(state);
});

// ── Load form (after login or on init) ────────────────────────────────────────

async function loadForm(state) {
  showState('loading');

  // Check for a pending image from a right-click context menu action
  let pendingImage = null;
  try {
    const result = await chrome.storage.session.get('parkerPendingImage');
    if (result.parkerPendingImage) {
      pendingImage = result.parkerPendingImage;
      await chrome.storage.session.remove('parkerPendingImage');
    }
  } catch {}

  // Always extract page data — needed for artist name and avatar even when image came from right-click
  let pageData = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    } catch {}

    pageData = await new Promise(resolve => {
      chrome.tabs.sendMessage(tab.id, { action: 'extractData' }, response => {
        if (chrome.runtime.lastError) resolve(null);
        else if (response?.error) resolve(null);
        else resolve(response);
      });
    });
  } catch {}

  // Prefer context menu image over auto-extracted image
  const imageUrl = pendingImage?.imageUrl || pageData?.imageUrl || null;
  const sourceUrl = pendingImage?.sourceUrl || pageData?.sourceUrl || '';
  const artist = pageData?.artist || '';

  // Pre-populate form
  if (artist) document.getElementById('artist-input').value = artist;
  if (sourceUrl) document.getElementById('source-input').value = sourceUrl;

  currentAvatarUrl = pageData?.avatarUrl || null;
  const artistAvatarEl = document.getElementById('artist-avatar');
  if (currentAvatarUrl) {
    artistAvatarEl.src = currentAvatarUrl;
    artistAvatarEl.classList.remove('hidden');
  } else {
    artistAvatarEl.classList.add('hidden');
  }

  if (imageUrl) {
    currentImageUrl = imageUrl;
    showPreview(imageUrl);
    document.getElementById('no-image-wrap').classList.add('hidden');
  } else {
    currentImageUrl = null;
    document.getElementById('preview-wrap').classList.add('hidden');
    document.getElementById('no-image-wrap').classList.remove('hidden');
  }

  // Pre-fill settings-pds from stored settings
  if (state?.settings?.pdsUrl) {
    document.getElementById('settings-pds').value = state.settings.pdsUrl;
  }

  await loadCollections();
  showState('form');
}

function showPreview(url) {
  const wrap = document.getElementById('preview-wrap');
  const img = document.getElementById('preview-img');

  // For Pixiv, show via proxy
  let displayUrl = url;
  if (url.includes('pximg.net')) {
    displayUrl = url.replace(/https?:\/\/i\.pximg\.net/, 'https://i.pixiv.cat');
  }

  img.src = displayUrl;
  img.onerror = () => wrap.classList.add('hidden');
  wrap.classList.remove('hidden');
}

// ── Login form ────────────────────────────────────────────────────────────────

document.getElementById('toggle-pds').addEventListener('click', e => {
  e.preventDefault();
  const wrap = document.getElementById('login-pds-wrap');
  const hidden = wrap.classList.toggle('hidden');
  e.target.textContent = hidden ? 'Custom PDS?' : 'Hide';
});

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  ensureHostPermissions();
  const errorEl = document.getElementById('login-error');
  errorEl.classList.add('hidden');

  const handle = document.getElementById('login-handle').value.trim();
  const password = document.getElementById('login-password').value;
  const pdsUrl = (document.getElementById('login-pds').value.trim() || 'https://bsky.social').replace(/\/$/, '');

  const btn = document.getElementById('login-submit');
  btn.disabled = true;
  btn.textContent = 'Logging in…';

  try {
    // Save PDS setting
    await send({ action: 'saveSettings', settings: { pdsUrl } });
    await send({ action: 'login', handle, password, pdsUrl });
    const state = await send({ action: 'getState' });
    await loadForm(state);
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'Log in';
  }
});

// ── Manual image URL + preview ────────────────────────────────────────────────

document.getElementById('preview-btn').addEventListener('click', () => {
  const url = document.getElementById('manual-url').value.trim();
  if (!url) return;
  currentImageUrl = url;
  showPreview(url);
});

// ── Collections ───────────────────────────────────────────────────────────────

async function loadCollections() {
  if (collectionsLoaded) return;
  const select = document.getElementById('collection-select');
  select.disabled = true;
  try {
    const res = await send({ action: 'listCurrentsCollections' });
    const records = res.records ?? [];
    for (const record of records) {
      const name = record.value.name || record.uri.split('/').pop();
      const opt = document.createElement('option');
      opt.value = JSON.stringify({ uri: record.uri, cid: record.cid });
      opt.textContent = name;
      select.appendChild(opt);
    }
    if (records.length > 0) {
      select.value = JSON.stringify({ uri: records[0].uri, cid: records[0].cid });
    }
    collectionsLoaded = true;
  } catch {
    // silently leave just the "None" option
  } finally {
    select.disabled = false;
  }
}

// ── Save form ─────────────────────────────────────────────────────────────────

document.getElementById('save-form').addEventListener('submit', async e => {
  e.preventDefault();
  await ensureHostPermissions();
  const errorEl = document.getElementById('save-error');
  errorEl.classList.add('hidden');

  const imageUrl = currentImageUrl || document.getElementById('manual-url').value.trim();
  if (!imageUrl) {
    errorEl.textContent = 'No image selected.';
    errorEl.classList.remove('hidden');
    return;
  }

  const artist = document.getElementById('artist-input').value.trim();
  const sourceUrl = document.getElementById('source-input').value.trim();
  const raw = document.getElementById('collection-select').value;
  const collection = raw ? JSON.parse(raw) : null;

  const btn = document.getElementById('save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  try {
    await send({ action: 'saveImage', imageUrl, artist, sourceUrl, avatarUrl: currentAvatarUrl || undefined, collection });
    document.querySelector('.success-message').textContent = 'Saved to Currents!';
    showState('success');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'Save to Currents';
  }
});

// ── Settings ──────────────────────────────────────────────────────────────────

document.getElementById('settings-icon').addEventListener('click', () => showState('settings'));

document.getElementById('settings-form').addEventListener('submit', async e => {
  e.preventDefault();
  const pdsUrl = (document.getElementById('settings-pds').value.trim() || 'https://bsky.social').replace(/\/$/, '');
  await send({ action: 'saveSettings', settings: { pdsUrl } });
  showState('form');
});

document.getElementById('settings-cancel').addEventListener('click', () => showState('form'));

document.getElementById('logout-btn').addEventListener('click', async () => {
  await send({ action: 'logout' });
  showState('login');
});

// ── Success / Error buttons ───────────────────────────────────────────────────

document.getElementById('done-btn').addEventListener('click', () => window.close());
document.getElementById('close-btn').addEventListener('click', () => window.close());
