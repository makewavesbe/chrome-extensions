const elements = {
  statusPill: document.querySelector("#status-pill"),
  statusLabel: document.querySelector("#status-label"),
  pageInitial: document.querySelector("#page-initial"),
  pageTitle: document.querySelector("#page-title"),
  pageHost: document.querySelector("#page-host"),
  refreshButton: document.querySelector("#refresh-button"),
  eventCount: document.querySelector("#event-count"),
  issueCount: document.querySelector("#issue-count"),
  commerceCount: document.querySelector("#commerce-count"),
  containerCount: document.querySelector("#container-count"),
  searchInput: document.querySelector("#search-input"),
  layerSelect: document.querySelector("#layer-select"),
  filterButtons: [...document.querySelectorAll(".filter-button")],
  timelineMeta: document.querySelector("#timeline-meta"),
  timeline: document.querySelector("#timeline"),
  liveIndicator: document.querySelector("#live-indicator"),
  emptyState: document.querySelector("#empty-state"),
  emptyTitle: document.querySelector("#empty-title"),
  emptyCopy: document.querySelector("#empty-copy"),
  liveButton: document.querySelector("#live-button"),
  liveButtonLabel: document.querySelector("#live-button-label"),
  exportButton: document.querySelector("#export-button"),
  announcer: document.querySelector("#announcer")
};

const state = {
  tab: null,
  scan: null,
  records: [],
  live: false,
  filter: "all",
  query: "",
  layer: "all",
  liveCounter: 0,
  renderQueued: false,
  accessExpired: false
};

function scanPageDataLayers() {
  function serialise(value, seen = new WeakSet(), depth = 0) {
    if (value === null || value === undefined) return value ?? null;
    if (typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "function") return "[Function]";
    if (typeof value === "symbol") return String(value);
    if (depth > 7) return "[Max depth]";
    if (typeof Node !== "undefined" && value instanceof Node) {
      return `[${value.nodeName || "Node"}]`;
    }
    if (value instanceof Date) return value.toISOString();
    if (typeof value !== "object") return String(value);
    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    const isArguments =
      Object.prototype.toString.call(value) === "[object Arguments]";
    if (Array.isArray(value) || isArguments) {
      return Array.from(value)
        .slice(0, 200)
        .map((item) => serialise(item, seen, depth + 1));
    }

    const output = {};
    for (const key of Object.keys(value).slice(0, 120)) {
      try {
        output[key] = serialise(value[key], seen, depth + 1);
      } catch {
        output[key] = "[Unreadable]";
      }
    }
    return output;
  }

  const names = new Set(["dataLayer"]);
  const containerIds = new Set();
  const tagPattern =
    /\b(?:GTM-[A-Z0-9]+|GT-[A-Z0-9]+|G-[A-Z0-9]+|AW-[0-9]+|DC-[0-9]+|UA-[0-9]+-[0-9]+)\b/gi;

  for (const node of document.querySelectorAll("script[src], iframe[src]")) {
    const source = node.src || "";
    for (const match of source.match(tagPattern) || []) {
      containerIds.add(match.toUpperCase());
    }
    try {
      const url = new URL(source, location.href);
      const customName = url.searchParams.get("l");
      if (customName) names.add(customName);
    } catch {
      // Ignore unreadable third-party URLs.
    }
  }

  for (const name of Object.getOwnPropertyNames(window)) {
    if (/datalayer/i.test(name)) names.add(name);
  }

  const layers = [];
  for (const name of names) {
    let layer;
    try {
      layer = window[name];
    } catch {
      continue;
    }
    if (!Array.isArray(layer)) continue;
    const total = layer.length;
    const offset = Math.max(0, total - 500);
    const entries = layer
      .slice(offset)
      .map((entry) => serialise(entry));
    layers.push({ name, total, offset, entries });
  }

  return {
    page: { title: document.title || location.hostname, url: location.href },
    layers,
    containers: [...containerIds].sort()
  };
}

function setStatus(label, tone = "ok") {
  elements.statusLabel.textContent = label;
  elements.statusPill.dataset.tone = tone;
}

function announce(message) {
  elements.announcer.textContent = "";
  requestAnimationFrame(() => {
    elements.announcer.textContent = message;
  });
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Current page";
  }
}

function isInspectable(url) {
  return /^https?:\/\//i.test(url || "");
}

function updatePageContext(page) {
  const title = page?.title || state.tab?.title || "Current page";
  const url = page?.url || state.tab?.url || "";
  const host = safeHost(url);
  elements.pageTitle.textContent = title;
  elements.pageHost.textContent = host;
  elements.pageInitial.textContent = (host[0] || "—").toUpperCase();
}

