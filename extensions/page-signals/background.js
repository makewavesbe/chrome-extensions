importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "Page Signals",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: true
});

function notifyPageChanged(tabId) {
  chrome.runtime.sendMessage({
    type: "page-signals-page-changed",
    tabId
  }).catch(() => {});
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  notifyPageChanged(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") notifyPageChanged(tabId);
});

// ---------- Borrowed site access ----------
// A Page Signals page records the origins a technical or external pass is
// about to borrow. If the page closes before releasing them, release them
// here. The record lives in storage.local, not storage.session: a granted
// optional permission survives a browser restart and storage.session does not.
const BORROWED_KEY = "borrowedOrigins";

async function readBorrowed() {
  const stored = await chrome.storage.local.get(BORROWED_KEY);
  return Array.isArray(stored[BORROWED_KEY]) ? stored[BORROWED_KEY] : [];
}

let borrowedQueue = Promise.resolve();
function updateBorrowed(change) {
  borrowedQueue = borrowedQueue
    .then(async () => {
      const next = change(await readBorrowed());
      await chrome.storage.local.set({ [BORROWED_KEY]: [...new Set(next)] });
    })
    .catch(() => {});
  return borrowedQueue;
}

async function releaseOrigins(origins) {
  if (!origins.length) return;
  await chrome.permissions.remove({ origins }).catch(() => {});
  await updateBorrowed((recorded) => recorded.filter((item) => !origins.includes(item)));
}

async function releaseAllBorrowed() {
  await releaseOrigins(await readBorrowed().catch(() => []));
}

chrome.runtime.onStartup.addListener(releaseAllBorrowed);
chrome.runtime.onInstalled.addListener(releaseAllBorrowed);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "page-signals-access") return;
  const held = { technical: [], external: [] };
  port.onMessage.addListener((message) => {
    if (message?.type !== "page-signals-borrowed") return;
    if (message.key !== "technical" && message.key !== "external") return;
    const previousTechnical = held.technical;
    const previousExternal = held.external;
    const origins = Array.isArray(message.origins)
      ? message.origins.filter((item) => typeof item === "string")
      : [];
    held[message.key] = origins;
    const stillHeld = [...held.technical, ...held.external];
    const dropped = (message.key === "technical" ? previousTechnical : previousExternal)
      .filter((item) => !stillHeld.includes(item));
    // The page released those itself; only the record is left to clear.
    if (dropped.length) {
      updateBorrowed((recorded) => recorded.filter((item) => !dropped.includes(item)));
    }
    if (origins.length) updateBorrowed((recorded) => [...recorded, ...origins]);
  });
  port.onDisconnect.addListener(() => {
    releaseOrigins([...held.technical, ...held.external]);
    held.technical = [];
    held.external = [];
  });
});
