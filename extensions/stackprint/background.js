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

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") notifyPageChanged(tabId);
});
