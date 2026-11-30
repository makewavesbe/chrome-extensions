const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const pathList = document.getElementById("path");
const pageHost = document.getElementById("page-host");
const hopCount = document.getElementById("hop-count");
const totalTime = document.getElementById("total-time");
const copyButton = document.getElementById("copy");
const toast = document.getElementById("toast");

let tabId = null;
let trace = null;
let toastTimer = null;

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current page";
  } catch {
    return "Current page";
  }
}

function compactUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
  } catch {
    return url;
  }
}

function formatTime(ms) {
  if (!Number.isFinite(ms)) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 1800);
}

function empty(title, note) {
  const item = document.createElement("li");
  item.className = "empty-state glass";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const span = document.createElement("span");
  span.textContent = note;
  item.append(strong, span);
  return item;
}

function codeState(code, error) {
  if (error) return "error";
  if (code >= 300 && code < 400) return "redirect";
  if (code >= 200 && code < 300) return "ok";
  if (code >= 400) return "error";
  return "";
}

function render() {
  pathList.replaceChildren();
  if (!trace || !trace.hops.length) {
    hopCount.textContent = "0";
    totalTime.textContent = "—";
    copyButton.disabled = true;
    setStatus("empty", "No trace yet");
    pathList.append(
      empty(
        "Reload once to trace",
        "Rediradar begins observing after it is installed."
      )
    );
    return;
  }

  trace.hops.forEach((hop, index) => {
    const item = document.createElement("li");
    item.className = "hop glass";
    item.style.setProperty("--delay", `${Math.min(index, 8) * 40}ms`);

    const code = document.createElement("span");
    const isFinalError = index === trace.hops.length - 1 && trace.error;
    code.className = `code ${codeState(hop.statusCode, isFinalError)}`.trim();
    code.textContent = isFinalError ? "!" : hop.statusCode || "…";

    const copy = document.createElement("span");
    copy.className = "hop-copy";
    const hostname = document.createElement("span");
    hostname.className = "hop-host";
    hostname.textContent = host(hop.url);
    const url = document.createElement("span");
    url.className = "hop-url";
    url.textContent = compactUrl(hop.url);
    copy.append(hostname, url);

    const timing = document.createElement("span");
    timing.className = "hop-time";
    timing.textContent = formatTime(
      hop.endedAt && hop.startedAt ? hop.endedAt - hop.startedAt : NaN
    );

    item.append(code, copy, timing);
    pathList.appendChild(item);
  });

  const redirects = trace.hops.filter(
    (hop) => hop.statusCode >= 300 && hop.statusCode < 400
  ).length;
  hopCount.textContent = String(trace.hops.length);
  totalTime.textContent = formatTime(
    trace.completedAt ? trace.completedAt - trace.startedAt : NaN
  );
  copyButton.disabled = false;
  if (trace.error) {
    setStatus("issue", "Navigation error");
  } else if (redirects) {
    setStatus("busy", `${redirects} redirect${redirects === 1 ? "" : "s"}`);
  } else {
    setStatus("ok", "Direct");
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && tab.id;
  pageHost.textContent = host((tab && tab.url) || "");
  if (tabId === undefined || tabId === null) {
    setStatus("issue", "Unavailable");
    pathList.replaceChildren(empty("No active tab", "Open a normal website and try again."));
    return;
  }
  trace = await chrome.runtime.sendMessage({ type: "get-trace", tabId });
  render();
}

document.getElementById("reload").addEventListener("click", async () => {
  if (tabId === null) return;
  await chrome.runtime.sendMessage({ type: "clear-trace", tabId });
  setStatus("busy", "Tracing");
  pathList.replaceChildren(
    empty("Reloading this page", "Rediradar is recording the new navigation path.")
  );
  try {
    await chrome.tabs.reload(tabId);
  } catch {
    init();
  }
});

chrome.tabs.onUpdated.addListener((updatedTabId, changeInfo) => {
  if (updatedTabId === tabId && changeInfo.status === "complete") init();
});

// The side panel stays open across tab switches; follow the tab in view so
// "Reload & trace" never reloads a tab the user has left.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});
chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId === null || activeInfo.windowId === panelWindowId) init();
});

copyButton.addEventListener("click", async () => {
  if (!trace) return;
  const lines = trace.hops.map((hop) => {
    const timing = formatTime(
      hop.endedAt && hop.startedAt ? hop.endedAt - hop.startedAt : NaN
    );
    return `${hop.statusCode || (trace.error ? "ERROR" : "…")}  ${hop.url}  ${timing}`;
  });
  if (trace.error) lines.push(`Error: ${trace.error}`);
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    showToast("Redirect path copied");
  } catch {
    showToast("Chrome blocked the copy · click the panel and try again");
  }
});

init();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
