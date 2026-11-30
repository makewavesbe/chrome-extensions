const groupsRoot = document.getElementById("signal-groups");
const othersFold = document.getElementById("others-fold");
const othersSummary = document.getElementById("others-summary");
const otherGroups = document.getElementById("other-groups");
const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const flaggedCount = document.getElementById("flagged-count");
const extCells = document.getElementById("ext-cells");
const pageHost = document.getElementById("page-host");
const copyReportButton = document.getElementById("copy-report");
const refreshButton = document.getElementById("refresh");
const toast = document.getElementById("toast");
const isolationBar = document.getElementById("isolation-bar");
const culpritTitle = document.getElementById("culprit-title");
const isolationStatus = document.getElementById("isolation-status");
const question = document.getElementById("question");
const questionText = document.getElementById("question-text");
const brokenButton = document.getElementById("answer-broken");
const worksButton = document.getElementById("answer-works");
const suspectsFold = document.getElementById("suspects");
const suspectsSummary = document.getElementById("suspects-summary");
const suspectList = document.getElementById("suspect-list");
const runIsolationButton = document.getElementById("run-isolation");
const viewTabs = [...document.querySelectorAll('[role="tab"]')];

const SELF_ID = chrome.runtime.id;
const ISOLATION_KEY = "isolationTest";
const MAX_EXT_CELLS = 48;
// Outside a test a row switch only arms on the first press; it disarms after
// this long, and a second press sooner than CONFIRM_GUARD_MS is ignored as
// the tail of a double-click.
const CONFIRM_WINDOW_MS = 4000;
const CONFIRM_GUARD_MS = 400;

let activeTabId = null;
let activeTabUrl = "";
let extensions = [];
let signalGroups = [];
let toastTimer = 0;
let refreshTimer = 0;
// { snapshot: ids enabled before the test, halving: state from halving.js }
let isolation = null;
let isolationBusy = false;
// What the last finished test found, shown until the panel closes.
let lastResult = null;
let currentView = "audit";
const actionItems = new Map();

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
}

function hostFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "this site";
  } catch {
    return "this site";
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => toast.classList.remove("is-open"),
    2600
  );
}

function sheetLine(text) {
  const line = document.createElement("p");
  line.className = "sheet-line";
  line.textContent = text;
  return line;
}

const INSTALL_SOURCES = {
  normal: "Chrome Web Store",
  development: "loaded unpacked",
  sideload: "installed by other software",
  admin: "installed by policy",
  other: "unknown source"
};

function extensionNote(info) {
  const source = INSTALL_SOURCES[info.installType] || INSTALL_SOURCES.other;
  return `v${info.version} · ${source}`;
}

function extensionItem(info, url, selfId) {
  const assessment = assessExtension(info, selfId);
  const matchesSite = Boolean(
    url && info.enabled && extensionCanModifyUrl(info, url)
  );
  const togglable = info.mayDisable !== false && info.id !== selfId;

  return {
    id: info.id,
    label: info.name,
    value: assessment.summary || "No flagged permissions",
    note: extensionNote(info),
    installType: info.installType,
    state: info.enabled ? assessment.state : "info",
    group: info.enabled ? assessment.group : "disabled",
    badge: matchesSite ? "This site" : info.enabled ? "" : "Off",
    enabled: info.enabled,
    matchesSite,
    reach: reachWords(info, matchesSite),
    reason: flagReason(info),
    flags: assessment.flags,
    action: togglable ? { type: "toggle" } : null
  };
}

const GROUP_DEFINITIONS = [
  { key: "attention", label: "Needs a look" },
  { key: "interferes", label: "May interfere with sites" },
  { key: "expected", label: "Expected broad access" },
  { key: "quiet", label: "Narrow access" },
  { key: "disabled", label: "Disabled" }
];

