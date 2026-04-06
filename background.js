// background.js — Service Worker
// Tracks visited tabs, manages sessions, opens side panel

const IGNORED_PREFIXES = [
  'chrome://', 'chrome-extension://', 'about:', 'edge://',
  'file://', 'data:', 'javascript:', 'moz-extension://'
];

const IGNORED_DOMAINS = [
  'google.com/search', 'bing.com/search', 'duckduckgo.com/?q',
  'newtab', 'localhost', '127.0.0.1'
];

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId });
});

// Track tab updates
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Only fire when page is fully loaded and has a URL
  if (changeInfo.status !== 'complete') return;
  if (!tab.url || !tab.title) return;
  if (shouldIgnoreUrl(tab.url)) return;

  await recordVisit({
    url: tab.url,
    title: tab.title,
    favicon: tab.favIconUrl || '',
    visitedAt: Date.now()
  });
});

function shouldIgnoreUrl(url) {
  for (const prefix of IGNORED_PREFIXES) {
    if (url.startsWith(prefix)) return true;
  }
  for (const domain of IGNORED_DOMAINS) {
    if (url.includes(domain)) return true;
  }
  return false;
}

async function recordVisit(visit) {
  const data = await chrome.storage.local.get(['currentSession', 'sessions']);
  let currentSession = data.currentSession || createNewSession();
  const sessions = data.sessions || [];

  // Deduplicate — don't add same URL twice in a row
  const last = currentSession.visits[currentSession.visits.length - 1];
  if (last && last.url === visit.url) return;

  // Also deduplicate within session (same URL visited again)
  const alreadyIn = currentSession.visits.find(v => v.url === visit.url);
  if (alreadyIn) return;

  currentSession.visits.push(visit);
  currentSession.updatedAt = Date.now();

  // Notify sidepanel if open
  chrome.runtime.sendMessage({
    type: 'SESSION_UPDATED',
    session: currentSession
  }).catch(() => {}); // sidepanel may not be open, ignore error

  await chrome.storage.local.set({ currentSession, sessions });
}

function createNewSession() {
  return {
    id: 'session_' + Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    visits: [],
    mapped: false,
    mapData: null,
    name: null
  };
}

// Listen for messages from the sidepanel
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_CURRENT_SESSION') {
    chrome.storage.local.get(['currentSession']).then(data => {
      sendResponse({ session: data.currentSession || createNewSession() });
    });
    return true; // async
  }

  if (msg.type === 'GET_ALL_SESSIONS') {
    chrome.storage.local.get(['sessions', 'currentSession']).then(data => {
      sendResponse({
        sessions: data.sessions || [],
        currentSession: data.currentSession || null
      });
    });
    return true;
  }

  if (msg.type === 'SAVE_SESSION') {
    // Archive current session and start fresh
    chrome.storage.local.get(['sessions', 'currentSession']).then(async data => {
      const sessions = data.sessions || [];
      const current = data.currentSession;
      if (current && current.visits.length > 0) {
        current.name = msg.name || generateSessionName(current);
        current.mapData = msg.mapData || null;
        current.mapped = !!msg.mapData;
        sessions.unshift(current); // newest first
        if (sessions.length > 50) sessions.pop(); // cap at 50 sessions
      }
      const fresh = createNewSession();
      await chrome.storage.local.set({ sessions, currentSession: fresh });
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'CLEAR_CURRENT') {
    const fresh = createNewSession();
    chrome.storage.local.set({ currentSession: fresh }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'DELETE_SESSION') {
    chrome.storage.local.get(['sessions']).then(async data => {
      const sessions = (data.sessions || []).filter(s => s.id !== msg.id);
      await chrome.storage.local.set({ sessions });
      sendResponse({ ok: true });
    });
    return true;
  }
});

function generateSessionName(session) {
  const date = new Date(session.createdAt);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr} · ${timeStr}`;
}
