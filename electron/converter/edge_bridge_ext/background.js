const SYNC_URL_RE = /^http:\/\/127\.0\.0\.1:\d+\/yt-edge-sync/;
const recentSyncs = new Map();

function isRelevantDomain(domain) {
  const d = (domain || '').toLowerCase();
  return (
    d === 'youtube.com' ||
    d.endsWith('.youtube.com') ||
    d === 'google.com' ||
    d.endsWith('.google.com')
  );
}

async function getYouTubeAndGoogleCookies() {
  const [ytCookies, googleCookies, ytPartitioned, googlePartitioned, allCookies] =
    await Promise.all([
      chrome.cookies.getAll({ domain: 'youtube.com' }).catch(() => []),
      chrome.cookies.getAll({ domain: 'google.com' }).catch(() => []),
      chrome.cookies.getAll({ domain: 'youtube.com', partitionKey: {} }).catch(() => []),
      chrome.cookies.getAll({ domain: 'google.com', partitionKey: {} }).catch(() => []),
      chrome.cookies.getAll({}).catch(() => [])
    ]);

  const seen = new Set();
  const merged = [];
  for (const c of [
    ...ytCookies,
    ...googleCookies,
    ...ytPartitioned,
    ...googlePartitioned,
    ...allCookies
  ]) {
    if (!c || !isRelevantDomain(c.domain)) continue;
    const key = `${c.domain}|${c.path}|${c.name}|${c.storeId || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(c);
    }
  }
  return merged;
}

async function syncToLocalServer(tabId, serverOrigin) {
  if (!serverOrigin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(serverOrigin)) {
    return;
  }

  const key = `${tabId || 'none'}@${serverOrigin}`;
  const now = Date.now();
  if (recentSyncs.has(key) && now - recentSyncs.get(key) < 500) {
    return;
  }
  recentSyncs.set(key, now);

  try {
    const cookies = await getYouTubeAndGoogleCookies();
    const res = await fetch(`${serverOrigin}/api/cookies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookies })
    });

    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));

    if (data && data.ok && typeof tabId === 'number') {
      chrome.tabs.remove(tabId).catch(() => {});
    }
  } catch {
    // Local server có thể đã đóng sau khi nhận xong cookie
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (tab && tab.url);
  if (url && SYNC_URL_RE.test(url) && (changeInfo.url || changeInfo.status === 'complete')) {
    try {
      const origin = new URL(url).origin;
      syncToLocalServer(tabId, origin);
    } catch {}
  }
});

async function scanExistingSyncTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.url && SYNC_URL_RE.test(tab.url)) {
        try {
          const origin = new URL(tab.url).origin;
          await syncToLocalServer(tab.id, origin);
        } catch {}
      }
    }
  } catch {}
}

chrome.runtime.onInstalled.addListener(() => {
  scanExistingSyncTabs();
});

chrome.runtime.onStartup.addListener(() => {
  scanExistingSyncTabs();
});