function groupExtensions(items, url, selfId) {
  const RANK = { error: 0, warning: 1, pass: 2, info: 3 };
  const audited = items
    .filter((info) => info.type === "extension" && info.id !== selfId)
    .map((info) => extensionItem(info, url, selfId))
    .sort(
      (a, b) =>
        RANK[a.state] - RANK[b.state] || a.label.localeCompare(b.label)
    );

  return GROUP_DEFINITIONS.map(({ key, label }) => ({
    key,
    label,
    items: audited.filter((item) => item.group === key)
  })).filter((group) => group.items.length);
}

function stateLabel(state) {
  return {
    pass: "Pass",
    warning: "Warning",
    error: "Error",
    info: "Information"
  }[state] || "Information";
}

// What an extension can reach, in two or three words.
const PERMISSION_REACH = [
  ["debugger", "every page's internals"],
  ["proxy", "all traffic"],
  ["userScripts", "page scripts"],
  ["nativeMessaging", "local programs"],
  ["management", "other extensions"],
  ["history", "your history"],
  ["cookies", "site cookies"],
  ["webRequest", "network requests"],
  ["webNavigation", "every navigation"],
  ["tabs", "all tab addresses"],
  ["clipboardRead", "the clipboard"],
  ["bookmarks", "your bookmarks"],
  ["sessions", "recent tabs"],
  ["topSites", "top sites"],
  ["identity", "Google sign-in"],
  ["downloads", "downloads"],
  ["browsingData", "browsing data"],
  ["desktopCapture", "the screen"],
  ["tabCapture", "tab media"],
  ["geolocation", "your location"],
  ["contentSettings", "site settings"],
  ["privacy", "privacy settings"],
  ["pageCapture", "saved pages"]
];

const REWRITES_REQUESTS = [
  "declarativeNetRequest",
  "declarativeNetRequestWithHostAccess",
  "webRequestBlocking",
  "proxy"
];

function reachWords(info, matchesSite) {
  const permissions = info.permissions || [];
  const hosts = info.hostPermissions || [];
  if (hasBroadHostAccess(info)) {
    return permissions.some((permission) => REWRITES_REQUESTS.includes(permission))
      ? "every site and its requests"
      : "every site";
  }
  if (hosts.length) {
    if (matchesSite && hosts.length === 1) return "this site only";
    return `${hosts.length} site${hosts.length === 1 ? "" : "s"}`;
  }
  const match = PERMISSION_REACH.find(([permission]) => permissions.includes(permission));
  return match ? match[1] : "no sites";
}

// The heading a flagged extension is listed under: why it needs a look.
function flagReason(info) {
  if (info.installType === "development") return "Loaded unpacked: check these are yours";
  if (info.installType !== "normal") return "Not from the Chrome Web Store";
  return hasBroadHostAccess(info)
    ? "Unknown extension with access to every site"
    : "Unknown extension with sensitive permissions";
}

// "Eventloom — Data Layer Inspector" → "Eventloom".
function shortName(name) {
  return String(name || "").split(/\s+[—–-]\s+/)[0] || name;
}

function toggleControl(item, id) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = "ext-toggle";
  control.dataset.signalId = id;
  control.dataset.key = item.id;
  control.setAttribute("role", "switch");
  control.setAttribute("aria-checked", String(item.enabled));
  control.setAttribute("aria-label", item.label);
  const track = document.createElement("span");
  track.className = "switch-track";
  track.setAttribute("aria-hidden", "true");
  const confirm = document.createElement("span");
  confirm.className = "confirm-text";
  confirm.textContent = item.enabled ? "Disable?" : "Enable?";
  control.append(track, confirm);
  return control;
}

