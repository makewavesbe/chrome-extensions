const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const pathList = document.getElementById("path");
const pageHost = document.getElementById("page-host");
const hopCount = document.getElementById("hop-count");
const totalTime = document.getElementById("total-time");
const hopWord = document.getElementById("hop-word");
const hopPath = document.getElementById("hop-path");
const advice = document.getElementById("advice");
const copyButton = document.getElementById("copy");
const hubspotButton = document.getElementById("hubspot");
const toast = document.getElementById("toast");

let tabId = null;
let trace = null;
let toastTimer = null;
let initRun = 0;
let tracingTimer = 0;

// A navigation that never completes (a download, an empty answer) must not
// leave the status on "Tracing".
const TRACING_TIMEOUT_MS = 15000;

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
    segment.style.setProperty("--n", String(index));
    segment.dataset.state = codeState(hop.statusCode, isLast && error);
    const label = document.createElement("span");
    label.textContent =
      index === shown.length - 1 && hops.length > shown.length
        ? `+${hops.length - shown.length + 1}`
        : isLast && error
          ? "!"
          : hop.statusCode || "…";
    segment.append(label);
    const end = node();
    end.style.setProperty("--n", String(index + 1));
    hopPath.append(segment, end);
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

const MAX_URL_TAIL = 140;

// Splits an address into its parts and says which of them differ from the
// previous stop, so the route can mark exactly what a redirect changed.
function urlParts(url, previousUrl) {
  let current;
  try {
    current = new URL(url);
  } catch {
    return [{ text: url, changed: false, kind: "raw" }];
  }
  let previous = null;
  let previousUnreadable = false;
  if (previousUrl) {
    try {
      previous = new URL(previousUrl);
    } catch {
      previousUnreadable = true;
    }
  }
  const clip = (text) =>
    text.length > MAX_URL_TAIL ? `${text.slice(0, MAX_URL_TAIL)}…` : text;
  const differs = (pick) => Boolean(previous) && pick(previous) !== pick(current);

  // Within the path, only the tail after the shared start is marked.
  const path = current.pathname;
  const previousPath = previous ? previous.pathname : path;
  let shared = 0;
  while (
    shared < path.length &&
    shared < previousPath.length &&
    path[shared] === previousPath[shared]
  ) {
    shared += 1;
  }
  const pathChanged = differs((u) => u.pathname);

  const parts = [
    { text: current.protocol.replace(":", ""), changed: differs((u) => u.protocol), kind: "scheme" },
    { text: "://", changed: false, kind: "separator" },
    { text: current.hostname, changed: differs((u) => u.hostname), kind: "host" },
    { text: current.port ? `:${current.port}` : "", changed: differs((u) => u.port), kind: "port" },
    { text: clip(path.slice(0, shared)), changed: false, kind: "path-start" },
    {
      text: clip(path.slice(shared)),
      changed: pathChanged && shared < path.length,
      kind: "path",
      shortened: pathChanged && shared >= path.length
    },
    { text: clip(current.search), changed: differs((u) => u.search), kind: "query" },
    { text: clip(current.hash), changed: differs((u) => u.hash), kind: "fragment" }
  ];
  parts.previousUnreadable = previousUnreadable;
  return parts;
}

// Says only what the addresses themselves show; the extension cannot know why
// a server redirects.
function stopReason(parts, { first, last, error, internal }) {
  if (error) return `Stopped here: ${error}`;
  let what = "";
  if (parts.length === 1 && parts[0].kind === "raw") {
    what = "This address could not be read";
  } else if (first) {
    what = "Where the navigation started";
  } else if (parts.previousUnreadable) {
    what = "Address changed";
  } else {
    const changed = new Set(
      parts.filter((part) => part.changed || part.shortened).map((part) => part.kind)
    );
    if (changed.has("host")) {
      what = "Sent to another host";
    } else {
      const names = [];
      if (changed.has("scheme")) names.push("scheme");
      if (changed.has("port")) names.push("port");
      if (changed.has("path")) names.push("path");
      if (changed.has("query")) names.push("query");
      if (changed.has("fragment")) names.push("fragment");
      if (!names.length) {
        what = "Same address requested again";
      } else {
        const list =
          names.length === 1
            ? names[0]
            : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
        what = `${list[0].toUpperCase()}${list.slice(1)} changed`;
      }
    }
  }
  if (internal) what += ". Chrome switched this one to HTTPS itself, the server was not asked";
  return last ? `${what}. Final page` : what;
}