function updateLayerSelect() {
  const names = [...new Set(state.records.map((record) => record.layer))];
  const previous = state.layer;
  elements.layerSelect.replaceChildren();
  const all = document.createElement("option");
  all.value = "all";
  all.textContent = names.length > 1 ? `All layers · ${names.length}` : "All layers";
  elements.layerSelect.append(all);
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    elements.layerSelect.append(option);
  }
  state.layer = previous === "all" || names.includes(previous) ? previous : "all";
  elements.layerSelect.value = state.layer;
}

function filteredRecords() {
  const query = state.query.trim().toLowerCase();
  return state.records.filter((record) => {
    if (state.layer !== "all" && record.layer !== state.layer) return false;
    if (state.filter === "issues" && record.issues.length === 0) return false;
    if (state.filter === "ecommerce" && record.type !== "ecommerce") return false;
    if (state.filter === "consent" && record.type !== "consent") return false;
    if (!query) return true;
    let haystack = `${record.name} ${record.layer} ${record.type}`;
    try {
      haystack += ` ${JSON.stringify(record.entry)}`;
    } catch {
      // A serialised entry should stringify, but the visible metadata still works.
    }
    return haystack.toLowerCase().includes(query);
  });
}

function createEventCard(record) {
  const card = document.createElement("details");
  card.className = "event-card";
  card.dataset.source = record.source;
  if (record.issues.length) card.classList.add("has-issues");

  const summary = document.createElement("summary");
  summary.className = "event-summary";

  const node = document.createElement("span");
  node.className = "event-node";
  node.setAttribute("aria-hidden", "true");
  node.append(document.createElement("span"));

  const main = document.createElement("span");
  main.className = "event-main";
  const name = document.createElement("span");
  name.className = "event-name";
  name.textContent = record.name;

  const meta = document.createElement("span");
  meta.className = "event-meta";
  const type = document.createElement("span");
  type.className = "type-pill";
  type.dataset.type = record.type;
  type.textContent = record.type;
  meta.append(type);

  if (record.issues.length) {
    const issue = document.createElement("span");
    issue.className = "issue-pill";
    issue.textContent = `${record.issues.length} ${record.issues.length === 1 ? "issue" : "issues"}`;
    meta.append(issue);
  }

  const layer = document.createElement("span");
  layer.className = "layer-name";
  layer.textContent = record.layer;
  meta.append(layer);
  main.append(name, meta);

  const index = document.createElement("span");
  index.className = "event-index";
  index.textContent = record.source === "live" ? "now" : `#${record.index + 1}`;
  summary.append(node, main, index);

  const details = document.createElement("div");
  details.className = "event-details";
  if (record.issues.length) {
    const issues = document.createElement("ul");
    issues.className = "issues-list";
    for (const issueText of record.issues) {
      const item = document.createElement("li");
      item.textContent = issueText;
      issues.append(item);
    }
    details.append(issues);
  }

  const jsonWrap = document.createElement("div");
  jsonWrap.className = "json-wrap";
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  code.textContent = JSON.stringify(record.entry, null, 2);
  pre.append(code);
  const copy = document.createElement("button");
  copy.className = "copy-button";
  copy.type = "button";
  copy.dataset.recordId = record.id;
  copy.textContent = "Copy";
  copy.setAttribute("aria-label", `Copy ${record.name} JSON`);
  jsonWrap.append(pre, copy);
  details.append(jsonWrap);
  card.append(summary, details);
  return card;
}

function showEmpty(title, copy) {
  elements.emptyTitle.textContent = title;
  elements.emptyCopy.textContent = copy;
  elements.emptyState.hidden = false;
}

function render() {
  state.renderQueued = false;
  const summary = EventloomAnalyzer.summarize(
    state.records,
    state.scan?.containers || []
  );
  elements.eventCount.textContent = String(summary.events);
  elements.issueCount.textContent = String(summary.issues);
  elements.commerceCount.textContent = String(summary.ecommerce);
  elements.containerCount.textContent = String(summary.containers);
  elements.exportButton.disabled = state.records.length === 0;

  const visible = filteredRecords().slice().reverse();
  elements.timeline.replaceChildren(...visible.map(createEventCard));
  elements.emptyState.hidden = visible.length > 0;

  if (!visible.length) {
    if (state.accessExpired) {
      showEmpty(
        "Page access expired",
        "Chrome removes temporary access after navigation. Open Eventloom from the toolbar again on the loaded page."
      );
    } else if (!state.scan) {
      showEmpty(
        "Scanning this page",
        "Eventloom is looking for data layers and tag containers."
      );
    } else if (state.records.length === 0) {
      showEmpty(
        "No data layer entries yet",
        state.scan.layers.length
          ? "A data layer exists but is empty. Start live capture to watch new pushes."
          : "No array-based data layer was found. Rescan after the page creates one, then start live capture."
      );
    } else {
      showEmpty(
        "No matching events",
        "Try another filter, layer, or search term."
      );
    }
  }

  const suffix = visible.length === state.records.length
    ? `${state.records.length} captured`
    : `${visible.length} of ${state.records.length}`;
  elements.timelineMeta.textContent = state.live
    ? `${suffix} · watching new pushes`
    : `${suffix} · page snapshot`;
}