// One short line per extension: name, reach, "here", switch.
function extensionRow(item, id, { withReach = true } = {}) {
  const row = document.createElement("div");
  row.className = "ext-row";

  const name = document.createElement("span");
  name.className = "ext-name";
  name.title = item.label;
  const srState = document.createElement("span");
  srState.className = "sr-only";
  srState.textContent = `${stateLabel(item.state)}: `;
  name.append(srState, shortName(item.label));
  row.append(name);

  if (withReach) {
    const reach = document.createElement("span");
    reach.className = "ext-reach muted";
    reach.textContent = item.reach;
    if (item.flags.length) reach.title = item.flags.join(", ");
    row.append(reach);
    if (item.matchesSite && item.reach !== "this site only") {
      const here = document.createElement("span");
      here.className = "muted";
      here.textContent = "here";
      here.title = "Can read or change the site in this tab";
      row.append(here);
    }
  }
  if (item.action) {
    actionItems.set(id, item);
    row.appendChild(toggleControl(item, id));
  }
  return row;
}

// A title-row with the count at its right, then one sheet of rows.
function groupBlock(title, rows) {
  const block = document.createElement("section");
  block.className = "group";
  const heading = document.createElement("div");
  heading.className = "title-row";
  const label = document.createElement("h3");
  label.textContent = title;
  const count = document.createElement("span");
  count.textContent = String(rows.length);
  heading.append(label, count);
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  sheet.append(...rows);
  block.append(heading, sheet);
  return block;
}

function renderCells() {
  const items = signalGroups.flatMap((group) => group.items);
  const shown = items.slice(0, MAX_EXT_CELLS);
  const cells = shown.map((item) => {
    const cell = document.createElement("span");
    cell.className = "ext-cell";
    cell.dataset.flagged = String(item.group === "attention");
    cell.dataset.enabled = String(item.enabled);
    return cell;
  });
  if (items.length > shown.length) {
    const more = document.createElement("span");
    more.className = "ext-more";
    more.textContent = `+${items.length - shown.length}`;
    cells.push(more);
  }
  extCells.replaceChildren(...cells);
}

// Lists are rebuilt on every refresh: keep keyboard focus on the same switch.
function keepFocus(rebuild) {
  const active = document.activeElement;
  const focusedKey = active?.dataset?.key || "";
  rebuild();
  if (!focusedKey || !document.body?.querySelectorAll) return;
  const match = [...document.body.querySelectorAll("[data-key]")].find(
    (element) => element.dataset.key === focusedKey
  );
  if (match && match !== active) match.focus();
}

function render() {
  keepFocus(() => {
    actionItems.clear();
    const flagged = signalGroups.find((group) => group.key === "attention");
    const others = signalGroups.filter((group) => group.key !== "attention");

    groupsRoot.replaceChildren();
    if (flagged) {
      // Flagged extensions grouped by why: the reason is said once, as the
      // heading, and the rows stay short.
      const byReason = new Map();
      flagged.items.forEach((item, index) => {
        if (!byReason.has(item.reason)) byReason.set(item.reason, []);
        byReason.get(item.reason).push(extensionRow(item, `attention-${index}`));
      });
      for (const [reason, rows] of byReason) {
        groupsRoot.appendChild(groupBlock(reason, rows));
      }
    } else {
      const sheet = document.createElement("div");
      sheet.className = "sheet";
      sheet.appendChild(
        sheetLine(
          signalGroups.length
            ? "Nothing needs a look. Every extension with broad access is a known kind, like a password manager or a blocker."
            : "No other extensions are installed."
        )
      );
      groupsRoot.appendChild(sheet);
    }

    const otherCount = others.reduce((sum, group) => sum + group.items.length, 0);
    othersFold.hidden = otherCount === 0;
    othersSummary.textContent = `${otherCount} other${otherCount === 1 ? "" : "s"} look${otherCount === 1 ? "s" : ""} fine`;
    otherGroups.replaceChildren(
      ...others.map((group) =>
        groupBlock(
          group.label,
          group.items.map((item, index) => extensionRow(item, `${group.key}-${index}`))
        )
      )
    );

    renderSuspects();
  });
}

function updateSummary() {
  const items = signalGroups.flatMap((group) => group.items);
  const flagged = items.filter((item) => item.group === "attention");
  flaggedCount.textContent = String(flagged.length);
  renderCells();
  setStatus(
    !items.length ? "empty" : flagged.length ? "issue" : "ok",
    `of ${items.length} installed`
  );
}

