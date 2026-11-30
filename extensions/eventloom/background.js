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
