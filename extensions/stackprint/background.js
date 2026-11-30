importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "Stackprint",
  panelPath: "panel.html?surface=panel",
  popupPath: "panel.html",
  defaultOpenInSidePanel: false,
  refreshMessageType: "stackprint-refresh"
});

function notifyPageChanged(tabId) {
  chrome.runtime.sendMessage({
    type: "stackprint-page-changed",
    tabId
  }).catch(() => {});
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  notifyPageChanged(tabId);
});

// Only the tab in front matters: a background tab finishing its load must not
// replace the results the panel is showing.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab?.active) notifyPageChanged(tabId);
});

// ---------- Borrowed site access ----------
// A Stackprint page records the origin it borrowed for one scan. If the page
// closes before releasing it, release it here. The record lives in
// storage.local, not storage.session: a granted optional permission survives
// a browser restart and storage.session does not.
const TEMPORARY_ORIGINS_KEY = "temporaryOrigins";

async function readTemporaryOrigins() {
  const stored = await chrome.storage.local.get(TEMPORARY_ORIGINS_KEY);
  return Array.isArray(stored[TEMPORARY_ORIGINS_KEY]) ? stored[TEMPORARY_ORIGINS_KEY] : [];
}

let originQueue = Promise.resolve();
function updateTemporaryOrigins(change) {
  originQueue = originQueue
    .then(async () => {
      const next = change(await readTemporaryOrigins());
      await chrome.storage.local.set({ [TEMPORARY_ORIGINS_KEY]: [...new Set(next)] });
    })
    .catch(() => {});
  return originQueue;
}

async function releaseOrigin(origin) {
  if (!origin) return;
  await chrome.permissions.remove({ origins: [origin] }).catch(() => {});
  await updateTemporaryOrigins((origins) => origins.filter((item) => item !== origin));
}

async function releaseAllRecordedOrigins() {
  const origins = await readTemporaryOrigins().catch(() => []);
  await Promise.all(origins.map(releaseOrigin));
}

chrome.runtime.onStartup.addListener(releaseAllRecordedOrigins);
chrome.runtime.onInstalled.addListener(releaseAllRecordedOrigins);

// Origins a connected page is still using, by port.
const heldOrigins = new Map();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "stackprint-page") return;
  port.onMessage.addListener((message) => {
    if (message?.type !== "stackprint-temporary-origin") return;
    const origin = typeof message.origin === "string" ? message.origin : "";
    const borrowed = heldOrigins.get(port) || "";
    if (borrowed && borrowed !== origin) {
      // The page released it itself (or the prompt was refused); only the
      // record is left to clear.
      updateTemporaryOrigins((origins) => origins.filter((item) => item !== borrowed));
    }
    if (origin) {
      heldOrigins.set(port, origin);
      updateTemporaryOrigins((origins) => [...origins, origin]);
    } else {
      heldOrigins.delete(port);
    }
  });
  port.onDisconnect.addListener(() => {
    const borrowed = heldOrigins.get(port);
    heldOrigins.delete(port);
    if (!borrowed) return;
    // The record stays: if the page died while Chrome's prompt was still
    // open, the grant can arrive after this, and onAdded removes it then.
    chrome.permissions.remove({ origins: [borrowed] }).catch(() => {});
  });
});

// A grant for a recorded origin that no open Stackprint page holds (its page
// closed while the prompt was up) is released as soon as it arrives.
chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  const recorded = await readTemporaryOrigins().catch(() => []);
  const held = new Set(heldOrigins.values());
  for (const origin of origins) {
    if (recorded.includes(origin) && !held.has(origin)) releaseOrigin(origin);
  }
});
