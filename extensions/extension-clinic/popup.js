const groupsRoot = document.getElementById("signal-groups");
const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const flaggedCount = document.getElementById("flagged-count");
const extCells = document.getElementById("ext-cells");
const pageHost = document.getElementById("page-host");
const copyReportButton = document.getElementById("copy-report");
const toast = document.getElementById("toast");
const isolationBar = document.getElementById("isolation-bar");
const isolationVerdict = document.getElementById("isolation-verdict");
const isolationStatus = document.getElementById("isolation-status");
const runIsolationButton = document.getElementById("run-isolation");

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
let currentFilter = "all";
let toastTimer = 0;
let refreshTimer = 0;
let isolation = null;
let isolationBusy = false;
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
    1800
  );
}

function emptyState(title, note) {
  const card = document.createElement("div");
  card.className = "card";
  const container = document.createElement("div");
  container.className = "empty";
  card.appendChild(container);

  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  container.append(heading, copy);
  return card;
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
    state: info.enabled ? assessment.state : "info",
    group: info.enabled ? assessment.group : "disabled",
    badge: matchesSite ? "This site" : info.enabled ? "" : "Off",
    enabled: info.enabled,
    matchesSite,
    flags: assessment.flags,
    action: togglable ? { type: "toggle" } : null
  };
}

