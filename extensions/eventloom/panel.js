const elements = {
  statusPill: document.querySelector("#status-pill"),
  statusLabel: document.querySelector("#status-label"),
  pageHost: document.querySelector("#page-host"),
  refreshButton: document.querySelector("#refresh-button"),
  eventCount: document.querySelector("#event-count"),
  eventWord: document.querySelector("#event-word"),
  eventTicks: document.querySelector("#event-ticks"),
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
  announcer: document.querySelector("#announcer"),
  shell: document.querySelector(".shell"),
  logTable: document.querySelector("#log-panel"),
  tagLine: document.querySelector("#tag-line"),
  clearButton: document.querySelector("#clear-button"),
  liveHint: document.querySelector("#live-hint")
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
  accessExpired: false,
  // Set while another tab is in front; holds the tab Eventloom inspected.
  leftTabId: null,
  // A short word ("Scanning", "Unavailable") replaces the counts while set.
  notice: "Scanning",
  layerKey: "",
  firstLiveAt: null,
  cards: new Map()
};

const TICK_COUNT = 48;
// Only the real ID shapes, case-sensitive: a file such as /g-grid.js is not
// a GA4 tag. Floodlight (DC-) and Google tag (GT-) IDs keep their shapes too.
const TAG_ID_SOURCE =
  "\\b(?:GTM-[A-Z0-9]{4,}|GT-[A-Z0-9]{6,}|G-[A-Z0-9]{6,}|AW-\\d{6,}|DC-\\d{6,}|UA-\\d+-\\d+)\\b";