function queueRender() {
  if (state.renderQueued) return;
  state.renderQueued = true;
  requestAnimationFrame(render);
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function executeFiles(files, world) {
  await chrome.scripting.executeScript({
    target: { tabId: state.tab.id },
    files,
    world
  });
}

async function scanPage({ announceResult = false } = {}) {
  setStatus("Scanning", "busy");
  elements.refreshButton.disabled = true;
  state.accessExpired = false;

  try {
    state.tab = await getActiveTab();
    updatePageContext();
    if (!state.tab || !Number.isInteger(state.tab.id) || !isInspectable(state.tab.url)) {
      throw new Error("protected");
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: state.tab.id },
      func: scanPageDataLayers,
      world: "MAIN"
    });
    const scan = results[0]?.result;
    if (!scan) throw new Error("empty-result");

    state.scan = scan;
    state.records = EventloomAnalyzer.analyzeScan(scan);
    updatePageContext(scan.page);
    updateLayerSelect();
    elements.liveButton.disabled = false;
    const hasIssues = state.records.some((record) => record.issues.length);
    if (state.live) {
      setStatus("Live", "live");
    } else {
      setStatus(hasIssues ? "Review" : "Local only", hasIssues ? "issue" : "ok");
    }
    render();
    if (announceResult) {
      announce(`Scan complete. ${state.records.length} events found.`);
    }
  } catch (error) {
    state.live = false;
    state.scan = { layers: [], containers: [] };
    state.records = [];
    elements.liveButton.classList.remove("is-live");
    elements.liveButtonLabel.textContent = "Start live";
    elements.liveIndicator.hidden = true;
    elements.liveButton.disabled = true;
    elements.exportButton.disabled = true;
    setStatus("Unavailable", "issue");
    showEmpty(
      "Chrome protects this page",
      "Extensions cannot inspect Chrome settings, the Web Store, new-tab pages, or some browser-owned URLs. Open a normal website and click Eventloom again."
    );
    render();
  } finally {
    elements.refreshButton.disabled = false;
  }
}

async function startLive() {
  elements.liveButton.disabled = true;
  try {
    await executeFiles(["bridge-isolated.js"], "ISOLATED");
    await executeFiles(["bridge-main.js"], "MAIN");
    state.live = true;
    elements.liveButton.classList.add("is-live");
    elements.liveButtonLabel.textContent = "Stop live";
    elements.liveIndicator.hidden = false;
    setStatus("Live", "live");
    announce("Live data layer capture started.");
    render();
  } catch {
    setStatus("Access expired", "issue");
    state.accessExpired = true;
    announce("Page access expired. Open Eventloom from the toolbar again.");
    render();
  } finally {
    elements.liveButton.disabled = state.accessExpired;
  }
}

async function stopLive({ quiet = false } = {}) {
  elements.liveButton.disabled = true;
  try {
    await executeFiles(["bridge-stop-main.js"], "MAIN");
    await executeFiles(["bridge-stop-isolated.js"], "ISOLATED");
  } catch {
    // The page may have navigated, which already removes the bridge.
  }
  state.live = false;
  elements.liveButton.classList.remove("is-live");
  elements.liveButtonLabel.textContent = "Start live";
  elements.liveIndicator.hidden = true;
  if (!state.accessExpired) {
    const hasIssues = state.records.some((record) => record.issues.length);
    setStatus(hasIssues ? "Review" : "Local only", hasIssues ? "issue" : "ok");
    elements.liveButton.disabled = false;
  }
  if (!quiet) announce("Live capture stopped.");
  render();
}

async function refreshPage() {
  if (state.live) {
    try {
      await executeFiles(["bridge-main.js"], "MAIN");
    } catch {
      // scanPage will surface an expired activeTab grant.
    }
  }
  await scanPage({ announceResult: true });
}