const GROUP_DEFINITIONS = [
  { key: "attention", label: "Needs a look" },
  { key: "interferes", label: "May interfere with sites" },
  { key: "expected", label: "Expected broad access" },
  { key: "quiet", label: "Enabled, narrow access" },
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

function stateMark(state) {
  return {
    pass: "✓",
    warning: "!",
    error: "×",
    info: "i"
  }[state] || "i";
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

function signalRow(item, id) {
  const row = document.createElement("div");
  row.className = "row signal-row";
  row.dataset.state = item.state;

  const mark = document.createElement("span");
  mark.className = "dot";
  mark.dataset.state = item.state;
  mark.setAttribute("aria-hidden", "true");

  const copy = document.createElement("span");
  copy.className = "row-main";

  const topLine = document.createElement("span");
  topLine.className = "row-title";
  const srState = document.createElement("span");
  srState.className = "sr-only";
  srState.textContent = `${stateLabel(item.state)}: `;
  const label = document.createElement("span");
  label.className = "signal-name";
  label.textContent = item.label;
  topLine.append(srState, label, " ");
  if (item.badge) {
    const badge = document.createElement("span");
    badge.className = "chip";
    badge.dataset.kind = item.matchesSite ? "site" : "off";
    badge.textContent = item.badge;
    topLine.appendChild(badge);
  }

  const value = document.createElement("span");
  value.className = "row-sub";
  value.textContent = item.value;
  copy.append(topLine, value);

  if (item.note) {
    const note = document.createElement("span");
    note.className = "row-sub";
    note.textContent = item.note;
    copy.appendChild(note);
  }

  row.append(mark, copy);
  if (item.action) row.appendChild(toggleControl(item, id));
  return row;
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

function render() {
  // Rebuilt on every refresh: keep keyboard focus on the same extension.
  const active = document.activeElement;
  const focusedKey =
    active && groupsRoot.contains?.(active) ? active.dataset?.key : "";
  groupsRoot.replaceChildren();
  actionItems.clear();

  let renderedGroups = 0;
  signalGroups.forEach((group, groupIndex) => {
    const items = group.items.filter(
      (item) => currentFilter === "all" || item.group === "attention"
    );
    if (!items.length) return;

    const section = document.createElement("section");
    section.className = "signal-group";
    section.id = `group-${group.key}`;
    section.setAttribute("aria-labelledby", `group-${group.key}-heading`);
    section.style.setProperty(
      "--delay",
      `${Math.min(renderedGroups, 5) * 45}ms`
    );

    const heading = document.createElement("div");
    heading.className = "label group-heading";
    const title = document.createElement("h3");
    title.id = `group-${group.key}-heading`;
    title.textContent = group.label;
    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = String(items.length);
    heading.append(title, count);

    const list = document.createElement("div");
    list.className = "card signal-list";
    items.forEach((item, itemIndex) => {
      const id = `${group.key}-${groupIndex}-${itemIndex}`;
      if (item.action) actionItems.set(id, item);
      list.appendChild(signalRow(item, id));
    });

    section.append(heading, list);
    groupsRoot.appendChild(section);
    renderedGroups += 1;
  });

  if (!renderedGroups) {
    groupsRoot.appendChild(
      currentFilter === "issues"
        ? emptyState(
            "Nothing needs a look",
            "Every extension with broad access is a known kind — password manager, blocker, or dev tool."
          )
        : emptyState(
            "No other extensions installed",
            "Extension Clinic only audits extensions besides itself."
          )
    );
  }

  if (focusedKey) {
    const match = [...groupsRoot.querySelectorAll("[data-key]")].find(
      (element) => element.dataset.key === focusedKey
    );
    if (match) match.focus();
  }
}

function updateSummary() {
  const items = signalGroups.flatMap((group) => group.items);
  const flagged = items.filter((item) => item.group === "attention");
  const onSite = items.filter((item) => item.matchesSite);
  flaggedCount.textContent = String(flagged.length);
  renderCells();

  if (!items.length) {
    setStatus("empty", "No other extensions");
    return;
  }
  const count = `${items.length} extension${items.length === 1 ? "" : "s"}`;
  setStatus(
    flagged.length ? "issue" : "ok",
    activeTabUrl ? `${count} · ${onSite.length} can change this site` : count
  );
}

function syncIsolationCard() {
  if (isolation) {
    isolationBar.dataset.state = "running";
    isolationVerdict.textContent = "running";
    isolationStatus.textContent =
      "Switch suspects off; each switch reloads this page. They stay off until you end the test.";
    runIsolationButton.textContent = "End test and restore";
  } else {
    isolationBar.dataset.state = "idle";
    isolationVerdict.textContent = "Ready";
    isolationStatus.textContent =
      "Start it on the page that misbehaves, then switch suspects off.";
    runIsolationButton.textContent = "Start the isolation test";
  }
}

function validIsolation(value) {
  return Array.isArray(value?.snapshot) ? value : null;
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

async function startIsolation() {
  // Another panel may have started a test since this one last read storage.
  const stored = validIsolation(
    (await chrome.storage.local.get(ISOLATION_KEY))[ISOLATION_KEY]
  );
  if (stored) {
    isolation = stored;
    syncIsolationCard();
    render();
    showToast("A test is already running · end it first");
    return;
  }
  // Snapshot from Chrome's current inventory, not this panel's last render.
  const current = await chrome.management.getAll();
  const snapshot = current
    .filter(
      (info) =>
        info.type === "extension" &&
        info.id !== SELF_ID &&
        info.enabled &&
        info.mayDisable !== false
    )
    .map((info) => info.id);
  isolation = { snapshot };
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  syncIsolationCard();
  render();
  showToast("Test started — toggle suspects off");
}

function isNotFoundError(error) {
  return /no extension|not found|failed to find|doesn't exist|does not exist/i.test(
    String(error?.message || error)
  );
}

async function endIsolation() {
  const stored = validIsolation(
    (await chrome.storage.local.get(ISOLATION_KEY))[ISOLATION_KEY]
  );
  const snapshot = (stored || isolation)?.snapshot || [];
  let restored = 0;
  const failed = [];
  for (const id of snapshot) {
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
    isolation = { snapshot: failed.map((entry) => entry.id) };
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
      `Could not switch back on: ${failed.map((entry) => entry.name).join(", ")} · press End test to retry`
    );
  } else {
    showToast(
      restored
        ? `Restored ${restored} extension${restored === 1 ? "" : "s"}`
        : "Test ended — nothing to restore"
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
      emptyState(
        "Could not read extensions",
        "Chrome refused the management request. Try reopening the panel."
      )
    );
    return;
  }

  extensions = items;
  signalGroups = groupExtensions(items, activeTabUrl, SELF_ID);
  pageHost.textContent = activeTabUrl ? hostFromUrl(activeTabUrl) : "No web page";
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

groupsRoot.addEventListener("click", (event) => {
  const control = event.target.closest?.("[data-signal-id]");
  if (!control) return;
  const item = actionItems.get(control.dataset.signalId);
  if (item) handleToggle(control, item);
});

document.querySelectorAll(".filters button").forEach((button) => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    document.querySelectorAll(".filters button").forEach((other) => {
      other.setAttribute(
        "aria-pressed",
        String(other.dataset.filter === currentFilter)
      );
    });
    render();
  });
});

document.getElementById("refresh").addEventListener("click", () => {
  setStatus("scanning", "Scanning");
  refreshAll().catch(() => {});
});

runIsolationButton.addEventListener("click", async () => {
  if (isolationBusy) return;
  isolationBusy = true;
  runIsolationButton.disabled = true;
  try {
    await (isolation ? endIsolation() : startIsolation());
  } catch {
    showToast("Chrome would not change the test state");
  } finally {
    isolationBusy = false;
    runIsolationButton.disabled = false;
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
  await refreshAll();
})().catch(() => {
  setStatus("issue", "Audit failed");
});
