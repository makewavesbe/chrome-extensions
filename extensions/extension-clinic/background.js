importScripts("sidepanel-controller.js", "risk.js");

setupExtensionSurface({
  appName: "Extension Clinic",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: true,
  refreshMessageType: "extension-clinic-refresh"
});

const ISOLATION_KEY = "isolationTest";

// While an isolation test runs, extensions stay switched off even with the
// panel closed, so the toolbar icon says TEST until it is ended. The state
// lives in storage.local, so this survives worker restarts and browser
// restarts; every wake-up re-derives the badge from it.
async function updateBadge() {
  const stored = await chrome.storage.local.get(ISOLATION_KEY);
  if (Array.isArray(stored[ISOLATION_KEY]?.snapshot)) {
    await chrome.action.setBadgeBackgroundColor({ color: "#b86e00" });
    await chrome.action.setBadgeText({ text: "TEST" });
    await chrome.action.setTitle({
      title: "Extension Clinic · isolation test running, open to end it"
    });
    return;
  }
  const items = await chrome.management.getAll();
  const flagged = items.filter((item) =>
    isFlagged(item, chrome.runtime.id)
  ).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#547AF7" });
  await chrome.action.setBadgeText({
    text: flagged ? String(flagged) : ""
  });
  await chrome.action.setTitle({ title: "Open Extension Clinic" });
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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[ISOLATION_KEY]) {
    updateBadge().catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => updateBadge().catch(() => {}));
chrome.runtime.onStartup.addListener(() => updateBadge().catch(() => {}));
updateBadge().catch(() => {});