function validIsolation(value) {
  return Array.isArray(value?.snapshot) ? value : null;
}

function nameOf(id) {
  return extensions.find((info) => info.id === id)?.name || id;
}

function suspectCandidates(items) {
  return items
    .filter(
      (info) =>
        info.type === "extension" &&
        info.id !== SELF_ID &&
        info.enabled &&
        info.mayDisable !== false
    )
    .map((info) => info.id);
}

function renderSuspects() {
  const halving = isolation?.halving;
  const show = Boolean(halving && !halving.verdict);
  suspectsFold.hidden = !show;
  if (!show) {
    suspectList.replaceChildren();
    return;
  }
  suspectsSummary.textContent = `Suspects left: ${halving.suspects.length}`;
  const offNow = new Set(desiredOff(halving));
  const rowsFor = (ids, prefix) =>
    ids.map((id, index) => {
      const info = extensions.find((entry) => entry.id === id);
      if (!info) return sheetLine(`${id} is no longer installed`);
      return extensionRow(extensionItem(info, activeTabUrl, SELF_ID), `${prefix}-${index}`, {
        withReach: false
      });
    });
  const off = halving.suspects.filter((id) => offNow.has(id));
  const on = halving.suspects.filter((id) => !offNow.has(id));
  suspectList.replaceChildren(
    ...[
      off.length ? groupBlock("Off for this step", rowsFor(off, "off")) : null,
      on.length ? groupBlock("Still on", rowsFor(on, "on")) : null
    ].filter(Boolean)
  );
}

function setAnswerLabels(first, second) {
  brokenButton.textContent = first;
  worksButton.textContent = second;
}

// The Find the culprit view and the bar follow the stored test state.
function syncIsolationCard() {
  const halving = isolation?.halving;
  const running = Boolean(isolation);
  isolationBar.dataset.state = running ? "running" : "idle";
  copyReportButton.hidden = running;
  refreshButton.hidden = running;
  question.hidden = true;

  if (running) {
    runIsolationButton.textContent = "Stop and switch everything back on";
    if (halving?.verdict?.culprit) {
      culpritTitle.textContent = `Found it: ${nameOf(halving.verdict.culprit)}`;
      isolationStatus.textContent =
        "The page works with only this extension off. Keep it off, or switch everything back on.";
      question.hidden = false;
      questionText.hidden = true;
      setAnswerLabels("Keep it off", "Switch everything back on");
    } else if (halving) {
      const off = desiredOff(halving).length;
      const on = isolation.snapshot.length - off;
      culpritTitle.textContent = `Step ${halving.step} of about ${Math.max(halving.total, halving.step)}`;
      isolationStatus.textContent = `${off} extension${off === 1 ? " is" : "s are"} off, ${on} ${on === 1 ? "is" : "are"} on. The page was reloaded.`;
      question.hidden = false;
      questionText.hidden = false;
      setAnswerLabels("Still broken", "Works now");
    } else {
      culpritTitle.textContent = "A test is running";
      isolationStatus.textContent =
        "Some extensions are switched off for a test. Stop it to switch them back on.";
    }
  } else {
    if (lastResult?.none) {
      culpritTitle.textContent = "No single extension causes this";
      isolationStatus.textContent =
        "The page stayed broken with every suspect off, so the cause is elsewhere. Everything is switched back on.";
    } else if (lastResult?.kept) {
      culpritTitle.textContent = `${lastResult.kept} stays off`;
      isolationStatus.textContent =
        "Everything else is switched back on. Switch it on again from Audit when you want it back.";
    } else {
      const count = suspectCandidates(extensions).length;
      culpritTitle.textContent = "Which extension breaks this page?";
      isolationStatus.textContent = count
        ? `Open the page that misbehaves and press Start. Each answer halves the ${count} suspects, so it takes about ${halvingEstimate(count)} step${halvingEstimate(count) === 1 ? "" : "s"}.`
        : "No other enabled extension can be switched off, so there is nothing to test.";
    }
    runIsolationButton.textContent =
      currentView === "culprit" ? "Start" : "Find the culprit";
  }
  renderSuspects();
}

