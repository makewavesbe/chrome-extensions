// The toolbar icon always opens the popup (manifest action.default_popup);
// the side panel opens only from the popup's pin button (see surface.js).
// This file only keeps Chrome's side panel from claiming the icon click and
// removes what the earlier "Use side panel by default" mode left behind.
// The options are kept so every background.js can call it unchanged;
// defaultOpenInSidePanel and refreshMessageType are accepted and ignored.

const LEGACY_SURFACE_MENU_ID = "open-in-side-panel";
const LEGACY_LOCAL_KEYS = ["openInSidePanel"];
const LEGACY_SESSION_KEYS = [
  "sidepanelOpenWindows",
  "sidepanelTabs",
  "sidepanelConfigured"
];

function setupExtensionSurface({ appName = "This extension" } = {}) {
  function configureSurface() {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: false })
      .catch((error) => {
        console.error(`${appName} could not configure its side panel.`, error);
      });
  }

  function removeLegacyState() {
    if (chrome.contextMenus?.remove) {
      chrome.contextMenus.remove(LEGACY_SURFACE_MENU_ID, () => {
        void chrome.runtime.lastError;
      });
    }
    chrome.storage?.local?.remove(LEGACY_LOCAL_KEYS).catch(() => {});
    chrome.storage?.session?.remove(LEGACY_SESSION_KEYS).catch(() => {});
  }

  chrome.runtime.onInstalled.addListener(() => {
    configureSurface();
    removeLegacyState();
  });
  chrome.runtime.onStartup.addListener(configureSurface);
}
