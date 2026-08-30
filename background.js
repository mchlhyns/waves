// Parker background service worker — handles AT Protocol API calls.

// ── Storage helpers ───────────────────────────────────────────────────────────

function loadSettings() {
  return new Promise(resolve => {
    chrome.storage.local.get(['parkerSettings', 'parkerSession'], result => {
      resolve({
        settings: result.parkerSettings || null,
        session: result.parkerSession || null,
      });
    });
  });
}

function saveSettings(settings) {
  return new Promise(resolve => chrome.storage.local.set({ parkerSettings: settings }, resolve));
}

function saveSession(session) {
  return new Promise(resolve => chrome.storage.local.set({ parkerSession: session }, resolve));
}

function clearSession() {
  return new Promise(resolve => chrome.storage.local.remove('parkerSession', resolve));
}

// ── JWT helpers ───────────────────────────────────────────────────────────────

function isTokenExpired(jwt) {
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.exp * 1000 < Date.now() + 30_000;
  } catch {
    return true;
  }
}

// ── Session management ────────────────────────────────────────────────────────

async function ensureSession(session, pdsUrl) {
  if (!session?.accessJwt) throw new Error('Not logged in');
  if (!isTokenExpired(session.accessJwt)) return session;
  if (!session.refreshJwt) throw new Error('Session expired. Please log in again.');

  const res = await fetch(`${pdsUrl}/xrpc/com.atproto.server.refreshSession`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.refreshJwt}` },
  });

  if (!res.ok) {
    await clearSession();
    throw new Error('Session expired. Please log in again.');
  }

  const data = await res.json();
  const newSession = { ...session, ...data };
  await saveSession(newSession);
  return newSession;
}

// ── AT Protocol calls ─────────────────────────────────────────────────────────

async function login(handle, password, pdsUrl) {
  const res = await fetch(`${pdsUrl}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Login failed: ${res.status}`);
  }

  const session = await res.json();
  await saveSession(session);
  return session;
}

async function fetchImageBytes(imageUrl) {
  // Pixiv images require a Referer header — use the pixiv.cat proxy
  let fetchUrl = imageUrl;
  if (imageUrl.includes('pximg.net')) {
    fetchUrl = imageUrl.replace(/https?:\/\/i\.pximg\.net/, 'https://i.pixiv.cat');
  }

  const res = await fetch(fetchUrl);
  if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);

  const blob = await res.blob();
  const buffer = await blob.arrayBuffer();
  const mimeType = blob.type || 'image/jpeg';
  return { buffer, mimeType };
}

async function uploadBlob(buffer, mimeType, accessJwt, pdsUrl) {
  const res = await fetch(`${pdsUrl}/xrpc/com.atproto.repo.uploadBlob`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessJwt}`,
      'Content-Type': mimeType,
    },
    body: buffer,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Upload failed: ${res.status}`);
  }

  return res.json(); // { blob: { $type, ref, mimeType, size } }
}

async function listCurrentsCollections(session, pdsUrl) {
  const url = `${pdsUrl}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(session.did)}&collection=is.currents.feed.collection&limit=100`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${session.accessJwt}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Failed to list collections: ${res.status}`);
  }
  return res.json();
}

async function createCurrentsRecord(blobRef, { artist, sourceUrl, collection }, session, pdsUrl) {
  const content = {
    $type: 'is.currents.content.image',
    image: blobRef,
  };
  if (artist || sourceUrl) {
    content.attribution = {};
    if (artist) content.attribution.credit = artist;
    if (sourceUrl) content.attribution.url = sourceUrl;
  }

  const record = {
    $type: 'is.currents.feed.save',
    content,
    createdAt: new Date().toISOString(),
  };
  if (sourceUrl) record.originUrl = sourceUrl;
  if (collection) record.collection = collection;

  const res = await fetch(`${pdsUrl}/xrpc/com.atproto.repo.createRecord`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ repo: session.did, collection: 'is.currents.feed.save', record }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Create record failed: ${res.status}`);
  }

  return res.json();
}

// ── Context menu ─────────────────────────────────────────────────────────────

function registerContextMenu() {
  // removeAll first: Firefox event pages don't persist menus across restarts,
  // and re-creating an existing id throws in both browsers
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'save-to-parker',
      title: 'Save with Waves',
      contexts: ['image'],
    });
  });
}

chrome.runtime.onInstalled.addListener(registerContextMenu);
chrome.runtime.onStartup.addListener(registerContextMenu);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'save-to-parker') return;

  await chrome.storage.session.set({
    parkerPendingImage: {
      imageUrl: info.srcUrl,
      sourceUrl: tab?.url || '',
    },
  });

  try {
    await chrome.action.openPopup();
  } catch {
    // openPopup() can fail in some contexts — user can click the icon to continue
  }
});

// ── Message handler ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(function parkerMessageHandler(request, sender, sendResponse) {
  handleMessage(request)
    .then(result => { try { sendResponse(result); } catch {} })
    .catch(err => { try { sendResponse({ error: err.message }); } catch {} });
  return true; // keep channel open for async response
});

async function handleMessage(request) {
  const { action } = request;

  if (action === 'getState') {
    const { settings, session } = await loadSettings();
    return { settings, session };
  }

  if (action === 'saveSettings') {
    await saveSettings(request.settings);
    return { success: true };
  }

  if (action === 'login') {
    const pdsUrl = request.pdsUrl || 'https://bsky.social';
    const session = await login(request.handle, request.password, pdsUrl);
    return { success: true, session };
  }

  if (action === 'logout') {
    await clearSession();
    return { success: true };
  }

  if (action === 'listCurrentsCollections') {
    const { settings, session: storedSession } = await loadSettings();
    const pdsUrl = settings?.pdsUrl || 'https://bsky.social';
    const session = await ensureSession(storedSession, pdsUrl);
    return listCurrentsCollections(session, pdsUrl);
  }

  if (action === 'saveImage') {
    const { settings, session: storedSession } = await loadSettings();
    const pdsUrl = settings?.pdsUrl || 'https://bsky.social';

    const session = await ensureSession(storedSession, pdsUrl);

    const { buffer, mimeType } = await fetchImageBytes(request.imageUrl);
    const { blob: blobRef } = await uploadBlob(buffer, mimeType, session.accessJwt, pdsUrl);

    await createCurrentsRecord(blobRef, {
      artist: request.artist,
      sourceUrl: request.sourceUrl,
      collection: request.collection || null,
    }, session, pdsUrl);

    return { success: true };
  }

  throw new Error(`Unknown action: ${action}`);
}
