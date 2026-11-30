const queues = new Map();

function traceKey(tabId) {
  return `trace:${tabId}`;
}

function withTrace(tabId, mutate) {
  const previous = queues.get(tabId) || Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(async () => {
      const key = traceKey(tabId);
      const stored = await chrome.storage.session.get(key);
      const updated = await mutate(stored[key] || null);
      if (updated === null) {
        await chrome.storage.session.remove(key);
      } else {
        await chrome.storage.session.set({ [key]: updated });
      }
    })
    .finally(() => {
      if (queues.get(tabId) === next) queues.delete(tabId);
    });
  queues.set(tabId, next);
  return next;
}

function readableHeaders(headers = []) {
  const names = new Set(["location", "cache-control", "x-robots-tag"]);
  return headers
    .filter((header) => names.has(header.name.toLowerCase()))
    .map((header) => ({ name: header.name, value: header.value || "" }));
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    withTrace(details.tabId, (trace) => {
      if (!trace || trace.requestId !== details.requestId || trace.completedAt) {
        return {
          requestId: details.requestId,
          method: details.method || "GET",
          startedAt: details.timeStamp,
          completedAt: null,
          error: null,
          hops: [
            {
              url: details.url,
              startedAt: details.timeStamp,
              endedAt: null,
              statusCode: null,
              statusLine: "",
              responseHeaders: []
            }
          ]
        };
      }

      const current = trace.hops.at(-1);
      if (current && current.url === details.url && !current.startedAt) {
        current.startedAt = details.timeStamp;
      }
      return trace;
    });
  },
  { urls: ["<all_urls>"], types: ["main_frame"] }
);

chrome.webRequest.onBeforeRedirect.addListener(
  (details) => {
    if (details.tabId < 0) return;
    withTrace(details.tabId, (trace) => {
      if (!trace || trace.requestId !== details.requestId) return trace;
      const current = trace.hops.at(-1);
      if (current) {
        current.endedAt = details.timeStamp;
        current.statusCode = details.statusCode;
        current.statusLine = details.statusLine || "";
        current.responseHeaders = readableHeaders(details.responseHeaders);
        current.redirectUrl = details.redirectUrl;
      }
      trace.hops.push({
        url: details.redirectUrl,
        startedAt: details.timeStamp,
        endedAt: null,
        statusCode: null,
        statusLine: "",
        responseHeaders: []
      });
      return trace;
    });
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
  ["responseHeaders"]
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    if (details.tabId < 0) return;
    withTrace(details.tabId, (trace) => {
      if (!trace || trace.requestId !== details.requestId) return trace;
      const current = trace.hops.at(-1);
      if (current) {
        current.endedAt = details.timeStamp;
        current.statusCode = details.statusCode;
        current.statusLine = details.statusLine || "";
        current.responseHeaders = readableHeaders(details.responseHeaders);
      }
      trace.completedAt = details.timeStamp;
      trace.error = null;
      return trace;
    });
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
  ["responseHeaders"]
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    if (details.tabId < 0) return;
    withTrace(details.tabId, (trace) => {
      if (!trace || trace.requestId !== details.requestId) return trace;
      const current = trace.hops.at(-1);
      if (current) current.endedAt = details.timeStamp;
      trace.completedAt = details.timeStamp;
      trace.error = details.error || "Navigation failed";
      return trace;
    });
  },
  { urls: ["<all_urls>"], types: ["main_frame"] }
);

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(traceKey(tabId));
  queues.delete(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "get-trace") {
    chrome.storage.session
      .get(traceKey(message.tabId))
      .then((stored) => sendResponse(stored[traceKey(message.tabId)] || null));
    return true;
  }

  if (message.type === "clear-trace") {
    chrome.storage.session
      .remove(traceKey(message.tabId))
      .then(() => sendResponse({ ok: true }));
    return true;
  }
});
importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "Rediradar",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: false
});
