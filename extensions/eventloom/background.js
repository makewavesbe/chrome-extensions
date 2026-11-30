importScripts("sidepanel-controller.js");

async function cleanBridge(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["bridge-stop-main.js"],
      world: "MAIN"
    });
  } catch {
    // Navigation or a protected page can revoke the temporary grant.
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["bridge-stop-isolated.js"],
      world: "ISOLATED"
    });
  } catch {
    // The document may already be gone.
  }
}

setupExtensionSurface({
  appName: "Eventloom",
  panelPath: "panel.html?surface=panel",
  popupPath: "panel.html",
  defaultOpenInSidePanel: true,
  refreshMessageType: "eventloom-action-invoked"
});

// Each open Eventloom page (popup or side panel) holds a port and reports the
// tab its live bridge runs in. When the page goes away the port disconnects
// and the bridge is removed, whichever surface started it.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "eventloom-page") return;
  let liveTabId = null;
  port.onMessage.addListener((message) => {
    if (message?.type !== "eventloom-live-state") return;
    const nextTabId = message.live && Number.isInteger(message.tabId)
      ? message.tabId
      : null;
    if (liveTabId !== null && liveTabId !== nextTabId) cleanBridge(liveTabId);
    liveTabId = nextTabId;
  });
  port.onDisconnect.addListener(() => {
    if (liveTabId !== null) cleanBridge(liveTabId);
    liveTabId = null;
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "loading") return;
  chrome.runtime.sendMessage({
    type: "eventloom-page-changed",
    tabId
  }).catch(() => {});
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  chrome.runtime.sendMessage({
    type: "eventloom-tab-activated",
    tabId,
    windowId
  }).catch(() => {});
});

if (chrome.sidePanel.onClosed) {
  chrome.sidePanel.onClosed.addListener(async ({ tabId, windowId }) => {
    if (Number.isInteger(tabId)) {
      await cleanBridge(tabId);
      return;
    }
    const tabs = await chrome.tabs.query({ active: true, windowId });
    await cleanBridge(tabs[0]?.id);
  });
}
