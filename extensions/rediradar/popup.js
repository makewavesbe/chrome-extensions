const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const pathList = document.getElementById("path");
const pageHost = document.getElementById("page-host");
const hopCount = document.getElementById("hop-count");
const totalTime = document.getElementById("total-time");
const hopWord = document.getElementById("hop-word");
const hopPath = document.getElementById("hop-path");
const copyButton = document.getElementById("copy");
const toast = document.getElementById("toast");

let tabId = null;
let trace = null;
let toastTimer = null;
let initRun = 0;

const MAX_PATH_SEGMENTS = 6;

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

// The scheme stays visible: an http → https hop has the same host and path.
function compactUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//…${parsed.pathname}${parsed.search}${parsed.hash}`;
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

function setTotal(ms) {
  totalTime.textContent = Number.isFinite(ms) ? ` · ${formatTime(ms)}` : "";
}

function setHopCount(count) {
  hopCount.textContent = count === null ? "—" : String(count);
  hopWord.textContent = count === 1 ? "hop" : "hops";
}

function renderPath(hops, error) {
  hopPath.replaceChildren();
  if (!hops.length) return;
  const shown = hops.slice(0, MAX_PATH_SEGMENTS);
  const node = () => {
    const dot = document.createElement("span");
    dot.className = "hop-node";
    return dot;
  };
  hopPath.append(node());
  shown.forEach((hop, index) => {
    const isLast = index === hops.length - 1;
    const segment = document.createElement("span");
    segment.className = "hop-segment";
    segment.dataset.state = codeState(hop.statusCode, isLast && error);
    const label = document.createElement("span");
    label.textContent =
      index === shown.length - 1 && hops.length > shown.length
        ? `+${hops.length - shown.length + 1}`
        : isLast && error
          ? "!"
          : hop.statusCode || "…";
    segment.append(label);
    hopPath.append(segment, node());
  });
}

function empty(title, note) {
  const item = document.createElement("li");
  item.className = "empty";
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
    setHopCount(0);
    setTotal(NaN);
    renderPath([], null);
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
    item.className = "hop row";

    const code = document.createElement("span");
    const isFinalError = index === trace.hops.length - 1 && trace.error;
    code.className = "chip";
    code.dataset.state = codeState(hop.statusCode, isFinalError);
    code.textContent = isFinalError ? "!" : hop.statusCode || "…";

    const copy = document.createElement("span");
    copy.className = "row-main";
    const hostname = document.createElement("span");
    hostname.className = "row-title";
    hostname.textContent = host(hop.url);
    const url = document.createElement("span");
    url.className = "row-sub";
    url.textContent = compactUrl(hop.url);
    copy.append(hostname, url);
    if (/internal redirect/i.test(hop.statusLine || "")) {
      const note = document.createElement("span");
      note.className = "row-sub hop-note";
      note.textContent = "Chrome's own HTTPS upgrade, not sent by the server";
      copy.append(note);
    }

    const timing = document.createElement("span");
    timing.className = "row-end";
    timing.textContent = formatTime(
      hop.endedAt && hop.startedAt ? hop.endedAt - hop.startedAt : NaN
    );

    item.append(code, copy, timing);
    pathList.appendChild(item);
  });

  const redirects = trace.hops.filter(
    (hop) => hop.statusCode >= 300 && hop.statusCode < 400
  ).length;
  setHopCount(trace.hops.length);
  setTotal(trace.completedAt ? trace.completedAt - trace.startedAt : NaN);
  renderPath(trace.hops, trace.error);
  copyButton.disabled = false;
  if (trace.error) {
    setStatus("issue", "Navigation error");
  } else if (redirects) {
    setStatus("ok", `${redirects} redirect${redirects === 1 ? "" : "s"}`);
  } else {
    setStatus("ok", "Direct");
  }
}

async function init() {
  const run = ++initRun;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (run !== initRun) return;
  tabId = tab && tab.id;
  pageHost.textContent = host((tab && tab.url) || "");
  if (tabId === undefined || tabId === null) {
    setStatus("issue", "Unavailable");
    setHopCount(null);
    setTotal(NaN);
    renderPath([], null);
    pathList.replaceChildren(empty("No active tab", "Open a normal website and try again."));
    return;
  }
  const answer = await chrome.runtime.sendMessage({ type: "get-trace", tabId });
  if (run !== initRun) return;
  trace = answer;
  render();
}

document.getElementById("reload").addEventListener("click", async () => {
  if (tabId === null) return;
  // A plain reload requests the final address, so the redirects that led here
  // would not happen again. Start from the first address of the chain instead.
  const firstUrl = trace?.hops?.[0]?.url;
  setStatus("busy", "Tracing");
  try {
    if (firstUrl && /^https?:/i.test(firstUrl)) {
      await chrome.tabs.update(tabId, { url: firstUrl });
    } else {
      await chrome.tabs.reload(tabId);
    }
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
