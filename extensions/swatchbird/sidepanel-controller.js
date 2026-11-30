const SURFACE_PREFERENCE_KEY = "openInSidePanel";
const SURFACE_MENU_ID = "open-in-side-panel";
const SURFACE_OPEN_WINDOWS_KEY = "sidepanelOpenWindows";
const surfaceOpenWindows = new Set();
const surfaceCloseTabs = new Map();
let surfaceOpenWindowsRestored = null;

// The service worker can stop while a panel stays open; without this the
// restarted worker would treat every window as panel-closed and the toolbar
// button would open instead of close until the panel's heartbeat returned.
function restoreSurfaceOpenWindows() {
  surfaceOpenWindowsRestored ||= Promise.all([
    chrome.storage.session.get(SURFACE_OPEN_WINDOWS_KEY),
    chrome.windows.getAll()
  ])
    .then(([stored, windows]) => {
      const liveWindowIds = new Set(windows.map(({ id }) => id));
      const saved = stored[SURFACE_OPEN_WINDOWS_KEY];
      for (const windowId of Array.isArray(saved) ? saved : []) {
        if (liveWindowIds.has(windowId)) surfaceOpenWindows.add(windowId);
      }
    })
    .catch(() => {});
  return surfaceOpenWindowsRestored;
}

function persistSurfaceOpenWindows() {
  chrome.storage.session
    .set({ [SURFACE_OPEN_WINDOWS_KEY]: [...surfaceOpenWindows] })
    .catch(() => {});
}

function markSurfaceOpen(windowId) {
  surfaceOpenWindows.add(windowId);
  persistSurfaceOpenWindows();
}

function markSurfaceClosed(windowId) {
  surfaceOpenWindows.delete(windowId);
  persistSurfaceOpenWindows();
}