function scanPageDataLayers(tagIdSource) {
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
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
    }
    if (typeof value !== "object") return String(value);
    // Only the ancestors of this value count: an object reached twice
    // through siblings (items: [item, item]) is shared, not circular.
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    try {
      return serialiseChildren(value, seen, depth);
    } finally {
      seen.delete(value);
    }
  }

  function serialiseChildren(value, seen, depth) {
    const isArguments =
      Object.prototype.toString.call(value) === "[object Arguments]";
    if (Array.isArray(value) || isArguments) {
      return Array.from(value)
        .slice(0, 200)
        .map((item) => {
          try {
            return serialise(item, seen, depth + 1);
          } catch {
            return "[Unreadable]";
          }
        });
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
  const tagPattern = new RegExp(tagIdSource, "g");

  for (const node of document.querySelectorAll("script[src], iframe[src]")) {
    const source = node.src || "";
    for (const match of source.match(tagPattern) || []) {
      containerIds.add(match);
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
      .map((entry) => {
        // One unreadable entry must not fail the whole scan.
        try {
          return serialise(entry);
        } catch {
          return "[Unreadable]";
        }
      });
    layers.push({ name, total, offset, entries });
  }

  return {
    page: { title: document.title || location.hostname, url: location.href },
    layers,
    containers: [...containerIds].sort()
  };
}


// tone: busy | ok | issue | live. With a notice the status shows that word;
// without one it says how many events have a problem.
function setStatus(notice, tone = "ok") {
  state.notice = notice || "";
  elements.statusPill.dataset.tone = tone;
  updateStatusLine();
}

function withProblems() {
  return state.records.filter((record) => record.issues.length).length;
}

function updateStatusLine() {
  elements.liveIndicator.hidden = !state.live;
  if (state.notice) {
    elements.statusLabel.textContent = state.notice;
    return;
  }
  const count = withProblems();
  elements.statusLabel.textContent = count
    ? `${count} with a problem`
    : "No problems found";
}

function announce(message) {
  elements.announcer.textContent = "";
  requestAnimationFrame(() => {
    elements.announcer.textContent = message;
  });
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current page";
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
  elements.pageHost.textContent = url ? safeHost(url) : "Current tab";
  elements.pageHost.title = title;
}

function updateLayerSelect() {
  const names = [...new Set(state.records.map((record) => record.layer))];
  const key = names.join("\n");
  // Rebuilding the options on every live push would close an open menu.
  if (key === state.layerKey) return;
  state.layerKey = key;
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

function haystack(record) {
  if (record.haystack === undefined) {
    let text = `${record.name} ${record.layer} ${record.type}`;
    try {
      text += ` ${JSON.stringify(record.entry)}`;
    } catch {
      // A serialised entry should stringify, but the visible metadata still works.
    }
    record.haystack = text.toLowerCase();
  }
  return record.haystack;
}

function matchesTab(record, filter) {
  if (filter === "issues") return record.issues.length > 0;
  if (filter === "ecommerce") return record.type === "ecommerce";
  if (filter === "consent") return record.type === "consent";
  return true;
}

function filteredRecords() {
  const query = state.query.trim().toLowerCase();
  return state.records.filter((record) => {
    if (state.layer !== "all" && record.layer !== state.layer) return false;
    if (!matchesTab(record, state.filter)) return false;
    if (!query) return true;
    return haystack(record).includes(query);
  });
}

function isKeyEvent(record) {
  return record.type === "ecommerce" || record.type === "consent";
}

// Seconds since the first event captured live. Entries that were already in
// the page when it was scanned have no time Eventloom could know.
function timeLabel(record) {
  if (record.source !== "live" || !Number.isFinite(record.timestamp)) return "—";
  const seconds = Math.max(0, record.timestamp - state.firstLiveAt) / 1000;
  return `${seconds < 100 ? seconds.toFixed(1) : Math.round(seconds)} s`;
}

// ---------- Expanded data: label and value, nested values fold ----------

const PATH_SEPARATOR = "\u0001";

function pathKey(path) {
  return path.map(String).join(PATH_SEPARATOR);
}

function makeFlag(problem) {
  const flag = document.createElement("span");
  flag.className = "flag";
  flag.textContent = problem.short;
  flag.title = problem.message;
  return flag;
}

function formatScalar(value) {
  if (typeof value === "string") return JSON.stringify(value);
  if (value === null) return "null";
  return String(value);
}

function buildTree(value, path, index) {
  const list = document.createElement("ul");
  list.className = "tree";
  const isArray = Array.isArray(value);
  const keys = Object.keys(value);
  for (const key of keys) {
    list.append(buildTreeRow(key, value[key], [...path, key], index, isArray));
  }
  // A key that should exist and does not is drawn as an empty slot where it
  // belongs.
  for (const problem of index.missing.get(pathKey(path)) || []) {
    const key = problem.path[problem.path.length - 1];
    if (keys.includes(key)) continue;
    const item = document.createElement("li");
    item.className = "tree-row";
    const label = document.createElement("span");
    label.className = "tree-key";
    label.textContent = key;
    const slot = document.createElement("span");
    slot.className = "tree-slot";
    slot.textContent = "missing";
    slot.title = problem.message;
    item.append(label, slot);
    list.append(item);
  }
  return list;
}

function buildTreeRow(key, child, path, index, inArray) {
  const item = document.createElement("li");
  item.className = "tree-row";
  const label = document.createElement("span");
  label.className = "tree-key";
  label.textContent = inArray ? `[${key}]` : key;
  item.append(label);

  const nested = child !== null && typeof child === "object";
  const size = nested ? Object.keys(child).length : 0;
  if (nested && size) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "tree-toggle";
    toggle.textContent = Array.isArray(child) ? `[${size}]` : `{${size}}`;
    toggle.setAttribute("aria-label", `${key}, ${size} ${Array.isArray(child) ? "items" : "keys"}`);
    let children = null;
    const setOpen = (open) => {
      toggle.setAttribute("aria-expanded", String(open));
      if (open && !children) {
        children = buildTree(child, path, index);
        item.append(children);
      }
      if (children) children.hidden = !open;
    };
    toggle.addEventListener("click", () => {
      setOpen(toggle.getAttribute("aria-expanded") !== "true");
    });
    item.append(toggle);
    // Open the way to a problem so it is visible without hunting.
    setOpen(index.onPath.has(pathKey(path)));
  } else {
    const shown = document.createElement("span");
    shown.className = "tree-value";
    shown.textContent = nested ? (Array.isArray(child) ? "[]" : "{}") : formatScalar(child);
    item.append(shown);
  }
  for (const problem of index.at.get(pathKey(path)) || []) {
    item.insertBefore(makeFlag(problem), item.children[2] || null);
  }
  return item;
}

function problemIndex(record) {
  const index = { at: new Map(), missing: new Map(), onPath: new Set() };
  for (const problem of record.problems || []) {
    const key = pathKey(problem.path);
    if (problem.missing) {
      const parent = pathKey(problem.path.slice(0, -1));
      index.missing.set(parent, [...(index.missing.get(parent) || []), problem]);
    } else {
      index.at.set(key, [...(index.at.get(key) || []), problem]);
    }
    for (let depth = 1; depth < problem.path.length; depth += 1) {
      index.onPath.add(pathKey(problem.path.slice(0, depth)));
    }
  }
  return index;
}

function buildEventData(record) {
  const data = document.createElement("div");
  data.className = "event-data";
  const position = document.createElement("p");
  position.className = "muted event-position";
  position.textContent = `#${record.index + 1} in ${record.layer}`;
  data.append(position);
  const entry = record.entry;
  if (entry !== null && typeof entry === "object") {
    data.append(buildTree(entry, [], problemIndex(record)));
  } else {
    const value = document.createElement("p");
    value.className = "tree-value";
    value.textContent = formatScalar(entry);
    data.append(value);
  }
  const copy = document.createElement("button");
  copy.className = "mini copy-button";
  copy.type = "button";
  copy.dataset.recordId = record.id;
  copy.textContent = "Copy";
  copy.setAttribute("aria-label", `Copy ${record.name} JSON`);
  data.append(copy);
  return data;
}

function createEventCard(record) {
  const wrap = document.createElement("div");
  wrap.className = "event";
  wrap.dataset.type = record.type;

  const row = document.createElement("button");
  row.type = "button";
  row.className = "trow";
  row.setAttribute("aria-expanded", "false");

  const time = document.createElement("span");
  time.className = "num mono muted event-time";
  time.textContent = timeLabel(record);
  time.title = `#${record.index + 1} in ${record.layer}` +
    (time.textContent === "—" ? ". Already in the page when Eventloom scanned it" : "");

  const name = document.createElement("span");
  name.className = "event-name";
  const text = document.createElement("span");
  text.className = "mono";
  text.textContent = record.name;
  name.append(text);
  const kind = document.createElement("span");
  kind.className = "muted event-type";
  kind.textContent = ` ${record.type}`;
  name.append(kind);
  const problems = record.problems || [];
  // One flag with the first reason; the rest are listed in the open data.
  if (problems.length) name.append(" ", makeFlag(problems[0]));
  if (problems.length > 1) {
    const more = document.createElement("span");
    more.className = "muted event-more";
    more.textContent = ` +${problems.length - 1}`;
    more.title = problems.slice(1).map((problem) => problem.message).join("; ");
    name.append(more);
  }

  const layer = document.createElement("span");
  layer.className = "num muted event-layer";
  layer.textContent = record.layer;

  row.append(time, name, layer);
  wrap.append(row);

  let data = null;
  row.addEventListener("click", () => {
    const open = row.getAttribute("aria-expanded") !== "true";
    row.setAttribute("aria-expanded", String(open));
    if (open && !data) {
      data = buildEventData(record);
      wrap.append(data);
    }
    if (data) data.hidden = !open;
  });
  return wrap;
}

function showEmpty(title, copy) {
  elements.emptyTitle.textContent = title;
  elements.emptyCopy.textContent = copy;
  elements.emptyState.hidden = false;
}

function renderTicks() {
  const latest = state.records.slice(-TICK_COUNT);
  const ticks = elements.eventTicks;
  while (ticks.children.length > latest.length) ticks.lastChild.remove();
  while (ticks.children.length < latest.length) {
    const tick = document.createElement("span");
    tick.className = "event-tick";
    ticks.append(tick);
  }
  latest.forEach((record, index) => {
    const kind = isKeyEvent(record) ? "key" : "other";
    const tick = ticks.children[index];
    if (tick.dataset.kind !== kind) tick.dataset.kind = kind;
  });
}

// Reuses one element per record id, so a live push only adds the new line:
// open entries stay open, and focus and scroll stay where they were.
function renderTimeline(visible) {
  const liveIds = new Set(state.records.map((record) => record.id));
  for (const id of state.cards.keys()) {
    if (!liveIds.has(id)) state.cards.delete(id);
  }
  const wanted = visible.map((record) => {
    let card = state.cards.get(record.id);
    if (!card) {
      card = createEventCard(record);
      state.cards.set(record.id, card);
    }
    return card;
  });
  const timeline = elements.timeline;
  const wantedSet = new Set(wanted);
  for (const child of [...timeline.children]) {
    if (!wantedSet.has(child)) child.remove();
  }
  let added = false;
  wanted.forEach((card, index) => {
    const current = timeline.children[index];
    if (current !== card) {
      timeline.insertBefore(card, current || null);
      added = true;
    }
  });
  return added;
}

function updateTabs() {
  for (const button of elements.filterButtons) {
    const filter = button.dataset.filter;
    const count = state.records.filter((record) => matchesTab(record, filter)).length;
    button.querySelector(".tab-count").textContent = String(count);
  }
}

function updateTagLine() {
  const ids = state.scan?.containers || [];
  if (!state.scan || state.protected || state.accessExpired || state.leftTabId !== null) {
    elements.tagLine.hidden = true;
    return;
  }
  elements.tagLine.hidden = false;
  const cut = (state.scan.layers || []).filter(
    (layer) => layer.total > layer.entries.length
  );
  const partial = cut.map((layer) =>
    `Showing the latest ${layer.entries.length} of ${layer.total} entries in ${layer.name}.`
  );
  const tags = ids.length
    ? `Tag IDs in this page's scripts: ${ids.join(", ")}.`
    : "No tag IDs in this page's script or frame addresses.";
  elements.tagLine.textContent = [...partial, tags].join(" ");
}

function render() {
  state.renderQueued = false;
  // While live, the log follows new lines unless the user scrolled up.
  const scroller = elements.shell;
  const followed =
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;

  elements.eventCount.textContent = String(state.records.length);
  elements.eventWord.textContent = state.records.length === 1 ? "event" : "events";
  updateStatusLine();
  renderTicks();
  updateTabs();
  updateTagLine();
  elements.exportButton.disabled = state.records.length === 0;

  const visible = filteredRecords();
  const added = renderTimeline(visible);
  elements.emptyState.hidden = visible.length > 0;
  elements.logTable.classList.toggle("is-empty", visible.length === 0);

  if (!visible.length) {
    if (state.leftTabId !== null) {
      showEmpty("Another tab is in front.", "Click the Eventloom icon to inspect it.");
    } else if (state.accessExpired) {
      showEmpty(
        "Chrome withdrew access after the page changed.",
        "Click the Eventloom icon again."
      );
    } else if (!state.scan) {
      showEmpty("Reading the data layer…", "");
    } else if (state.protected) {
      showEmpty("Chrome does not let extensions read this page.", "");
    } else if (state.records.length === 0) {
      showEmpty(
        state.scan.layers.length
          ? "The data layer is empty."
          : "This page has no data layer yet.",
        "Start live to watch new pushes."
      );
    } else {
      showEmpty("No events match.", "");
    }
  }

  elements.timelineMeta.textContent = visible.length === state.records.length
    ? `${state.records.length} events`
    : `${visible.length} of ${state.records.length} events`;

  if (state.live && added && followed) {
    scroller.scrollTop = scroller.scrollHeight;
  }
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

async function executeFiles(files, world, tabId = state.tab.id) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files,
    world
  });
}

