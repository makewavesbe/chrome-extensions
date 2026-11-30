importScripts("sidepanel-controller.js", "risk.js");

setupExtensionSurface({
  appName: "Extension Clinic",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: true,
  refreshMessageType: "extension-clinic-refresh"
});

async function updateBadge() {
  const items = await chrome.management.getAll();
  const flagged = items.filter((item) =>
    isFlagged(item, chrome.runtime.id)
  ).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#547AF7" });
  await chrome.action.setBadgeText({
    text: flagged ? String(flagged) : ""
  });
}

function notifyExtensionsChanged() {
  chrome.runtime.sendMessage({
    type: "extension-clinic-extensions-changed"
  }).catch(() => {});
  updateBadge().catch(() => {});
}

chrome.management.onInstalled.addListener(notifyExtensionsChanged);
chrome.management.onUninstalled.addListener(notifyExtensionsChanged);
chrome.management.onEnabled.addListener(notifyExtensionsChanged);
chrome.management.onDisabled.addListener(notifyExtensionsChanged);

chrome.runtime.onInstalled.addListener(() => updateBadge().catch(() => {}));
chrome.runtime.onStartup.addListener(() => updateBadge().catch(() => {}));
updateBadge().catch(() => {});