function setupExtensionSurface({
  appName,
  panelPath,
  popupPath,
  defaultOpenInSidePanel,
  closePopupPath = "close-panel.html",
  refreshMessageType = "sidepanel-action-invoked"
}) {
  let openInSidePanel = Boolean(defaultOpenInSidePanel);

  function openTitle() {
    return openInSidePanel
      ? `Open or close ${appName}`
      : `Open ${appName}`;
  }

  async function readPreference() {
    const stored = await chrome.storage.local.get(SURFACE_PREFERENCE_KEY);
    return typeof stored[SURFACE_PREFERENCE_KEY] === "boolean"
      ? stored[SURFACE_PREFERENCE_KEY]
      : Boolean(defaultOpenInSidePanel);
  }

  function ensurePreferenceMenu() {
    chrome.contextMenus.update(
      SURFACE_MENU_ID,
      { checked: openInSidePanel },
      () => {
        if (!chrome.runtime.lastError) return;
        chrome.contextMenus.create(
          {
            id: SURFACE_MENU_ID,
            title: "Use side panel by default",
            type: "checkbox",
            checked: openInSidePanel,
            contexts: ["action"]
          },
          () => void chrome.runtime.lastError
        );
      }
    );
  }

  function rememberCloseTab(windowId, tabId) {
    const tabIds = surfaceCloseTabs.get(windowId) || new Set();
    tabIds.add(tabId);
    surfaceCloseTabs.set(windowId, tabIds);
  }

  async function setCloseAction(windowId, tabId) {
    if (!Number.isInteger(windowId) || !Number.isInteger(tabId)) return;
    rememberCloseTab(windowId, tabId);
    await Promise.all([
      chrome.action.setPopup({ tabId, popup: closePopupPath }),
      chrome.action.setTitle({ tabId, title: `Close ${appName}` })
    ]);
  }

  async function setCloseActionForWindow(windowId) {
    const tabs = await chrome.tabs.query({ active: true, windowId });
    await setCloseAction(windowId, tabs[0]?.id);
  }

  async function setOpenActionForTab(tabId) {
    if (!Number.isInteger(tabId)) return;
    await Promise.all([
      chrome.action.setPopup({
        tabId,
        popup: openInSidePanel ? "" : popupPath
      }),
      chrome.action.setTitle({ tabId, title: openTitle() })
    ]);
  }

  async function clearCloseActions(windowId) {
    const tabIds = surfaceCloseTabs.get(windowId) || new Set();
    surfaceCloseTabs.delete(windowId);
    await Promise.allSettled([...tabIds].map(setOpenActionForTab));
  }

  async function syncEveryTabAction() {
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(tabs.map(({ id }) => setOpenActionForTab(id)));
  }

  async function applyPreference() {
    await restoreSurfaceOpenWindows();
    openInSidePanel = await readPreference();
    await Promise.all([
      chrome.sidePanel.setOptions({
        path: panelPath,
        enabled: true
      }),
      chrome.sidePanel.setPanelBehavior({
        openPanelOnActionClick: false
      }),
      chrome.action.setPopup({
        popup: openInSidePanel ? "" : popupPath
      }),
      chrome.action.setTitle({ title: openTitle() })
    ]);
    ensurePreferenceMenu();
    await syncEveryTabAction();
    if (!openInSidePanel) {
      await Promise.allSettled(
        [...surfaceOpenWindows].map((windowId) =>
          chrome.sidePanel.close({ windowId })
        )
      );
    } else {
      await Promise.allSettled(
        [...surfaceOpenWindows].map(setCloseActionForWindow)
      );
    }
  }

  function configureSurface() {
    applyPreference().catch((error) => {
      console.error(`${appName} could not configure its opening mode.`, error);
    });
  }

  chrome.runtime.onInstalled.addListener(configureSurface);
  chrome.runtime.onStartup.addListener(configureSurface);
  configureSurface();

  chrome.action.onClicked.addListener((tab) => {
    if (!Number.isInteger(tab.windowId)) return;

    // open() must remain directly inside the user-gesture handler.
    chrome.sidePanel.open({ windowId: tab.windowId }).then(() => {
      chrome.runtime.sendMessage({
        type: refreshMessageType,
        tabId: tab.id
      }).catch(() => {});
    }).catch((error) => {
      console.error(`${appName} could not open its side panel.`, error);
    });
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SURFACE_MENU_ID) return;
    const nextValue = Boolean(info.checked);
    chrome.storage.local
      .set({ [SURFACE_PREFERENCE_KEY]: nextValue })
      .catch((error) => {
        console.error(`${appName} could not save its opening mode.`, error);
      });

    if (!nextValue && Number.isInteger(tab?.windowId)) {
      chrome.sidePanel.close({ windowId: tab.windowId }).catch(() => {});
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName !== "local" ||
      !changes[SURFACE_PREFERENCE_KEY] ||
      typeof changes[SURFACE_PREFERENCE_KEY].newValue !== "boolean"
    ) {
      return;
    }
    applyPreference().catch(() => {});
  });

  chrome.sidePanel.onOpened.addListener(async ({ windowId }) => {
    await restoreSurfaceOpenWindows();
    markSurfaceOpen(windowId);
    setCloseActionForWindow(windowId).catch(() => {});
  });

  chrome.sidePanel.onClosed.addListener(async ({ windowId }) => {
    await restoreSurfaceOpenWindows();
    markSurfaceClosed(windowId);
    clearCloseActions(windowId).catch(() => {});
  });

  chrome.windows.onRemoved.addListener(async (windowId) => {
    await restoreSurfaceOpenWindows();
    surfaceCloseTabs.delete(windowId);
    if (surfaceOpenWindows.has(windowId)) markSurfaceClosed(windowId);
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "adaptive-sidepanel-lifecycle") return;
    port.onMessage.addListener(async (message) => {
      if (
        message?.type !== "sidepanel-visible" ||
        !Number.isInteger(message.windowId)
      ) {
        return;
      }
      await restoreSurfaceOpenWindows();
      markSurfaceOpen(message.windowId);
      setCloseActionForWindow(message.windowId).catch(() => {});
    });
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (
      message?.type !== "adaptive-sidepanel-close-requested" ||
      !Number.isInteger(message.windowId)
    ) {
      return;
    }
    restoreSurfaceOpenWindows().then(() => {
      markSurfaceClosed(message.windowId);
      clearCloseActions(message.windowId).catch(() => {});
    });
  });

  chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
    await restoreSurfaceOpenWindows();
    if (surfaceOpenWindows.has(windowId)) {
      setCloseAction(windowId, tabId).catch(() => {});
    }
  });

  chrome.tabs.onCreated.addListener(async (tab) => {
    await restoreSurfaceOpenWindows();
    if (tab.active && surfaceOpenWindows.has(tab.windowId)) {
      setCloseAction(tab.windowId, tab.id).catch(() => {});
    }
  });
}
