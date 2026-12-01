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
  const names = new Set([
    "location",
    "cache-control",
    "x-robots-tag",
    "x-hs-portal-id",
    "x-hs-mapping-id",
    "x-hs-cfworker-meta"
  ]);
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

// --- Site scan: redirect hops of the scan page's own fetches -----------------
// A fetch cannot read Location headers, so the hops are observed here and sent
// to the scan page, keyed by the address that was requested first.
const scanChains = new Map();
const scanFilter = { urls: ["<all_urls>"], types: ["xmlhttprequest"] };

function isScanRequest(details) {
  // The scan page is an extension tab, so its fetches carry that tab's id.
  return details.initiator === `chrome-extension://${chrome.runtime.id}`;
}

function sendScanChain(requestId) {
  const chain = scanChains.get(requestId);
  scanChains.delete(requestId);
  if (!chain) return;
  chrome.runtime
    .sendMessage({ type: "scan-chain", key: chain.hops[0].url, chain })
    .catch(() => {});
}

chrome.webRequest.onBeforeRequest.addListener((details) => {
  if (!isScanRequest(details) || scanChains.has(details.requestId)) return;
  scanChains.set(details.requestId, { hops: [{ url: details.url, statusCode: null, responseHeaders: [] }], error: null });
}, scanFilter);

chrome.webRequest.onBeforeRedirect.addListener(
  (details) => {
    const chain = scanChains.get(details.requestId);
    if (!chain) return;
    const current = chain.hops.at(-1);
    current.statusCode = details.statusCode;
    current.statusLine = details.statusLine || "";
    current.responseHeaders = readableHeaders(details.responseHeaders);
    chain.hops.push({ url: details.redirectUrl, statusCode: null, responseHeaders: [] });
  },
  scanFilter,
  ["responseHeaders"]
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    const chain = scanChains.get(details.requestId);
    if (!chain) return;
    const current = chain.hops.at(-1);
    current.statusCode = details.statusCode;
    current.responseHeaders = readableHeaders(details.responseHeaders);
    sendScanChain(details.requestId);
  },
  scanFilter,
  ["responseHeaders"]
);

chrome.webRequest.onErrorOccurred.addListener((details) => {
  const chain = scanChains.get(details.requestId);
  if (!chain) return;
  chain.error = details.error || "Request failed";
  sendScanChain(details.requestId);
}, scanFilter);

// --- Site scan: JavaScript rendering ------------------------------------------
// Optional mode: the page is opened in a real tab inside one minimised window,
// given a moment to run its scripts, then read. That is the only way to see a
// redirect or a link that a script creates.
let renderWindowId = null;
let renderWindowPromise = null;

// Several pages render at once; they must share one window, not open one each.
function getRenderWindow() {
  if (!renderWindowPromise) {
    renderWindowPromise = (async () => {
      if (renderWindowId !== null) {
        try {
          return await chrome.windows.get(renderWindowId);
        } catch {
          renderWindowId = null;
        }
      }
      const win = await chrome.windows.create({ url: "about:blank", focused: false, state: "minimized" });
      renderWindowId = win.id;
      return win;
    })().finally(() => {
      renderWindowPromise = null;
    });
  }
  return renderWindowPromise;
}

function collectFromPage() {
  const abs = (value) => {
    try {
      return new URL(value, document.baseURI).href;
    } catch {
      return null;
    }
  };
  const pick = (selector, attr) =>
    [...document.querySelectorAll(selector)].map((e) => abs(e.getAttribute(attr))).filter(Boolean);
  const meta = document.querySelector('meta[http-equiv="refresh" i]');
  const srcsets = (selector) =>
    [...document.querySelectorAll(selector)].flatMap((e) =>
      (e.getAttribute("srcset") || "").split(",").map((part) => abs(part.trim().split(/\s+/)[0]))
    ).filter(Boolean);
  return {
    links: [
      ...pick("a[href], link[rel~=canonical][href], link[rel~=amphtml][href], link[rel~=next][href], link[rel~=prev][href], link[rel~=alternate][href], link[rel~=author][href]", "href"),
      ...pick("iframe[src]", "src")
    ],
    assets: [
      ...pick("img[src], source[src], script[src], video[src], audio[src]", "src"),
      ...pick("link[rel~=stylesheet][href], link[rel~=icon][href], link[rel~=apple-touch-icon][href], link[rel~=preload][href]", "href"),
      ...pick("video[poster]", "poster"),
      ...pick("img[data-src]", "data-src"),
      ...srcsets("img[srcset], source[srcset]")
    ],
    refresh: meta ? meta.getAttribute("content") || "" : ""
  };
}

async function renderPage(url) {
  const win = await getRenderWindow();
  // A fast page can finish loading before create() returns, so completed tabs
  // are recorded from before the tab exists.
  const completed = new Set();
  let waiting = null;
  const listener = (id, info) => {
    if (info.status !== "complete") return;
    completed.add(id);
    if (waiting && waiting.id === id) waiting.done();
  };
  chrome.tabs.onUpdated.addListener(listener);
  const tab = await chrome.tabs.create({ windowId: win.id, url, active: false });
  try {
    await new Promise((resolve) => {
      const timer = setTimeout(done, 20000);
      function done() {
        clearTimeout(timer);
        resolve();
      }
      if (completed.has(tab.id)) done();
      else waiting = { id: tab.id, done };
    });
    chrome.tabs.onUpdated.removeListener(listener);
    // Scripts that redirect usually do so right after load.
    await new Promise((r) => setTimeout(r, 1800));
    const current = await chrome.tabs.get(tab.id);
    let data = { links: [], assets: [], refresh: "" };
    try {
      const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectFromPage });
      if (result && result.result) data = result.result;
    } catch {
      /* a page that cannot be scripted still reports where it ended */
    }
    return { finalUrl: current.url || url, ...data };
  } finally {
    chrome.tabs.onUpdated.removeListener(listener);
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "render-page") {
    renderPage(message.url)
      .then(sendResponse)
      .catch(() => sendResponse(null));
    return true;
  }
  if (message.type === "render-close") {
    if (renderWindowId !== null) chrome.windows.remove(renderWindowId).catch(() => {});
    renderWindowId = null;
    sendResponse({ ok: true });
  }
});
