importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "Page Signals",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: true,
  refreshMessageType: "page-signals-refresh"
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