// ---------- Live bridge lifetime ----------
// The background stops the bridge when this page disconnects: popup closed,
// panel closed or reloaded. pagehide alone cannot await executeScript.

let bridgePort = null;

function reportLive() {
  if (typeof chrome === "undefined" || !chrome.runtime?.connect) return;
  const message = {
    type: "eventloom-live-state",
    live: state.live,
    tabId: state.live ? state.tab?.id ?? null : null
  };
  try {
    if (!bridgePort) {
      bridgePort = chrome.runtime.connect({ name: "eventloom-page" });
      bridgePort.onDisconnect.addListener(() => {
        bridgePort = null;
        // A restarted service worker forgets the live tab; tell it again.
        if (state.live) setTimeout(reportLive, 500);
      });
    }
    bridgePort.postMessage(message);
  } catch {
    bridgePort = null;
  }
}

// While live, Rescan would replace the captured rows with a snapshot, so it
// waits until capture stops; Clear is only offered while capturing.
function syncLiveControls() {
  elements.liveButton.classList.toggle("is-live", state.live);
  elements.liveButtonLabel.textContent = state.live ? "Stop live" : "Start live";
  elements.clearButton.hidden = !state.live;
  elements.liveHint.hidden = state.live || document.documentElement.dataset.surface !== "popup";
  const rescanTitle = state.live ? "Stop live capture to rescan" : "Rescan page";
  elements.refreshButton.title = rescanTitle;
  elements.refreshButton.setAttribute("aria-label", rescanTitle);
  if (state.live) elements.refreshButton.disabled = true;
}