function exportRecords() {
  const payload = {
    exportedAt: new Date().toISOString(),
    page: state.scan?.page || null,
    containers: state.scan?.containers || [],
    layers: [...new Set(state.records.map((record) => record.layer))],
    events: state.records.map((record) => ({
      index: record.index,
      layer: record.layer,
      source: record.source,
      timestamp: record.timestamp,
      name: record.name,
      type: record.type,
      issues: record.issues,
      data: record.entry
    }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const host = safeHost(state.scan?.page?.url || state.tab?.url || "page");
  link.href = url;
  link.download = `eventloom-${host}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce("Event timeline exported as JSON.");
}

async function copyRecord(recordId, button) {
  const record = state.records.find((item) => item.id === recordId);
  if (!record) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(record.entry, null, 2));
    const original = button.textContent;
    button.textContent = "Copied";
    announce(`${record.name} JSON copied.`);
    setTimeout(() => {
      button.textContent = original;
    }, 1200);
  } catch {
    announce("Chrome could not copy this event.");
  }
}

function bindEvents() {
  elements.refreshButton.addEventListener("click", refreshPage);
  elements.searchInput.addEventListener("input", (event) => {
    state.query = event.currentTarget.value;
    queueRender();
  });
  elements.layerSelect.addEventListener("change", (event) => {
    state.layer = event.currentTarget.value;
    render();
  });
  for (const button of elements.filterButtons) {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      for (const sibling of elements.filterButtons) {
        const active = sibling === button;
        sibling.classList.toggle("is-active", active);
        sibling.setAttribute("aria-pressed", String(active));
      }
      render();
    });
  }
  elements.liveButton.addEventListener("click", () => {
    if (state.live) {
      stopLive();
    } else {
      startLive();
    }
  });
  elements.exportButton.addEventListener("click", exportRecords);
  elements.timeline.addEventListener("click", (event) => {
    const button = event.target.closest(".copy-button");
    if (button) copyRecord(button.dataset.recordId, button);
  });
}

function bindRuntime() {
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (
      message?.type === "eventloom-live-entry" &&
      sender.tab?.id === state.tab?.id &&
      state.live
    ) {
      const record = EventloomAnalyzer.analyzeEntry(
        message.entry,
        state.liveCounter++,
        message.layer || "dataLayer",
        "live",
        message.timestamp || Date.now()
      );
      state.records.push(record);
      if (state.records.length > 600) state.records.shift();
      updateLayerSelect();
      queueRender();
    }
    if (
      message?.type === "eventloom-page-changed" &&
      message.tabId === state.tab?.id
    ) {
      state.live = false;
      state.accessExpired = true;
      state.scan = { layers: [], containers: [] };
      state.records = [];
      elements.liveButton.classList.remove("is-live");
      elements.liveButtonLabel.textContent = "Start live";
      elements.liveButton.disabled = true;
      elements.liveIndicator.hidden = true;
      setStatus("Reopen", "issue");
      updatePageContext();
      render();
      announce("Page changed. Reopen Eventloom from the toolbar.");
    }
    if (
      message?.type === "eventloom-tab-activated" &&
      Number.isInteger(state.tab?.id) &&
      message.tabId !== state.tab.id &&
      // Panels in other windows hear this broadcast too.
      (!Number.isInteger(state.tab.windowId) ||
        message.windowId === state.tab.windowId)
    ) {
      const leaveCurrentTab = async () => {
        if (state.live) await stopLive({ quiet: true });
        state.accessExpired = true;
        state.scan = { layers: [], containers: [] };
        state.records = [];
        elements.liveButton.disabled = true;
        elements.exportButton.disabled = true;
        setStatus("Reopen", "issue");
        elements.pageTitle.textContent = "Different tab selected";
        elements.pageHost.textContent = "Click Eventloom to inspect this tab";
        elements.pageInitial.textContent = "—";
        render();
        announce("Different tab selected. Click Eventloom to inspect it.");
      };
      leaveCurrentTab();
    }
    if (
      message?.type === "eventloom-action-invoked" &&
      Number.isInteger(message.tabId)
    ) {
      const inspectInvokedTab = async () => {
        if (state.live && message.tabId !== state.tab?.id) {
          await stopLive({ quiet: true });
        }
        await scanPage({ announceResult: true });
      };
      inspectInvokedTab();
    }
  });
}

function loadPreview() {
  const previewScan = {
    page: {
      title: "Checkout — Example Store",
      url: "https://shop.example/checkout"
    },
    containers: ["GTM-N8X4Q2"],
    layers: [{
      name: "dataLayer",
      total: 4,
      offset: 0,
      entries: [
        { "gtm.start": 1784892320000, event: "gtm.js" },
        { event: "page_view", page_type: "checkout" },
        { event: "consent_update", analytics_storage: "granted" },
        {
          event: "purchase",
          ecommerce: {
            value: "149.00",
            items: [{ item_name: "Cloud Lamp", quantity: 1 }]
          }
        }
      ]
    }]
  };
  state.scan = previewScan;
  state.records = EventloomAnalyzer.analyzeScan(previewScan);
  updatePageContext(previewScan.page);
  updateLayerSelect();
  elements.liveButton.disabled = false;
  setStatus("Review", "issue");
  render();
}

bindEvents();

if (typeof chrome !== "undefined" && chrome.tabs && chrome.scripting) {
  bindRuntime();
  scanPage();
} else {
  loadPreview();
}
