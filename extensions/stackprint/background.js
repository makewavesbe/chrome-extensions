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

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "stackprint-page") return;
  let borrowed = "";
  port.onMessage.addListener((message) => {
    if (message?.type !== "stackprint-temporary-origin") return;
    const origin = typeof message.origin === "string" ? message.origin : "";
    if (borrowed && borrowed !== origin) {
      // The page released it itself; only the record is left to clear.
      const released = borrowed;
      updateTemporaryOrigins((origins) => origins.filter((item) => item !== released));
    }
    borrowed = origin;
    if (origin) updateTemporaryOrigins((origins) => [...origins, origin]);
  });
  port.onDisconnect.addListener(() => {
    if (borrowed) releaseOrigin(borrowed);
    borrowed = "";
  });
});