function resetLiveControls() {
  state.live = false;
  syncLiveControls();
  elements.refreshButton.disabled = false;
  reportLive();
}

function issueTone() {
  return state.records.some((record) => record.issues.length) ? "issue" : "ok";
}

async function scanPage({ announceResult = false } = {}) {
  setStatus("Scanning", "busy");
  elements.refreshButton.disabled = true;
  state.accessExpired = false;
  state.protected = false;
  state.leftTabId = null;

  try {
    state.tab = await getActiveTab();
    updatePageContext();
    if (!state.tab || !Number.isInteger(state.tab.id) || !isInspectable(state.tab.url)) {
      throw new Error("protected");
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: state.tab.id },
      func: scanPageDataLayers,
      args: [TAG_ID_SOURCE],
      world: "MAIN"
    });
    const scan = results[0]?.result;
    if (!scan) throw new Error("empty-result");

    state.scan = scan;
    state.records = EventloomAnalyzer.analyzeScan(scan);
    state.firstLiveAt = null;
    // Snapshot ids repeat across scans; a replaced dataLayer must not reuse
    // the old rows. Reuse is only for live appends.
    state.cards.clear();
    updatePageContext(scan.page);
    updateLayerSelect();
    elements.liveButton.disabled = false;
    setStatus("", state.live ? "live" : issueTone());
    render();
    if (announceResult) {
      announce(`Scan complete. ${state.records.length} events found.`);
    }
  } catch (error) {
    resetLiveControls();
    state.scan = { layers: [], containers: [] };
    state.records = [];
    elements.liveButton.disabled = true;
    elements.exportButton.disabled = true;
    // A normal website that refuses the script means activeTab is gone.
    if (isInspectable(state.tab?.url) && error?.message !== "empty-result") {
      state.accessExpired = true;
      setStatus("Click the icon to inspect", "issue");
    } else {
      state.protected = true;
      setStatus("Unavailable", "issue");
    }
    render();
  } finally {
    elements.refreshButton.disabled = state.live;
  }
}

