// Shared by every MakeWaves extension page. The toolbar icon always opens the
// popup (?surface=popup); the same page in the side panel has ?surface=panel.
// In the popup this adds a pin button that moves the extension into the side
// panel, and it steps aside when that panel is already open in the window.
(() => {
  const surface =
    new URLSearchParams(window.location.search).get("surface") || "popup";
  document.documentElement.dataset.surface = surface;

  if (typeof chrome === "undefined" || !chrome.sidePanel) return;

  const currentWindowId = chrome.windows
    .getCurrent()
    .then((currentWindow) =>
      Number.isInteger(currentWindow?.id) ? currentWindow.id : null
    )
    .catch(() => null);

  const ASK_PORT = "surface-panel-here";

  if (surface === "panel") {
    // A popup that opens in this window asks whether a panel is already here.
    // Chrome does not report which window a side panel belongs to, so the
    // panel answers for itself, over a named port so that no other message
    // handler in the extension can answer in its place.
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== ASK_PORT) return;
      port.onMessage.addListener((message) => {
        if (!Number.isInteger(message?.windowId)) return;
        currentWindowId.then((id) => {
          try {
            // A panel that Chrome keeps alive behind another extension's
            // panel is not "here": stepping aside for it would make the
            // click look like it did nothing.
            port.postMessage({
              panelHere:
                id === message.windowId &&
                document.visibilityState === "visible"
            });
          } catch {
            // The popup is already gone.
          }
        });
      });
    });
    return;
  }

  if (surface !== "popup") return;

  // sidePanel.open() must run synchronously inside the click, so the window
  // id is looked up ahead of time.
  let windowId = null;

  // With this extension's panel already open here, the click on the icon has
  // granted activeTab for the tab in front: hand that tab to the panel and
  // close, instead of showing a second copy. The popup stays hidden while it
  // asks, but never longer than STEP_ASIDE_WAIT_MS.
  const STEP_ASIDE_WAIT_MS = 400;
  const root = document.documentElement;
  root.style.visibility = "hidden";
  const show = () => {
    root.style.visibility = "";
  };
  let settled = false;
  const settle = (panelHere) => {
    if (settled) return;
    settled = true;
    clearTimeout(giveUp);
    if (!panelHere) {
      show();
      return;
    }
    // The extension's own pages rescan on this message.
    chrome.tabs
      .query({ active: true, windowId })
      .then(([tab]) =>
        chrome.runtime.sendMessage({
          type: "sidepanel-action-invoked",
          tabId: tab?.id,
          windowId
        })
      )
      .catch(() => {})
      .finally(() => window.close());
  };
  const giveUp = setTimeout(() => settle(false), STEP_ASIDE_WAIT_MS);
  currentWindowId.then((id) => {
    windowId = id;
    if (id === null) {
      settle(false);
      return;
    }
    try {
      const port = chrome.runtime.connect({ name: ASK_PORT });
      // Every open panel of this extension answers yes or no. Once all of
      // them have said no there is nothing to wait for, so a panel in another
      // window does not delay this popup.
      let panels = Infinity;
      let refusals = 0;
      chrome.runtime
        .getContexts?.({ contextTypes: ["SIDE_PANEL"] })
        .then((contexts) => {
          panels = contexts.length;
          if (refusals >= panels) settle(false);
        })
        .catch(() => {});
      port.onMessage.addListener((message) => {
        if (message?.panelHere) {
          settle(true);
          return;
        }
        refusals += 1;
        if (refusals >= panels) settle(false);
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        settle(false);
      });
      port.postMessage({ windowId: id });
    } catch {
      settle(false);
    }
  });

  function addPinButton() {
    const top = document.querySelector(".hero-top");
    if (!top || top.querySelector(".hero-pin")) return;
    const button = document.createElement("button");
    button.className = "hero-pin";
    button.type = "button";
    button.setAttribute("aria-label", "Keep open beside the page");
    button.title = "Keep open beside the page";
    button.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3.5" y="4.5" width="17" height="15" rx="3"></rect>' +
      '<path d="M14.5 4.5v15"></path></svg>';
    button.addEventListener("click", () => {
      if (windowId === null) return;
      chrome.sidePanel
        .open({ windowId })
        .then(() => window.close())
        .catch((error) => {
          console.error("Could not open the side panel.", error);
        });
    });
    top.append(button);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addPinButton, { once: true });
  } else {
    addPinButton();
  }
})();
