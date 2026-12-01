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
function extensionRow(item, id, { withReach = true, readOnly = false } = {}) {
  const row = document.createElement("div");
  row.className = "ext-row";

  const name = document.createElement("span");
  name.className = "ext-name";
  name.title = item.label;
  const srState = document.createElement("span");
  srState.className = "sr-only";
  srState.textContent = `${stateLabel(item.state)}: `;
  name.append(srState, shortName(item.label));
  const main = document.createElement("span");
  main.className = "ext-main";
  main.append(name);
  if (withReach) {
    // The permission summary and where it came from, as before the redesign.
    const detail = document.createElement("span");
    detail.className = "ext-detail muted";
    // The note already ends in "loaded unpacked", so the summary does not
    // open with it as well.
    const value =
      item.installType === "development"
        ? item.value
            .replace(/^Loaded unpacked(, check it is yours)?( — )?/, "")
            .replace(/^./, (first) => first.toUpperCase())
        : item.value;
    detail.textContent = [value, item.note].filter(Boolean).join(" · ");
    detail.title = detail.textContent;
    main.append(detail);
  }
  row.append(main);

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
  if (readOnly || isolation) {
    // During a test nothing is switched by hand: the halving state would not
    // know, and "Works now" could then name the wrong extension.
    // Suspect rows sit under "Off for this step" / "Still on", which already
    // say the state; Audit rows say "off" in words.
    if (withReach && !item.enabled) {
      const state = document.createElement("span");
      state.className = "muted ext-state";
      state.textContent = item.enabled ? "on" : "off";
      row.append(state);
    }
  } else if (item.action) {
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
  // The same extension can have a row in Audit and in the suspects list:
  // look only inside the panel that had focus.
  const scope = active?.closest?.('[role="tabpanel"]') || null;
  rebuild();
  if (!focusedKey || !scope?.querySelectorAll || scope.hidden) return;
  const match = [...scope.querySelectorAll("[data-key]")].find(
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
    const countIn = (key) => others.find((group) => group.key === key)?.items.length || 0;
    othersSummary.textContent = [
      `${otherCount} other${otherCount === 1 ? "" : "s"}`,
      countIn("interferes") ? `${countIn("interferes")} may interfere with sites` : "",
      countIn("disabled") ? `${countIn("disabled")} disabled` : ""
    ].filter(Boolean).join(" · ");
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
        withReach: false,
        readOnly: true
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
  worksButton.textContent = second || "";
  worksButton.hidden = !second;
}

// What the question area offers right now.
function cardMode() {
  if (!isolation) return "idle";
  if (isolation.problem?.kind === "restore") return "restore-failed";
  if (isolation.problem?.kind === "apply") return "apply-failed";
  if (isolation.halving?.verdict?.culprit) return "verdict";
  if (isolation.halving) return "step";
  return "legacy";
}

function names(ids) {
  return ids.map((id) => shortName(nameOf(id))).join(", ");
}

// Real counts, read from Chrome, for the extensions in the test.
function realCounts() {
  const ids = isolation?.snapshot || [];
  const present = ids
    .map((id) => extensions.find((info) => info.id === id))
    .filter(Boolean);
  const off = present.filter((info) => !info.enabled).length;
  return { off, on: present.length - off };
}

function testedHost() {
  return isolation?.tabUrl ? hostFromUrl(isolation.tabUrl) : "this page";
}

// The Find the culprit view and the bar follow the stored test state.
function syncIsolationCard() {
  const halving = isolation?.halving;
  const running = Boolean(isolation);
  const mode = cardMode();
  isolationBar.dataset.state = running ? "running" : "idle";
  // Copy and Recheck belong to the audit; the test view has only its own button.
  refreshButton.hidden = running || currentView === "culprit";
  copyReportButton.hidden = currentView === "culprit";
  // On Audit the tab above already leads to the test; a second button would repeat it.
  runIsolationButton.hidden = !running && currentView !== "culprit";
  question.hidden = true;
  questionText.hidden = true;

  if (running) {
    runIsolationButton.textContent = "Stop and switch everything back on";
    if (mode === "restore-failed") {
      culpritTitle.textContent = "Some extensions did not switch back on";
      isolationStatus.textContent = `Chrome would not switch on ${names(isolation.problem.ids)}.`;
      question.hidden = false;
      setAnswerLabels("Try again", "End the test anyway");
    } else if (mode === "apply-failed") {
      culpritTitle.textContent = `Step ${halving.step} is not set up`;
      isolationStatus.textContent = `Testing ${testedHost()}. Chrome would not switch ${names(isolation.problem.ids)}, so this step cannot be answered yet.`;
      question.hidden = false;
      setAnswerLabels("Try again");
    } else if (mode === "verdict") {
      const name = shortName(nameOf(halving.verdict.culprit));
      culpritTitle.textContent = `It looks like ${name}`;
      isolationStatus.textContent = `Everything else is back on and only ${name} is off. If the page works now, this is the one.`;
      question.hidden = false;
      setAnswerLabels("Keep it off", "Switch everything back on");
    } else if (mode === "step") {
      const { off, on } = realCounts();
      const reload =
        lastApply?.reloaded === true
          ? " The page was reloaded."
          : lastApply?.reloaded === false
            ? " Chrome could not reload it: reload it yourself."
            : "";
      culpritTitle.textContent = `Step ${halving.step} of about ${Math.max(halving.total, halving.step)}`;
      isolationStatus.textContent = `Testing ${testedHost()}. ${off} extension${off === 1 ? " is" : "s are"} off, ${on} ${on === 1 ? "is" : "are"} on.${reload}`;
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
    } else if (lastResult?.stillOff) {
      culpritTitle.textContent = "The test ended";
      isolationStatus.textContent = `Still off: ${lastResult.stillOff}. You can switch them on at chrome://extensions.`;
    } else if (lastResult?.tabClosed) {
      culpritTitle.textContent = "The tested tab was closed";
      isolationStatus.textContent =
        "The test ended and everything it switched off is back on.";
    } else if (lastResult?.notWeb) {
      culpritTitle.textContent = "Open the page that misbehaves first";
      isolationStatus.textContent =
        "The test reloads the page after each step, and Chrome's own pages cannot be tested.";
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

// Reload the tab the test runs on, never another one. "closed" ends the test.
async function reloadTestedTab(tabId) {
  if (!Number.isInteger(tabId)) return "failed";
  try {
    await chrome.tabs.reload(tabId);
    return "ok";
  } catch {
    try {
      await chrome.tabs.get(tabId);
      return "failed";
    } catch {
      return "closed";
    }
  }
}

async function readStoredIsolation() {
  return validIsolation(
    (await chrome.storage.local.get(ISOLATION_KEY))[ISOLATION_KEY]
  );
}

// "Gone" is decided by asking Chrome again, never by an error's wording.
async function isGone(id) {
  try {
    await chrome.management.get(id);
    return false;
  } catch {
    return true;
  }
}

// Ids of the test whose real state differs from the step's plan.
async function mismatchedIds(offIds) {
  const off = new Set(offIds);
  const all = await chrome.management.getAll();
  extensions = all;
  return (isolation?.snapshot || []).filter((id) => {
    const info = all.find((entry) => entry.id === id);
    return info && info.enabled === off.has(id);
  });
}

let lastApply = null;

// Make Chrome match the step, read the real state back, and only then reload
// the tested tab and ask the question.
async function applyStep() {
  const offIds = desiredOff(isolation.halving);
  const off = new Set(offIds);
  for (const id of isolation.snapshot) {
    const want = !off.has(id);
    try {
      const info = await chrome.management.get(id);
      if (info.enabled !== want) await chrome.management.setEnabled(id, want);
    } catch {
      // Checked below against what Chrome reports.
    }
  }
  const wrong = await mismatchedIds(offIds);
  const stillThere = [];
  for (const id of wrong) if (!(await isGone(id))) stillThere.push(id);
  if (stillThere.length) {
    isolation = { ...isolation, problem: { kind: "apply", ids: stillThere } };
    await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
    lastApply = null;
    await refreshAll();
    return;
  }
  isolation = { ...isolation, problem: null };
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  const reload = await reloadTestedTab(isolation.tabId);
  if (reload === "closed") {
    await endBecauseTabClosed();
    return;
  }
  lastApply = { reloaded: reload === "ok" };
  await refreshAll();
}

async function endBecauseTabClosed() {
  lastResult = { tabClosed: true };
  await endIsolation({ quiet: true });
  if (!isolation) showToast("The tested tab was closed · everything is back on");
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
  // The test belongs to one tab: the one in view now, and only a web page.
  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = null;
  }
  if (!Number.isInteger(tab?.id) || !/^https?:/.test(tab?.url || "")) {
    lastResult = { notWeb: true };
    syncIsolationCard();
    showToast("Open the web page that misbehaves, then press Start");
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
  isolation = {
    snapshot,
    halving: halvingStart(snapshot),
    tabId: tab.id,
    tabUrl: tab.url,
    problem: null
  };
  // Stored before anything is switched off, so a crash can still restore.
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  await applyStep();
}

async function answerStep(works) {
  // Only a stored test can be answered: a second panel may have ended it.
  const stored = await readStoredIsolation();
  if (!stored?.halving || stored.halving.verdict || stored.problem) {
    isolation = stored;
    await refreshAll();
    return;
  }
  isolation = stored;
  const halving = halvingAnswer(stored.halving, works);
  if (halving.verdict?.none) {
    lastResult = { none: true };
    await endIsolation({ quiet: true });
    if (!isolation) showToast("No single culprit · everything is back on");
    return;
  }
  isolation = { ...stored, halving, problem: null };
  await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  await applyStep();
}

// On opening during a test: if Chrome's real state is not the stored step
// (the popup closed halfway), set the step up again before asking.
async function resumeTest() {
  if (!isolation?.halving || isolation.problem) return;
  if (Number.isInteger(isolation.tabId)) {
    try {
      await chrome.tabs.get(isolation.tabId);
    } catch {
      await endBecauseTabClosed();
      return;
    }
  }
  const wrong = await mismatchedIds(desiredOff(isolation.halving));
  if (wrong.length) await applyStep();
}

// Restores every extension the test switched off, except keep (the culprit
// the user chose to leave off). Extensions the user had switched off before
// the test are not in the snapshot and stay off. Ids that fail stay stored.
async function endIsolation({ keep = null, quiet = false } = {}) {
  const stored = await readStoredIsolation();
  const base = stored || isolation;
  const snapshot = base?.snapshot || [];
  let restored = 0;
  const failed = [];
  for (const id of snapshot) {
    if (id === keep) continue;
    let info;
    try {
      info = await chrome.management.get(id);
    } catch {
      if (!(await isGone(id))) failed.push(id);
      continue;
    }
    if (info.enabled) continue;
    try {
      await chrome.management.setEnabled(id, true);
      restored += 1;
    } catch {
      if (!(await isGone(id))) failed.push(id);
    }
  }

  if (failed.length) {
    lastResult = null;
    isolation = {
      ...base,
      snapshot: failed,
      halving: null,
      problem: { kind: "restore", ids: failed, keep }
    };
    await chrome.storage.local.set({ [ISOLATION_KEY]: isolation });
  } else {
    isolation = null;
    await chrome.storage.local.remove(ISOLATION_KEY);
  }
  syncIsolationCard();
  if (restored && base?.tabId !== undefined) await reloadTestedTab(base.tabId);
  await refreshAll();
  if (failed.length) {
    showToast(`Could not switch back on: ${names(failed)}`);
  } else if (!quiet) {
    showToast(
      restored
        ? `Switched ${restored} extension${restored === 1 ? "" : "s"} back on`
        : "Test ended — nothing to switch back on"
    );
  }
}

// After a restore keeps failing: end the test, and say what is still off.
async function endTestAnyway() {
  const stored = (await readStoredIsolation()) || isolation;
  const stillOff = names(stored?.problem?.ids || stored?.snapshot || []);
  isolation = null;
  await chrome.storage.local.remove(ISOLATION_KEY);
  lastResult = stillOff ? { stillOff } : null;
  await refreshAll();
}

// A switch acts on one press, as before. It is reversible: press again.
function handleToggle(control, item) {
  toggleExtension(item).catch(() => {});
}

async function toggleExtension(item) {
  try {
    const info = await chrome.management.get(item.id);
    await chrome.management.setEnabled(info.id, !info.enabled);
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
  const mode = cardMode();
  if (mode === "verdict") {
    // "Keep it off": everything else back on, the culprit stays disabled.
    const culprit = isolation.halving.verdict.culprit;
    lastResult = { kept: shortName(nameOf(culprit)) };
    runExclusive(() => endIsolation({ keep: culprit, quiet: true }));
  } else if (mode === "apply-failed") {
    runExclusive(applyStep);
  } else if (mode === "restore-failed") {
    runExclusive(() => endIsolation({ keep: isolation.problem.keep || null }));
  } else if (mode === "step") {
    runExclusive(() => answerStep(false));
  }
});

worksButton.addEventListener("click", () => {
  const mode = cardMode();
  if (mode === "verdict") {
    runExclusive(() => endIsolation());
  } else if (mode === "restore-failed") {
    runExclusive(endTestAnyway);
  } else if (mode === "step") {
    runExclusive(() => answerStep(true));
  }
});

chrome.tabs.onRemoved?.addListener((tabId) => {
  if (isolation && isolation.tabId === tabId) runExclusive(endBecauseTabClosed);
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
  if (isolation) await runExclusive(resumeTest);
})().catch(() => {
  setStatus("issue", "Audit failed");
});
