(() => {
  const surface =
    new URLSearchParams(window.location.search).get("surface") || "popup";
  document.documentElement.dataset.surface = surface;

  if (surface !== "panel") return;

  let active = true;
  let pingTimer = 0;
  let reconnectTimer = 0;

  function connect() {
    if (!active) return;

    let port;
    try {
      port = chrome.runtime.connect({ name: "adaptive-sidepanel-lifecycle" });
    } catch {
      reconnectTimer = window.setTimeout(connect, 1000);
      return;
    }

    chrome.windows.getCurrent().then((currentWindow) => {
      if (!active || !Number.isInteger(currentWindow.id)) return;
      const announce = () => {
        try {
          port.postMessage({
            type: "sidepanel-visible",
            windowId: currentWindow.id
          });
        } catch {
          // onDisconnect schedules a replacement connection.
        }
      };
      announce();
      pingTimer = window.setInterval(announce, 25_000);
    }).catch(() => {});

    port.onDisconnect.addListener(() => {
      window.clearInterval(pingTimer);
      if (active) reconnectTimer = window.setTimeout(connect, 1000);
    });
  }

  window.addEventListener("pagehide", () => {
    active = false;
    window.clearInterval(pingTimer);
    window.clearTimeout(reconnectTimer);
  }, { once: true });

  connect();
})();