function render() {
  pathList.replaceChildren();
  advice.hidden = true;
  if (!trace || !trace.hops.length) {
    setHopCount(0);
    setTotal(NaN);
    renderPath([], null);
    copyButton.disabled = true;
    hubspotButton.disabled = true;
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
    const isLast = index === trace.hops.length - 1;
    const isFinalError = isLast && trace.error;
    const previous = index > 0 ? trace.hops[index - 1] : null;
    const internal = /internal redirect/i.test(hop.statusLine || "");

    const item = document.createElement("li");
    item.className = "stop";
    item.style.setProperty("--n", String(Math.min(index, 6)));
    if (isLast) item.classList.add("is-final");

    const rail = document.createElement("span");
    rail.className = "stop-rail";
    const code = document.createElement("span");
    code.className = "stop-code";
    code.dataset.state = codeState(hop.statusCode, isFinalError);
    code.textContent = isFinalError ? "!" : hop.statusCode || "…";
    rail.append(code);

    const body = document.createElement("span");
    body.className = "stop-body";
    const url = document.createElement("span");
    url.className = "stop-url";
    const parts = urlParts(hop.url, previous && previous.url);
    for (const part of parts) {
      if (!part.text) continue;
      if (part.changed) {
        const mark = document.createElement("mark");
        mark.textContent = part.text;
        url.append(mark);
      } else {
        url.append(part.text);
      }
    }
    url.title = hop.url;

    const why = document.createElement("span");
    why.className = "stop-why";
    const reason = document.createElement("span");
    reason.textContent = stopReason(parts, {
      first: !previous,
      last: isLast,
      error: isFinalError ? trace.error : "",
      internal
    });
    const timing = document.createElement("span");
    timing.className = "stop-time";
    timing.textContent = formatTime(
      hop.endedAt && hop.startedAt ? hop.endedAt - hop.startedAt : NaN
    );
    why.append(reason);
    const hs = hubspotInfo(hop);
    if (hs) {
      const tag = document.createElement("span");
      tag.className = "stop-hubspot";
      tag.textContent = hs.label;
      if (hs.mappingId) tag.title = `Portal ${hs.portalId} · rule ${hs.mappingId}`;
      else tag.title = `Portal ${hs.portalId}`;
      why.append(tag);
    }
    why.append(timing);

    body.append(url, why);
    item.append(rail, body);
    pathList.appendChild(item);
  });

  // Redirects the server itself sent that led to a next stop. Chrome's own
  // HTTPS upgrade is not counted, and neither is a final 3xx answer.
  const serverRedirects = trace.hops.filter(
    (hop, index) =>
      index < trace.hops.length - 1 &&
      hop.statusCode >= 300 &&
      hop.statusCode < 400 &&
      !/internal redirect/i.test(hop.statusLine || "")
  ).length;
  advice.hidden = serverRedirects < 2 || Boolean(trace.error);
  if (!advice.hidden) {
    advice.textContent = `The server redirects ${serverRedirects} times in a row. If these are your own redirects, one straight to the final address is faster.`;
  }

  const redirects = trace.hops.filter(
    (hop, index) =>
      index < trace.hops.length - 1 && hop.statusCode >= 300 && hop.statusCode < 400
  ).length;
  setHopCount(trace.hops.length);
  setTotal(trace.completedAt ? trace.completedAt - trace.startedAt : NaN);
  renderPath(trace.hops, trace.error);
  copyButton.disabled = false;
  const portal = trace.hops.map(hubspotInfo).find(Boolean);
  hubspotButton.disabled = !portal;
  hubspotButton.dataset.portal = portal ? portal.portalId : "";
  if (trace.error) {
    setStatus("issue", "Navigation error");
  } else if (redirects) {
    setStatus("ok", `${redirects} redirect${redirects === 1 ? "" : "s"}`);
  } else {
    setStatus("ok", "Direct");
  }
}

async function init() {
  clearTimeout(tracingTimer);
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
  // would not happen again. Start from the first address instead, but only
  // when the trace belongs to the page in view and began with a plain GET:
  // a form result must never be requested again as if it were a link.
  const firstUrl = trace?.hops?.[0]?.url;
  const lastUrl = trace?.hops?.at(-1)?.url;
  const sameAddress = (a, b) => {
    try {
      const left = new URL(a);
      const right = new URL(b);
      left.hash = "";
      right.hash = "";
      return left.href === right.href;
    } catch {
      return false;
    }
  };
  let tabUrl = "";
  try {
    tabUrl = (await chrome.tabs.get(tabId)).url || "";
  } catch {
    tabUrl = "";
  }
  const restartFromFirst =
    Boolean(firstUrl) &&
    /^https?:/i.test(firstUrl) &&
    (trace.method || "GET") === "GET" &&
    sameAddress(lastUrl, tabUrl);
  await chrome.runtime.sendMessage({ type: "clear-trace", tabId }).catch(() => {});
  trace = null;
  copyButton.disabled = true;
  hubspotButton.disabled = true;
  setHopCount(null);
  setTotal(NaN);
  renderPath([], null);
  setStatus("busy", "Tracing");
  pathList.replaceChildren(
    empty("Reloading this page", "Rediradar is recording the new navigation path.")
  );
  clearTimeout(tracingTimer);
  tracingTimer = setTimeout(init, TRACING_TIMEOUT_MS);
  try {
    if (restartFromFirst) {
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

document.getElementById("scan").addEventListener("click", async () => {
  let tabUrl = "";
  try {
    tabUrl = (await chrome.tabs.get(tabId)).url || "";
  } catch {
    tabUrl = "";
  }
  if (!/^https?:/i.test(tabUrl)) {
    showToast("Open a normal website first");
    return;
  }
  chrome.tabs.create({ url: chrome.runtime.getURL(`scan.html?start=${encodeURIComponent(tabUrl)}`) });
});

hubspotButton.addEventListener("click", () => {
  const portal = hubspotButton.dataset.portal;
  if (!/^\d{1,12}$/.test(portal || "")) return;
  chrome.tabs.create({ url: `https://app.hubspot.com/url-redirects/${portal}` });
});

copyButton.addEventListener("click", async () => {
  if (!trace) return;
  const lines = trace.hops.map((hop) => {
    const timing = formatTime(
      hop.endedAt && hop.startedAt ? hop.endedAt - hop.startedAt : NaN
    );
    const hs = hubspotInfo(hop);
    return `${hop.statusCode || (trace.error ? "ERROR" : "…")}  ${hop.url}  ${timing}${hs ? `  [${hs.label}${hs.mappingId ? ` ${hs.mappingId}` : ""}]` : ""}`;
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