// The tab id read at the last refresh can be stale (tab switched or closed),
// so ask Chrome which tab is in front right before reloading it.
async function reloadActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });
    if (Number.isInteger(tab?.id)) await chrome.tabs.reload(tab.id);
  } catch {
    // Chrome pages and closed tabs cannot be reloaded; the audit still works.
  }
}

async function readStoredIsolation() {
  return validIsolation(
    (await chrome.storage.local.get(ISOLATION_KEY))[ISOLATION_KEY]
  );
}

// Make Chrome match the step: these ids off, every other snapshot id on.
async function applyOff(offIds) {
  const off = new Set(offIds);
  const failed = [];
  for (const id of isolation?.snapshot || []) {
    const want = !off.has(id);
    try {
      const info = await chrome.management.get(id);
      if (info.enabled !== want) await chrome.management.setEnabled(id, want);
    } catch (error) {
      if (!isNotFoundError(error)) failed.push(nameOf(id));
    }
  }
  if (failed.length) {
    showToast(`Chrome would not switch ${failed.join(", ")}`);
  }
}

async function startIsolation() {
  // Another panel may have started a test since this one last read storage.
  const stored = await readStoredIsolation();
  if (stored) {
    isolation = stored;
    syncIsolationCard();
    render();
    showToast("A test is already running · stop it first");
    return;
  }
  // Snapshot from Chrome's current inventory, not this panel's last render.
  const current = await chrome.management.getAll();
  extensions = current;
  const snapshot = suspectCandidates(current);
  if (!snapshot.length) {
    showToast("No extension can be switched off for a test");
    return;
  }
  lastResult = null;
  isolation = { snapshot, halving: halvingStart(snapshot) };
  // Stored before anything is switched off, so a crash can still restore.
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  await applyOff(desiredOff(isolation.halving));
  syncIsolationCard();
  await reloadActiveTab();
  await refreshAll();
}

async function answerStep(works) {
  const stored = (await readStoredIsolation()) || isolation;
  if (!stored?.halving || stored.halving.verdict) return;
  isolation = stored;
  const halving = halvingAnswer(stored.halving, works);
  if (halving.verdict?.none) {
    lastResult = { none: true };
    await endIsolation({ quiet: true });
    showToast("No single culprit · everything is back on");
    return;
  }
  isolation = { ...stored, halving };
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  await applyOff(desiredOff(halving));
  syncIsolationCard();
  await reloadActiveTab();
  await refreshAll();
}

function isNotFoundError(error) {
  return /no extension|not found|failed to find|doesn't exist|does not exist/i.test(
    String(error?.message || error)
  );
}

// Restores every extension the test switched off, except keep (the culprit
// the user chose to leave off). Ids that fail stay stored for a retry.
async function endIsolation({ keep = null, quiet = false } = {}) {
  const stored = await readStoredIsolation();
  const snapshot = (stored || isolation)?.snapshot || [];
  let restored = 0;
  const failed = [];
  for (const id of snapshot) {
    if (id === keep) continue;
    let info;
    try {
      info = await chrome.management.get(id);
    } catch (error) {
      // Only an extension that is gone may be skipped; any other error keeps
      // it in the snapshot so the user can retry.
      if (!isNotFoundError(error)) failed.push({ id, name: id });
      continue;
    }
    if (info.enabled) continue;
    try {
      await chrome.management.setEnabled(id, true);
      restored += 1;
    } catch {
      failed.push({ id, name: info.name || id });
    }
  }

  if (failed.length) {
    isolation = { snapshot: failed.map((entry) => entry.id), halving: null };
    await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  } else {
    isolation = null;
    await chrome.storage.local.remove(ISOLATION_KEY);
  }
  syncIsolationCard();
  if (restored) await reloadActiveTab();
  await refreshAll();
  if (failed.length) {
    showToast(
      `Could not switch back on: ${failed.map((entry) => entry.name).join(", ")} · press Stop to retry`
    );
  } else if (!quiet) {
    showToast(
      restored
        ? `Switched ${restored} extension${restored === 1 ? "" : "s"} back on`
        : "Test ended — nothing to switch back on"
    );
  }
}

