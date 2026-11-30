const groupsRoot = document.getElementById("signal-groups");
const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const extensionCount = document.getElementById("extension-count");
const flaggedCount = document.getElementById("flagged-count");
const pageHost = document.getElementById("page-host");
const copyReportButton = document.getElementById("copy-report");
const toast = document.getElementById("toast");
const auditBar = document.getElementById("audit-bar");
const auditVerdict = document.getElementById("audit-verdict");
const auditStatus = document.getElementById("audit-status");
const runAuditButton = document.getElementById("run-audit");
const isolationBar = document.getElementById("isolation-bar");
const isolationVerdict = document.getElementById("isolation-verdict");
const isolationStatus = document.getElementById("isolation-status");
const runIsolationButton = document.getElementById("run-isolation");

const SELF_ID = chrome.runtime.id;
const ISOLATION_KEY = "isolationTest";

let activeTabId = null;
let activeTabUrl = "";
let extensions = [];
let signalGroups = [];
let currentFilter = "all";
let toastTimer = 0;
let refreshTimer = 0;
let isolation = null;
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

function emptyState(title, note, loading = false) {
  const container = document.createElement("div");
  container.className = "empty-state";

  if (loading) {
    const loader = document.createElement("span");
    loader.className = "loader";
    loader.setAttribute("aria-hidden", "true");
    container.appendChild(loader);
  }

  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  container.append(heading, copy);
  return container;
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

function toggleIcon() {
  const wrapper = document.createElement("span");
  wrapper.className = "row-action";
  wrapper.setAttribute("aria-hidden", "true");
  wrapper.innerHTML =
    '<svg viewBox="0 0 20 20"><path d="M10 3v7"></path><path d="M5.6 5.4a6.2 6.2 0 1 0 8.8 0"></path></svg>';
  return wrapper;
}

function signalRow(item, id) {
  const row = document.createElement(item.action ? "button" : "div");
  row.className = "signal-row";
  row.dataset.state = item.state;

  if (item.action) {
    row.type = "button";
    row.dataset.signalId = id;
    row.setAttribute(
      "aria-label",
      `${stateLabel(item.state)}: ${item.label}. ${item.value}. ${
        item.enabled ? "Disable this extension" : "Enable this extension"
      }`
    );
  }

  const mark = document.createElement("span");
  mark.className = "signal-mark";
  mark.textContent = stateMark(item.state);
  mark.setAttribute("aria-hidden", "true");

  const srState = document.createElement("span");
  srState.className = "sr-only";
  srState.textContent = `${stateLabel(item.state)}: `;

  const copy = document.createElement("span");
  copy.className = "signal-copy";

  const topLine = document.createElement("span");
  topLine.className = "signal-topline";
  const label = document.createElement("span");
  label.className = "signal-label";
  label.textContent = item.label;
  topLine.appendChild(label);

  const value = document.createElement("span");
  value.className = "signal-value";
  value.textContent = item.value;
  copy.append(topLine, value);

  if (item.note) {
    const note = document.createElement("span");
    note.className = "signal-note";
    note.textContent = item.note;
    copy.appendChild(note);
  }

  const tail = document.createElement("span");
  tail.className = "signal-tail";
  if (item.badge) {
    const badge = document.createElement("span");
    badge.className = "signal-badge";
    badge.textContent = item.badge;
    tail.appendChild(badge);
  }
  if (item.action) tail.appendChild(toggleIcon());

  row.append(mark, srState, copy, tail);
  return row;
}

function render() {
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
    heading.className = "group-heading";
    const title = document.createElement("h3");
    title.id = `group-${group.key}-heading`;
    title.textContent = group.label;
    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = String(items.length);
    heading.append(title, count);

    const list = document.createElement("div");
    list.className = "signal-list";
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
}

function updateSummary() {
  const items = signalGroups.flatMap((group) => group.items);
  const flagged = items.filter((item) => item.group === "attention");
  const interferers = items.filter((item) => item.group === "interferes");
  extensionCount.textContent = String(items.length);
  flaggedCount.textContent = String(flagged.length);

  auditBar.dataset.state = items.length
    ? flagged.length
      ? "issue"
      : "ok"
    : "idle";
  auditVerdict.textContent = items.length
    ? flagged.length
      ? `${flagged.length} flagged`
      : "All clear"
    : "Ready";
  auditStatus.textContent = interferers.length
    ? `${interferers.length} may interfere with sites`
    : "Management data only";

  if (!items.length) {
    setStatus("empty", "No extensions");
  } else {
    setStatus(
      flagged.length ? "issue" : "ok",
      flagged.length
        ? `${flagged.length} flagged`
        : "All clear"
    );
  }
}

function syncIsolationCard() {
  if (isolation) {
    isolationBar.dataset.state = "running";
    isolationVerdict.textContent = "In test";
    isolationStatus.textContent = "Toggles reload this page";
    runIsolationButton.setAttribute(
      "aria-label",
      "End the isolation test and restore extensions"
    );
    runIsolationButton.title = "End test and restore";
  } else {
    isolationBar.dataset.state = "idle";
    isolationVerdict.textContent = "Ready";
    isolationStatus.textContent = "Disable suspects, then reload";
    runIsolationButton.setAttribute(
      "aria-label",
      "Start the isolation test"
    );
    runIsolationButton.title = "Start the isolation test";
  }
}

async function reloadActiveTab() {
  if (!Number.isInteger(activeTabId)) return;
  try {
    await chrome.tabs.reload(activeTabId);
  } catch {
    // Chrome pages and closed tabs cannot be reloaded; the audit still works.
  }
}

async function startIsolation() {
  const snapshot = extensions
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
  showToast("Test started — toggle suspects off");
}

async function endIsolation() {
  const snapshot = isolation?.snapshot || [];
  let restored = 0;
  for (const id of snapshot) {
    try {
      const info = await chrome.management.get(id);
      if (!info.enabled) {
        await chrome.management.setEnabled(id, true);
        restored += 1;
      }
    } catch {
      // Uninstalled mid-test; nothing to restore.
    }
  }
  isolation = null;
  await chrome.storage.local.remove(ISOLATION_KEY);
  syncIsolationCard();
  if (restored) await reloadActiveTab();
  await refreshAll();
  showToast(
    restored
      ? `Restored ${restored} extension${restored === 1 ? "" : "s"}`
      : "Test ended — nothing to restore"
  );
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
  pageHost.textContent = activeTabUrl
    ? `Site match: ${hostFromUrl(activeTabUrl)}`
    : "Site match pending — open the panel from a web tab";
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
  const row = event.target.closest?.("[data-signal-id]");
  if (!row) return;
  const item = actionItems.get(row.dataset.signalId);
  if (item) toggleExtension(item).catch(() => {});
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

runAuditButton.addEventListener("click", () => {
  setStatus("scanning", "Scanning");
  refreshAll().catch(() => {});
});

runIsolationButton.addEventListener("click", () => {
  (isolation ? endIsolation() : startIsolation()).catch(() => {});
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
    if (Array.isArray(stored[ISOLATION_KEY]?.snapshot)) {
      isolation = stored[ISOLATION_KEY];
    }
  } catch {
    isolation = null;
  }
  await refreshAll();
})().catch(() => {
  setStatus("issue", "Audit failed");
});
