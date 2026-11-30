(() => {
  const key = "__eventloomIsolatedBridgeV1";
  if (globalThis[key]) return;

  const handler = (event) => {
    if (typeof event.detail !== "string") return;
    try {
      const payload = JSON.parse(event.detail);
      if (!payload || payload.source !== "eventloom") return;
      chrome.runtime.sendMessage({
        type: "eventloom-live-entry",
        layer: payload.layer,
        entry: payload.entry,
        timestamp: payload.timestamp
      }).catch(() => {});
    } catch {
      // Ignore malformed page events; only our JSON bridge is accepted.
    }
  };

  document.addEventListener("eventloom:push", handler);
  globalThis[key] = { handler };
})();