const armedToggles = new Map();

function disarmToggle(control) {
  const armed = armedToggles.get(control);
  if (armed) window.clearTimeout(armed.timer);
  armedToggles.delete(control);
  control.dataset.confirm = "false";
  control.setAttribute("aria-label", control.dataset.baseLabel || "");
}

// Outside a test nothing restores an extension, so the first press only
// arms the switch ("Disable?") and a second, deliberate press acts.
function handleToggle(control, item) {
  if (isolation) {
    toggleExtension(item).catch(() => {});
    return;
  }
  const armed = armedToggles.get(control);
  if (!armed) {
    control.dataset.baseLabel = control.getAttribute("aria-label") || "";
    control.dataset.confirm = "true";
    control.setAttribute(
      "aria-label",
      `${item.enabled ? "Disable" : "Enable"} ${item.label}? Press again to confirm`
    );
    armedToggles.set(control, {
      at: Date.now(),
      timer: window.setTimeout(() => disarmToggle(control), CONFIRM_WINDOW_MS)
    });
    return;
  }
  if (Date.now() - armed.at < CONFIRM_GUARD_MS) return;
  disarmToggle(control);
  toggleExtension(item).catch(() => {});
}

async function toggleExtension(item) {
  try {
    const info = await chrome.management.get(item.id);
    await chrome.management.setEnabled(info.id, !info.enabled);
    if (isolation) await reloadActiveTab();
    showToast(
      info.enabled ? `${info.name} disabled` : `${info.name} enabled`
    );
  } catch {
    showToast("Chrome would not change that extension");
  }
  await refreshAll();
}

async function refreshAll() {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });
    activeTabId = Number.isInteger(tab?.id) ? tab.id : null;
    activeTabUrl =
      typeof tab?.url === "string" && /^https?:/.test(tab.url)
        ? tab.url
        : "";
  } catch {
    activeTabId = null;
    activeTabUrl = "";
  }

  let items;
  try {
    items = await chrome.management.getAll();
  } catch {
    setStatus("issue", "Audit failed");
    groupsRoot.replaceChildren(
      sheetLine("Chrome would not list your extensions. Close and reopen the panel.")
    );
    return;
  }

  extensions = items;
  signalGroups = groupExtensions(items, activeTabUrl, SELF_ID);
  // The host of the page in view; empty on a browser page.
  pageHost.textContent = activeTabUrl ? hostFromUrl(activeTabUrl) : "";
  copyReportButton.disabled = false;
  render();
  updateSummary();
  syncIsolationCard();
}

function scheduleRefresh() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    refreshAll().catch(() => {});
  }, 150);
}

async function copyText(value, successMessage) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(successMessage);
  } catch {
    showToast("Could not copy to the clipboard");
  }
}

function reportText() {
  const lines = [
    "Extension Clinic report",
    activeTabUrl ? `Site match: ${hostFromUrl(activeTabUrl)}` : "",
    ""
  ];
  signalGroups.forEach((group) => {
    lines.push(group.label);
    group.items.forEach((item) => {
      const capabilities =
        item.flags?.length && item.value !== item.flags.join(", ")
          ? `capabilities: ${item.flags.join(", ")}`
          : "";
      const detail = [item.value, capabilities, item.note]
        .filter(Boolean)
        .join(" — ");
      lines.push(
        `[${stateLabel(item.state).toUpperCase()}] ${item.label}: ${detail}`
      );
    });
    lines.push("");
  });
  lines.push(
    "Audit uses Chrome's extension management data only; no page content is read."
  );
  return lines.join("\n");
}