async function startLive() {
  elements.liveButton.disabled = true;
  try {
    await executeFiles(["bridge-isolated.js"], "ISOLATED");
    await executeFiles(["bridge-main.js"], "MAIN");
    state.live = true;
    syncLiveControls();
    reportLive();
    setStatus("", "live");
    announce("Live data layer capture started.");
    render();
  } catch {
    state.accessExpired = true;
    setStatus("Access expired", "issue");
    announce("Page access expired. Click the Eventloom icon again.");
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
  resetLiveControls();
  if (!state.accessExpired) {
    setStatus("", issueTone());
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
  const selectTab = (button, focus = false) => {
    state.filter = button.dataset.filter;
    for (const sibling of elements.filterButtons) {
      const selected = sibling === button;
      sibling.setAttribute("aria-selected", String(selected));
      sibling.tabIndex = selected ? 0 : -1;
    }
    elements.logTable.setAttribute("aria-labelledby", button.id);
    if (focus) button.focus();
    render();
  };
  elements.filterButtons.forEach((button, index) => {
    button.addEventListener("click", () => selectTab(button));
    // Arrow keys move between tabs, as in any tab list.
    button.addEventListener("keydown", (event) => {
      const last = elements.filterButtons.length - 1;
      const next = {
        ArrowRight: index === last ? 0 : index + 1,
        ArrowLeft: index === 0 ? last : index - 1,
        Home: 0,
        End: last
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(elements.filterButtons[next], true);
    });
  });
  elements.liveButton.addEventListener("click", () => {
    if (state.live) {
      stopLive();
    } else {
      startLive();
    }
  });
  elements.exportButton.addEventListener("click", exportRecords);
  elements.clearButton.addEventListener("click", () => {
    state.records = [];
    state.cards.clear();
    state.firstLiveAt = null;
    render();
    elements.searchInput.focus();
    announce("Log cleared. New pushes appear as they happen.");
  });
  elements.timeline.addEventListener("click", (event) => {
    const button = event.target.closest(".copy-button");
    if (button) copyRecord(button.dataset.recordId, button);
  });
}

function leaveInspectedTab() {
  state.leftTabId = state.tab.id;
  state.scan = { layers: [], containers: [] };
  state.records = [];
  elements.liveButton.disabled = true;
  elements.exportButton.disabled = true;
  elements.pageHost.textContent = "Other tab";
  elements.pageHost.title = "";
  setStatus("Click the icon to inspect", "issue");
  render();
  announce("Different tab selected. Click Eventloom to inspect it.");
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
      // The clock starts at the first captured event, whatever tab is shown.
      if (state.firstLiveAt === null) state.firstLiveAt = record.timestamp;
      state.records.push(record);
      if (state.records.length > 600) state.records.shift();
      updateLayerSelect();
      queueRender();
    }
    if (
      message?.type === "eventloom-page-changed" &&
      message.tabId === state.tab?.id &&
      state.leftTabId === null
    ) {
      resetLiveControls();
      state.accessExpired = true;
      state.scan = { layers: [], containers: [] };
      state.records = [];
      elements.liveButton.disabled = true;
      setStatus("Reopen", "issue");
      updatePageContext();
      render();
      announce("Page changed. Click the Eventloom icon again.");
    }
    if (
      message?.type === "eventloom-page-changed" &&
      message.tabId === state.leftTabId
    ) {
      // The tab we left navigated, so its activeTab grant is gone.
      state.leftTabId = -1;
    }
    if (
      message?.type === "eventloom-tab-activated" &&
      Number.isInteger(state.tab?.id) &&
      // Panels in other windows hear this broadcast too.
      (!Number.isInteger(state.tab.windowId) ||
        message.windowId === state.tab.windowId)
    ) {
      if (message.tabId !== state.tab.id && state.leftTabId === null) {
        const leave = async () => {
          if (state.live) await stopLive({ quiet: true });
          leaveInspectedTab();
        };
        leave();
      } else if (message.tabId === state.tab.id && state.leftTabId === state.tab.id) {
        // Back on the inspected tab: its activeTab grant still holds.
        scanPage({ announceResult: true });
      }
    }
    if (
      (message?.type === "sidepanel-action-invoked" ||
        message?.type === "eventloom-action-invoked") &&
      Number.isInteger(message.tabId)
    ) {
      const inspectInvokedTab = async () => {
        if (state.live && message.tabId === state.tab?.id) {
          announce("Live capture continues on this tab.");
          return;
        }
        if (state.live) {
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
  setStatus("", "issue");
  render();
}

bindEvents();
syncLiveControls();

if (typeof chrome !== "undefined" && chrome.tabs && chrome.scripting) {
  bindRuntime();
  scanPage();
} else {
  loadPreview();
}