function selectView(tab) {
  viewTabs.forEach((candidate) => {
    const selected = candidate === tab;
    candidate.setAttribute("aria-selected", String(selected));
    candidate.tabIndex = selected ? 0 : -1;
    document.getElementById(candidate.getAttribute("aria-controls")).hidden = !selected;
  });
  currentView = tab.id === "culprit-view-tab" ? "culprit" : "audit";
  syncIsolationCard();
}

viewTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectView(tab));
  tab.addEventListener("keydown", (event) => {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % viewTabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + viewTabs.length) % viewTabs.length;
    else return;
    event.preventDefault();
    selectView(viewTabs[next]);
    viewTabs[next].focus();
  });
});

for (const root of [groupsRoot, otherGroups, suspectList]) {
  root.addEventListener("click", (event) => {
    const control = event.target.closest?.("[data-signal-id]");
    if (!control) return;
    const item = actionItems.get(control.dataset.signalId);
    if (item) handleToggle(control, item);
  });
}

refreshButton.addEventListener("click", () => {
  setStatus("scanning", "Scanning");
  refreshAll().catch(() => {});
});

async function runExclusive(task) {
  if (isolationBusy) return;
  isolationBusy = true;
  for (const button of [runIsolationButton, brokenButton, worksButton]) {
    button.disabled = true;
  }
  try {
    await task();
  } catch {
    showToast("Chrome would not change the test state");
  } finally {
    isolationBusy = false;
    for (const button of [runIsolationButton, brokenButton, worksButton]) {
      button.disabled = false;
    }
  }
}

runIsolationButton.addEventListener("click", () => {
  if (isolation) {
    runExclusive(() => endIsolation());
  } else if (currentView !== "culprit") {
    const culpritTab = document.getElementById("culprit-view-tab");
    selectView(culpritTab);
    culpritTab.focus();
  } else {
    runExclusive(startIsolation);
  }
});

brokenButton.addEventListener("click", () => {
  const culprit = isolation?.halving?.verdict?.culprit;
  if (culprit) {
    // "Keep it off": everything else back on, the culprit stays disabled.
    lastResult = { kept: nameOf(culprit) };
    runExclusive(() => endIsolation({ keep: culprit, quiet: true }));
  } else {
    runExclusive(() => answerStep(false));
  }
});

worksButton.addEventListener("click", () => {
  if (isolation?.halving?.verdict?.culprit) {
    runExclusive(() => endIsolation());
  } else {
    runExclusive(() => answerStep(true));
  }
});

// A second open panel (popup and side panel, or two windows) follows the
// test state this one changes, and the other way round.
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== "local" || !changes[ISOLATION_KEY]) return;
  isolation = validIsolation(changes[ISOLATION_KEY].newValue);
  syncIsolationCard();
  render();
});

copyReportButton.addEventListener("click", () => {
  copyText(reportText(), "Report copied");
});

chrome.runtime.onMessage.addListener((message) => {
  if (
    message?.type === "extension-clinic-refresh" ||
    message?.type === "extension-clinic-extensions-changed"
  ) {
    scheduleRefresh();
  }
});

chrome.tabs.onActivated.addListener(scheduleRefresh);
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === activeTabId && changeInfo.status === "complete") {
    scheduleRefresh();
  }
});

(async () => {
  try {
    const stored = await chrome.storage.local.get(ISOLATION_KEY);
    isolation = validIsolation(stored[ISOLATION_KEY]);
  } catch {
    isolation = null;
  }
  // A running test opens on its own view.
  if (isolation) {
    const culpritTab = viewTabs.find((tab) => tab.id === "culprit-view-tab");
    if (culpritTab) selectView(culpritTab);
  }
  await refreshAll();
})().catch(() => {
  setStatus("issue", "Audit failed");
});
