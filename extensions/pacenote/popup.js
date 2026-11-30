const $ = (selector) => document.querySelector(selector);
const hero = $("#hero");
const heroHost = $("#hero-host");
const heroScore = $("#hero-score");
const heroRuns = $("#hero-runs");
const runTestButton = $("#run-test");
const statusText = $("#status");
const currentDetail = $("#current-detail");
const noAnalysis = $("#no-analysis");
const currentCard = $("#current");
const labelInput = $("#label");
const notesInput = $("#notes");
const saveButton = $("#save");
const reportCurrentButton = $("#report-current");
const siteSelect = $("#site");
const historyList = $("#history");
const historyEmpty = $("#history-empty");
const historyDetail = $("#history-detail");
const compareSection = $("#compare-section");
const compareCard = $("#compare");
const chart = $("#chart");
const chartCaption = $("#chart-caption");
const issueToggle = $("#issue-toggle");
const gauges = $("#gauges");
const summaryRow = $("#summary");
const summaryCounts = $("#summary-counts");
const issuesBox = $("#issues");
const singleHint = $("#single-hint");
const historyWarning = $("#history-warning");
const moreToggle = $("#more-toggle");
const homeView = $("#home");
const moreView = $("#more");
const moreTabs = [...document.querySelectorAll('#more [role="tab"]')];
const reportButton = $("#report");
const formTabs = [...document.querySelectorAll(".form-tab")];
const toast = $("#toast");
const targetField = $("#target-field");
const targetSelect = $("#target");
const importButtons = $("#import-buttons");
const toolFile = $("#tool-file");
const pendingCard = $("#pending");
const pendingForm = $("#pending-form");
const pendingTarget = $("#pending-target");
const pendingNew = $("#pending-new");
const pendingNote = $("#pending-note");
const runForm = $("#run-form");
const runUrl = $("#run-url");
const runStatus = $("#run-status");
const settingsSection = $("#settings-section");
const settingsButton = $("#settings");
const apiKeyInput = $("#api-key");
const backupNote = $("#backup-note");

const { rating, orderPair, formsOf, diffForm, diffExtra, combinedForm, sourcesOf, toolsOf, signed, metricDelta, valueDelta, FORM_LABEL } = PacenoteCompare;
const { listSessions, saveSession, deleteSession, siteOf, pageOf, pathOf } = PacenoteStore;

const PSI_HOST = "https://pagespeed.web.dev/";
const CATEGORY_TITLE = {
  performance: "Performance",
  accessibility: "Accessibility",
  "best-practices": "Best Practices",
  seo: "SEO"
};
const SHORT_CATEGORY = {
  performance: "Perf",
  accessibility: "A11y",
  "best-practices": "BP",
  seo: "SEO",
  "agentic-browsing": "Agent"
};

let current = null;
let sessions = [];
let selected = [];
let site = "";
let form = "mobile";
let refreshTimer = 0;
let toastTimer = 0;
let readToken = 0;
let pending = null;
let pendingTool = null;
const NEW_RUN = "__new";
// Shared with background.js.
const KEYS = { apiKey: "googleApiKey", job: "psiJob", pending: "psiPending", backup: "backupInfo" };
let apiKey = "";
let job = null;
let tabSite = "";
let tabUrl = "";
// A page chosen by ticking runs under History; cleared when the tab changes.
let pickedPage = "";
const MAX_CHART_RUNS = 30;
// Lighthouse's order of the lab metrics.
const METRIC_ORDER = ["FCP", "LCP", "TBT", "CLS", "SI"];
const METRIC_NAME = {
  LCP: "Largest paint",
  TBT: "Blocking time",
  CLS: "Layout shift",
  FCP: "First paint",
  SI: "Speed index",
  TTFB: "Server response",
  INP: "Interaction delay"
};
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && key !== "role") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

function icon(path) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = path;
  return svg;
}

function setStatus(state, label) {
  hero.dataset.state = state;
  statusText.textContent = label;
  statusText.hidden = !label;
}

// ---------- Hero ----------

function mobileScore(session) {
  return formScore(session, "mobile");
}

function formScore(session, key) {
  const score = session?.forms?.[key]?.categories?.performance?.score;
  return Number.isFinite(score) ? score : null;
}

// The page the home view is about: one picked under History, else the
// page a pending result tested, else the active tab's page.
function homePage() {
  if (pickedPage) return pickedPage;
  if (current?.testedUrl) return pageOf(current.testedUrl);
  return tabUrl ? pageOf(tabUrl) : "";
}

function homeUrl() {
  if (pickedPage) return sessions.find((session) => pageOf(session.testedUrl) === pickedPage)?.testedUrl || "";
  return current?.testedUrl || tabUrl || "";
}

// Runs of the home page, oldest first.
function homeRuns() {
  const page = homePage();
  return page ? sessionsForPage(homeUrl()).slice().reverse() : [];
}

function setHero(number, line) {
  heroScore.textContent = number;
  heroRuns.textContent = line;
  heroRuns.title = line;
}

// Lighthouse's score ranges: 0–49 poor, 50–89 needs improvement, 90–100 good.
function scoreBand(score) {
  if (score === null) return { key: "none", words: "not measured" };
  if (score >= 90) return { key: "good", words: "good" };
  if (score >= 50) return { key: "mid", words: "needs improvement" };
  return { key: "poor", words: "poor" };
}

function shortDate(session) {
  return new Date(PacenoteCompare.sessionTime(session)).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function longDate(session) {
  return new Date(PacenoteCompare.sessionTime(session)).toLocaleDateString(undefined, { day: "numeric", month: "long" });
}

// A PageSpeed-style score ring: arc length = score, colour = score range,
// the number in the middle and the run under it, so colour is never alone.
function gauge(session, key) {
  const score = formScore(session, key);
  const band = scoreBand(score);
  const size = 84;
  const width = 8;
  const radius = (size - width) / 2;
  const length = 2 * Math.PI * radius;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("class", "ring");
  svg.setAttribute("aria-hidden", "true");
  const circle = (extra) => {
    const node = document.createElementNS(ns, "circle");
    node.setAttribute("cx", size / 2);
    node.setAttribute("cy", size / 2);
    node.setAttribute("r", radius);
    node.setAttribute("stroke-width", width);
    for (const [name, value] of Object.entries(extra)) node.setAttribute(name, value);
    return node;
  };
  svg.append(circle({ class: "ring-track" }));
  if (score !== null) {
    svg.append(circle({
      class: "ring-arc",
      "stroke-dasharray": `${(length * score) / 100} ${length}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`
    }));
  }
  const label = document.createElementNS(ns, "text");
  label.setAttribute("x", size / 2);
  label.setAttribute("y", size / 2);
  label.textContent = score === null ? "–" : String(score);
  svg.append(label);
  const name = session.label || "Untitled run";
  return el("figure", {
    className: "gauge",
    dataset: { band: band.key },
    role: "img",
    "aria-label": `${name}, ${longDate(session)}, ${FORM_LABEL[key].toLowerCase()} performance ${score ?? "not measured"}, ${band.words}`
  },
  svg,
  el("figcaption", {}, el("b", { title: name }, name), el("span", {}, shortDate(session))));
}

function showToast(text) {
  toast.textContent = text;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 2200);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function runTime(session) {
  return formatDate(PacenoteCompare.sessionTime(session));
}

function scorePill(score, label) {
  return el(
    "span",
    { className: "score", dataset: { rating: rating(score) }, title: `${label}: ${Number.isFinite(score) ? score : "no score"}` },
    Number.isFinite(score) ? String(score) : "–",
    el("small", {}, label)
  );
}

// ---------- Current analysis ----------

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isAnalysisUrl(url) {
  return /^https:\/\/pagespeed\.web\.dev\/analysis\//.test(url || "");
}

async function readCurrent() {
  const token = ++readToken;
  const tab = await activeTab();
  if (token !== readToken) return;
  const pageTab = /^https?:\/\//.test(tab?.url || "") && !isAnalysisUrl(tab.url);
  tabSite = pageTab ? siteOf(tab.url) : "";
  tabUrl = pageTab ? tab.url : "";

  if (!tab || !isAnalysisUrl(tab.url)) {
    if (/^https?:\/\//.test(tab?.url || "") && !runUrl.value && document.activeElement !== runUrl) runUrl.value = tab.url;
    const stored = await chrome.storage.local.get([KEYS.pending, KEYS.job]);
    if (token !== readToken) return;
    job = stored[KEYS.job] || null;
    current = stored[KEYS.pending] || null;
    renderCurrent(current ? { ok: true } : undefined);
    return;
  }

  setStatus("busy", "Reading…");
  currentDetail.textContent = "Reading PageSpeed results…";
  let result;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["snapshot.js"] });
    [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => globalThis.__pacenote.capturePage()
    });
  } catch (error) {
    result = { ok: false, reason: "blocked", message: error.message };
  }
  if (token !== readToken) return;

  current = result?.ok ? result.snapshot : null;
  renderCurrent(result);
}

function renderCurrent(result) {
  runTestButton.hidden = Boolean(current);
  saveButton.hidden = !current;
  renderHome();
  if (!current) {
    currentCard.hidden = true;
    if (result?.reason === "not-ready") {
      currentDetail.textContent = "Results aren’t ready yet — this updates when they are";
      setStatus("busy", "Waiting");
      scheduleRefresh(3000);
    } else if (result?.reason === "blocked") {
      currentDetail.textContent = "Chrome blocked access to this tab";
      setStatus("issue", "Blocked");
    } else {
      currentDetail.textContent = "";
      setStatus("empty", "");
    }
    renderJob();
    return;
  }

  currentCard.hidden = false;
  const saved = psiSessionFor(current.analysisId);
  currentDetail.textContent = saved
    ? "This result is already in your history."
    : current.via === "api" ? "Test finished. Save it to keep it." : "Ready to save.";
  setStatus(saved ? "ok" : "busy", saved ? "Saved" : "Unsaved result");

  $("#current-url").textContent = current.testedUrl;
  $("#current-time").textContent = `Tested ${runTime({ forms: current.forms })} · Lighthouse ${current.lighthouseVersion}${current.via === "api" ? " · run from Pacenote" : ""}${current.field ? " · with real-visitor data" : ""}`;

  const grid = $("#current-scores");
  grid.replaceChildren(
    ...PacenoteCompare.FORM_ORDER.filter((key) => current.forms[key]).map((key) => {
      const formData = current.forms[key];
      return el(
        "div",
        { className: "score-row" },
        el("span", {}, FORM_LABEL[key]),
        el(
          "div",
          { className: "scores" },
          PacenoteCompare.orderedCategories(formData).map((category) =>
            scorePill(formData.categories[category].score, SHORT_CATEGORY[category] || formData.categories[category].title)
          )
        )
      );
    })
  );

  if (document.activeElement !== labelInput && document.activeElement !== notesInput) {
    labelInput.value = saved?.label || "";
    notesInput.value = saved?.notes || "";
    if (!saved) labelInput.placeholder = sessionsForPage(current.testedUrl).length ? "e.g. After image fixes" : "e.g. Baseline";
  }
  saveButton.textContent = saved ? "Update label & notes" : "Save session";
  reportCurrentButton.hidden = !saved;
  $("#discard").hidden = saved || current.via !== "api";

  // A run started from another tool can take this PSI analysis.
  const open = saved ? [] : sessionsForPage(current.testedUrl).filter((session) => !sourcesOf(session).includes("psi"));
  targetField.hidden = open.length === 0;
  if (open.length && document.activeElement !== targetSelect) {
    const chosen = targetSelect.value;
    targetSelect.replaceChildren(
      el("option", { value: NEW_RUN }, "New run"),
      ...open.map((session) => el("option", { value: session.id }, `${session.label || "Untitled run"} · ${runTime(session)}`))
    );
    if ([...targetSelect.options].some((option) => option.value === chosen)) targetSelect.value = chosen;
  }
}

function psiSessionFor(analysisId) {
  return sessions.find((session) => session.analysisId === analysisId && sourcesOf(session).includes("psi"));
}

function toolChips(session) {
  const field = PacenoteCompare.FORM_ORDER.some((form) => session.field?.[form]);
  return [...sourcesOf(session).map((tool) => {
    const forms = PacenoteCompare.FORM_ORDER.filter((form) => toolsOf(session, form).includes(tool));
    const suffix = forms.length === 1 ? ` ${forms[0] === "mobile" ? "M" : "D"}` : "";
    return el("span", { className: "tool-chip", title: PacenoteSources.get(tool).label }, PacenoteSources.get(tool).short + suffix);
  }), field ? el("span", { className: "tool-chip", title: "Real-visitor data from the Chrome UX Report" }, "Visitors") : null];
}

// Runs of the same page (origin + path), the only ones that compare.
function sessionsForPage(url) {
  const key = pageOf(url);
  return sessions.filter((session) => pageOf(session.testedUrl) === key);
}

function scheduleRefresh(delay = 400) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => readCurrent().catch(() => {}), delay);
}

async function saveCurrent() {
  if (!current) return;
  const existing = psiSessionFor(current.analysisId);
  const host = !existing && !targetField.hidden && targetSelect.value !== NEW_RUN
    ? sessions.find((session) => session.id === targetSelect.value)
    : null;
  const base = existing || host;
  const session = {
    ...base,
    ...current,
    id: base?.id || current.analysisId,
    label: labelInput.value.trim() || host?.label || "",
    notes: notesInput.value.trim() || host?.notes || "",
    capturedAt: base?.capturedAt || Date.now()
  };
  saveButton.disabled = true;
  let stored = session;
  try {
    stored = await withField(session);
    await saveSession(stored);
    if (current.via === "api") await chrome.storage.local.remove(KEYS.pending);
  } catch (error) {
    showToast(`Couldn’t save: ${error.message}`);
    return;
  } finally {
    saveButton.disabled = false;
  }
  await loadSessions();
  site = siteOf(session.testedUrl);
  if (!existing && !host) {
    // Default comparison: the page's first run against the one just saved.
    const pageSessions = sessionsForPage(session.testedUrl);
    const baseline = pageSessions[pageSessions.length - 1];
    selected = baseline && baseline.id !== session.id ? [baseline.id, session.id] : [session.id];
  }
  renderAll();
  showToast(existing ? "Notes updated" : host ? "Added to run" : "Session saved");
}

// ---------- Running a test from here ----------

function renderJob() {
  const running = job?.state === "running" && Date.now() - job.startedAt < 180_000;
  $("#run-test").disabled = running;
  runStatus.hidden = !running && job?.state !== "error";
  runStatus.dataset.state = running ? "busy" : job?.state || "";
  if (running) {
    runStatus.textContent = `Testing ${PacenoteStore.siteOf(job.url)} on mobile and desktop… usually under a minute. You can close this panel.`;
    setStatus("busy", "Testing…");
  } else if (job?.state === "error") {
    runStatus.textContent = job.error;
  }
}

// Run test tests the URL field when it is on screen, else the home page.
async function runTest() {
  const typed = noAnalysis.hidden ? "" : runUrl.value.trim();
  let url;
  try {
    url = new URL(typed || homeUrl());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    showToast("Enter a full address, starting with https://");
    if (!noAnalysis.hidden) runUrl.focus();
    return;
  }
  if (!apiKey) {
    openSettings();
    showToast("Add your free Google API key first");
    return;
  }
  job = { url: url.href, startedAt: Date.now(), state: "running" };
  renderJob();
  chrome.runtime.sendMessage({ type: "pacenote-run-test", url: url.href }).catch((error) => {
    job = { ...job, state: "error", error: error.message };
    renderJob();
  });
}

runForm.addEventListener("submit", (event) => {
  event.preventDefault();
  runTest();
});
runTestButton.addEventListener("click", runTest);

$("#discard").addEventListener("click", async () => {
  await chrome.storage.local.remove(KEYS.pending);
  current = null;
  renderCurrent();
});

// ---------- Views: home and More ----------

function showMore(tabId = "tab-history") {
  homeView.hidden = true;
  moreView.hidden = false;
  moreToggle.setAttribute("aria-expanded", "true");
  moreToggle.setAttribute("aria-label", "Back to the comparison");
  moreToggle.title = "Back";
  selectTab(tabId);
}

function showHome() {
  moreView.hidden = true;
  homeView.hidden = false;
  moreToggle.setAttribute("aria-expanded", "false");
  moreToggle.setAttribute("aria-label", "More: history, import and settings");
  moreToggle.title = "History, import & export, settings";
  renderHome();
}

function selectTab(tabId, focus = false) {
  for (const tab of moreTabs) {
    const on = tab.id === tabId;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    $("#" + tab.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) tab.focus();
  }
}

moreToggle.addEventListener("click", () => (moreView.hidden ? showMore() : showHome()));
$("#back").addEventListener("click", () => {
  showHome();
  moreToggle.focus();
});
moreTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab.id));
  tab.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    selectTab(moreTabs[(index + step + moreTabs.length) % moreTabs.length].id, true);
  });
});

// ---------- Settings ----------

function openSettings() {
  apiKeyInput.value = apiKey;
  showMore("settings");
  apiKeyInput.focus();
}

$("#save-key").addEventListener("click", async () => {
  apiKey = apiKeyInput.value.trim();
  await chrome.storage.local.set({ [KEYS.apiKey]: apiKey });
  showToast(apiKey ? "Key saved" : "Key removed");
});
$("#open-console").addEventListener("click", () =>
  chrome.tabs.create({ url: "https://console.cloud.google.com/apis/credentials" })
);

// Real-visitor data for a run that doesn't have it yet. Never blocks a save.
async function withField(session) {
  if (!apiKey || session.field) return session;
  try {
    return { ...session, field: await PacenoteField.fetchField(session.testedUrl, apiKey) };
  } catch (error) {
    showToast(`Saved without real-visitor data: ${error.message}`);
    return session;
  }
}

function renderBackup(info) {
  backupNote.hidden = !info;
  if (!info) return;
  backupNote.dataset.state = info.error ? "error" : "";
  if (info.error) {
    backupNote.textContent = `Automatic backup failed ${formatDate(info.failedAt || info.at)} (${info.error}). Use Export history to keep a copy.` +
      (info.file && info.at ? ` Last good backup: ${formatDate(info.at)}.` : "");
    return;
  }
  backupNote.textContent = `Backed up automatically to Downloads/${info.file} on ${formatDate(info.at)}.` +
    (info.screenshotsLeftOut ? " Page screenshots were left out because the file would be too large; Export history keeps them." : "");
}

// ---------- History ----------

async function loadSessions() {
  sessions = await listSessions();
}

function sessionsForSite(key) {
  return sessions.filter((session) => siteOf(session.testedUrl) === key);
}

function renderSites() {
  const sites = [...new Set(sessions.map((session) => siteOf(session.testedUrl)))];
  if (!sites.includes(site)) {
    site = current && sites.includes(siteOf(current.testedUrl))
      ? siteOf(current.testedUrl)
      : sites[0] || "";
  }
  siteSelect.hidden = sites.length < 2;
  siteSelect.replaceChildren(...sites.map((key) => el("option", { value: key, selected: key === site }, key)));
}

function renderHistory() {
  const rows = sessionsForSite(site);
  selected = selected.filter((id) => rows.some((session) => session.id === id));
  historyEmpty.hidden = rows.length > 0;
  historyList.hidden = rows.length === 0;
  historyDetail.textContent = rows.length
    ? `${rows.length} run${rows.length === 1 ? "" : "s"} of ${site}. Tick two runs of one page to compare them.`
    : "";
  const multiplePages = new Set(rows.map((session) => pageOf(session.testedUrl))).size > 1;

  historyList.replaceChildren(
    ...rows.map((session) => {
      const isSelected = selected.includes(session.id);
      const checkbox = el("input", {
        type: "checkbox",
        className: "tick",
        checked: isSelected,
        "aria-label": `Select ${session.label || "run"} from ${runTime(session)}`
      });
      checkbox.dataset.id = session.id;
      checkbox.addEventListener("change", () => toggleSelected(session.id, checkbox.checked));

      const perf = PacenoteCompare.FORM_ORDER.filter((key) => session.forms[key]).map((key) =>
        scorePill(session.forms[key].categories.performance?.score, key === "mobile" ? "M" : "D")
      );

      const open = session.psiUrl
        ? el("button", { className: "icon-btn", type: "button", title: "Open in PageSpeed Insights", "aria-label": "Open in PageSpeed Insights" },
          icon('<path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" />'))
        : null;
      open?.addEventListener("click", () => chrome.tabs.create({ url: session.psiUrl }));

      const pdf = el("button", { className: "icon-btn", type: "button", title: "PDF of this run", "aria-label": "PDF report of this run" },
        icon('<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M14 3v5h5M9 13h6M9 17h4" />'));
      pdf.addEventListener("click", () => openReport([session.id]));

      const remove = el("button", { className: "icon-btn danger", type: "button", title: "Delete", "aria-label": "Delete this run" },
        icon('<path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />'));
      remove.addEventListener("click", () => confirmDelete(remove, session));

      return el(
        "li",
        { className: "row session", dataset: { selected: String(isSelected), id: session.id } },
        checkbox,
        el(
          "span",
          { className: "row-main" },
          el("span", { className: "row-title" }, session.label || "Untitled run"),
          el("span", { className: "row-sub" },
            [multiplePages ? pathOf(session.testedUrl) : "", runTime(session), session.notes || ""].filter(Boolean).join(" · ")),
          el("span", { className: "session-scores" }, perf, toolChips(session))
        ),
        el("span", { className: "session-actions" }, open, pdf, remove)
      );
    })
  );
}

// Ticking updates the rows in place, so the focused checkbox keeps focus.
// Runs of one page become the home view's comparison.
function toggleSelected(id, on) {
  selected = selected.filter((candidate) => candidate !== id);
  if (on) {
    selected.push(id);
    if (selected.length > 2) selected.shift();
  }
  for (const box of historyList.querySelectorAll("input.tick")) {
    const isSelected = selected.includes(box.dataset.id);
    box.checked = isSelected;
    box.closest("li").dataset.selected = String(isSelected);
  }
  const pages = [...new Set(chosenRuns().map((session) => pageOf(session.testedUrl)))];
  if (pages.length === 1) pickedPage = pages[0];
  renderSelectionState();
}

function chosenRuns() {
  return sessions.filter((session) => selected.includes(session.id));
}

// Different pages never compare: say so under History and offer no PDF.
function renderSelectionState() {
  const chosen = chosenRuns();
  const pages = [...new Set(chosen.map((session) => pageOf(session.testedUrl)))];
  const mixed = pages.length > 1;
  historyWarning.hidden = !mixed;
  if (mixed) {
    const [before, after] = orderPair(chosen[0], chosen[1]);
    historyWarning.textContent = `These runs tested different pages (${pathOf(before.testedUrl)} and ${pathOf(after.testedUrl)}), so they cannot be compared. Tick two runs of the same page.`;
  }
  reportButton.hidden = chosen.length === 0 || mixed;
  reportButton.title = chosen.length === 2 ? "PDF comparison of the two chosen runs" : "PDF report of this run";
}

function confirmDelete(button, session) {
  if (button.dataset.armed !== "true") {
    button.dataset.armed = "true";
    showToast("Click delete again to remove this run");
    setTimeout(() => delete button.dataset.armed, 3000);
    return;
  }
  deleteSession(session.id).then(async () => {
    selected = selected.filter((id) => id !== session.id);
    await loadSessions();
    renderAll();
    showToast("Run deleted");
  });
}

// ---------- Comparison ----------

function deltaChip(text, trend) {
  return el("span", { className: "delta", dataset: { trend } }, text);
}

function sourceLabel(audit) {
  if (audit.confirmedBy?.length) return `PSI + ${audit.confirmedBy.map((entry) => PacenoteSources.get(entry.tool).short).join(" + ")}`;
  return PacenoteSources.get(audit.source || "psi").short;
}

function issueGroup(title, tone, list, describe, open = false) {
  return el(
    "details",
    { className: "issue-group", dataset: { tone }, open: open && list.length > 0 },
    el("summary", {}, el("span", {}, title), el("span", { className: "count" }, String(list.length))),
    list.length
      ? el("ul", {}, list.slice(0, 40).map((audit) => el("li", {},
        el("span", {}, audit.title, el("em", {}, audit.categoryTitle, " · ", el("span", { className: "source" }, sourceLabel(audit)))),
        el("small", {}, describe(audit)))))
      : null
  );
}

function deltaTable(title, rows) {
  if (!rows.length) return null;
  return el("div", {}, el("h3", {}, title), el("div", { className: "delta-table" }, rows));
}

// ---------- Home view ----------

function renderHome() {
  const runs = homeRuns();
  const page = homePage();
  heroHost.textContent = page ? siteOf(homeUrl()) : tabSite || "Current tab";
  noAnalysis.hidden = Boolean(runs.length || current);
  compareSection.hidden = runs.length === 0;

  // Keep the selection on this page; default to its first and newest run.
  if (!moreView.hidden) {
    // Ticks under History are left alone while that view is open.
  } else {
    selected = selected.filter((id) => runs.some((session) => session.id === id));
    if (runs.length >= 2 && selected.length < 2) {
      selected = [runs[0].id, runs[runs.length - 1].id];
    } else if (runs.length === 1) {
      selected = [runs[0].id];
    }
  }
  renderSelectionState();

  if (!runs.length) {
    const score = current ? formScore(current, "mobile") : null;
    setHero(score === null ? "—" : String(score), current ? "Not saved yet" : "No runs yet");
    return;
  }

  chart.hidden = runs.length < 2;
  renderChart(runs);
  const chosen = runs.filter((session) => selected.includes(session.id));
  if (chosen.length === 2) renderPair(...orderPair(chosen[0], chosen[1]), runs);
  else renderSingle(chosen[0] || runs[runs.length - 1], runs);
}

function setForms(available) {
  if (!available.includes(form)) form = available[0] || "mobile";
  formTabs.forEach((tab) => {
    tab.hidden = !available.includes(tab.dataset.form);
    tab.setAttribute("aria-pressed", String(tab.dataset.form === form));
  });
}

function tableHead(...labels) {
  return el("div", { className: "thead", role: "row" },
    labels.map((label, index) => el("span", { role: "columnheader", className: index ? "num" : "" }, label)));
}

function orderedMetrics(list, keyOf) {
  return list.slice().sort((a, b) => {
    const rank = (item) => {
      const index = METRIC_ORDER.indexOf(keyOf(item));
      return index === -1 ? METRIC_ORDER.length : index;
    };
    return rank(a) - rank(b);
  });
}

function metricRow(name, title, values, change, trend) {
  return el("div", { className: "mrow", role: "listitem" },
    el("span", { className: "mrow-name", title }, name),
    el("span", { className: "mrow-values" }, values),
    change === null ? el("span") : el("span", { className: "mrow-change", dataset: { trend } }, change));
}

function renderSingle(run, runs) {
  setForms(PacenoteCompare.formKeys(run));
  const score = formScore(run, form);
  setHero(score === null ? "—" : String(score), `${FORM_LABEL[form].toLowerCase()} performance, ${run.label || "Untitled run"}`);
  gauges.replaceChildren(gauge(run, form));
  gauges.dataset.count = "1";
  chartCaption.textContent = "1 run of this page.";
  const now = combinedForm(run, form);
  const rows = orderedMetrics(now ? metricRows(now) : [], (metric) => metric.key);
  compareCard.replaceChildren(...rows.map((metric) =>
    metricRow(metric.name, metric.title, el("b", {}, metric.display), null)));
  summaryRow.hidden = true;
  issuesBox.hidden = true;
  singleHint.hidden = false;
}

// The lab metrics of one run: PSI's, or a tool's when the run has no PSI.
function metricRows(formData) {
  const fromPsi = Object.entries(formData.metrics || {});
  const source = fromPsi.length ? fromPsi : Object.entries(Object.values(formData.extras || {})[0]?.metrics || {});
  return source.map(([key, metric]) => ({ key, name: METRIC_NAME[key] || key, title: metric.title, display: metric.display || "–" }));
}

function signedGain(was, now) {
  if (was === null || now === null) return "—";
  const gain = now - was;
  return gain > 0 ? `+${gain}` : gain < 0 ? `−${Math.abs(gain)}` : "0";
}

function countText(count, word, tone) {
  return [el("b", { dataset: { tone: count ? tone : "none" } }, String(count)), ` ${word}`];
}

function renderPair(before, after, runs) {
  singleHint.hidden = true;
  chartCaption.textContent = `${runs.length} runs of this page. Click two to compare.`;
  const forms = formsOf(before, after);
  setForms(forms.length ? forms : PacenoteCompare.formKeys(after));
  const was = formScore(before, form);
  const now = formScore(after, form);
  setHero(signedGain(was, now), `points on ${FORM_LABEL[form].toLowerCase()}, ${before.label || "Earlier run"} to ${after.label || "Later run"}`);
  gauges.dataset.count = "2";
  gauges.replaceChildren(gauge(before, form), el("span", { className: "gauge-arrow", "aria-hidden": "true" }, "→"), gauge(after, form));
  if (!forms.length) {
    compareCard.replaceChildren(el("p", { className: "hint pad-y" }, "These two runs share no tool on the same device, so there is nothing to compare."));
    summaryRow.hidden = true;
    issuesBox.hidden = true;
    return;
  }

  const wasForm = combinedForm(before, form);
  const nowForm = combinedForm(after, form);
  const diff = diffForm(wasForm, nowForm);
  let rows = diff.metrics.map((metric) => ({ ...metric, key: metric.acronym, change: metricDelta(metric) }));
  if (!rows.length) {
    const tool = Object.keys(nowForm.extras).find((id) => wasForm.extras[id]);
    if (tool) rows = diffExtra(wasForm.extras[tool], nowForm.extras[tool]).map((metric) => ({ ...metric, change: valueDelta(metric) }));
  }
  compareCard.replaceChildren(...orderedMetrics(rows, (metric) => metric.key).map((metric) =>
    metricRow(
      METRIC_NAME[metric.key] || metric.key,
      metric.title,
      [metric.before.display || "–", " → ", el("b", {}, metric.after.display || "–")],
      metric.trend === "same" ? "same" : metric.change,
      metric.trend
    )));

  summaryRow.hidden = false;
  summaryCounts.replaceChildren(
    el("span", {}, countText(diff.fixed.length, "fixed", "good")),
    el("span", {}, countText(diff.regressed.length, "new", "poor")),
    el("span", {}, countText(diff.remaining.length, "still open", "plain"))
  );
  issuesBox.replaceChildren(...issueDetails(before, after, wasForm, nowForm, diff));
  issuesBox.hidden = issueToggle.getAttribute("aria-expanded") !== "true";
}

// Everything the old comparison card listed, folded under the summary line.
function issueDetails(before, after, was, now, diff) {
  const titles = Object.fromEntries(diff.categories.map((category) => [category.key, category.title]));
  const withCategory = (audit) => ({ ...audit, categoryTitle: titles[audit.category] || CATEGORY_TITLE[audit.category] || audit.category });
  const valueRows = (list, delta) => list.map((metric) =>
    el("div", { className: "delta-row" },
      el("span", { title: metric.title }, metric.key),
      el("span", { className: "was" }, metric.before.display),
      el("span", { className: "now" }, metric.after.display),
      deltaChip(delta(metric), metric.trend)));
  return [
    issueGroup("Fixed", "good", diff.fixed.map(withCategory), (audit) => (audit.display ? `was ${audit.display}` : "")),
    issueGroup("New issues", "poor", diff.regressed.map(withCategory), (audit) => audit.display || ""),
    issueGroup("Still open", "average", diff.remaining.map(withCategory), (audit) => audit.display || ""),
    diff.noLongerReported.length
      ? issueGroup("No longer reported", "none", diff.noLongerReported.map(withCategory), (audit) => `not counted as fixed · ${audit.reason}`)
      : null,
    deltaTable("Scores", diff.categories.map((category) =>
      el("div", { className: "delta-row" },
        el("span", {}, category.title),
        el("span", { className: "was" }, String(category.before ?? "–")),
        el("span", { className: "now" }, String(category.after ?? "–")),
        deltaChip(signed(category.delta), category.delta > 0 ? "better" : category.delta < 0 ? "worse" : "same")))),
    before.field?.[form] && after.field?.[form]
      ? deltaTable("Real visitors (Chrome UX Report)", valueRows(diffExtra(before.field[form], after.field[form]), valueDelta))
      : null,
    Object.keys(now.extras).filter((tool) => was.extras[tool]).map((tool) =>
      deltaTable(`${PacenoteSources.get(tool).timingsTitle || "Timings"} (${PacenoteSources.get(tool).short})`,
        valueRows(diffExtra(was.extras[tool], now.extras[tool]), valueDelta)))
  ].flat().filter(Boolean);
}

issueToggle.addEventListener("click", () => {
  const open = issueToggle.getAttribute("aria-expanded") !== "true";
  issueToggle.setAttribute("aria-expanded", String(open));
  issueToggle.textContent = open ? "Hide" : "Show";
  issuesBox.hidden = !open;
});

// ---------- Trend chart: the run selector ----------
// One point per run of this page (performance score of the chosen device,
// 0–100). Points are buttons; the two compared are filled. Clicking a point
// replaces the older of the two; arrow keys move between points.

function chartPoints(runs) {
  return runs.slice(-MAX_CHART_RUNS);
}

// One dot per run, joined by a line, coloured by its score range.
function renderChart(runs) {
  const shown = chartPoints(runs);
  const key = `${form}|${shown.map((run) => `${run.id}:${formScore(run, form)}`).join(",")}`;
  if (chart.dataset.key === key) {
    markPoints();
    return;
  }
  chart.dataset.key = key;
  const nodes = [];
  shown.forEach((run, index) => {
    const score = formScore(run, form);
    const band = scoreBand(score);
    if (index) nodes.push(el("span", { className: "dot-line", "aria-hidden": "true" }));
    const button = el("button", {
      type: "button",
      className: "point",
      "aria-label": `${run.label || "Untitled run"}, ${longDate(run)}, ${FORM_LABEL[form].toLowerCase()} performance ${score ?? "not measured"}`,
      title: `${run.label || "Untitled run"} · ${shortDate(run)} · ${score ?? "no score"}`
    });
    button.dataset.id = run.id;
    button.dataset.band = band.key;
    button.addEventListener("click", () => pickPoint(run.id));
    button.addEventListener("keydown", (event) => movePoint(event, index));
    nodes.push(button);
  });
  chart.replaceChildren(...nodes);
  markPoints();
}

function markPoints() {
  const buttons = [...chart.querySelectorAll(".point")];
  const newest = selected[selected.length - 1];
  buttons.forEach((button) => {
    const on = selected.includes(button.dataset.id);
    button.setAttribute("aria-pressed", String(on));
    button.tabIndex = button.dataset.id === newest ? 0 : -1;
  });
  if (!buttons.some((button) => button.tabIndex === 0) && buttons.length) buttons[buttons.length - 1].tabIndex = 0;
}

function pickPoint(id) {
  if (selected.includes(id)) return;
  const runs = homeRuns();
  const chosen = runs.filter((run) => selected.includes(run.id));
  if (chosen.length < 2) {
    selected = [...selected, id];
  } else {
    const [older] = orderPair(chosen[0], chosen[1]);
    selected = [...selected.filter((other) => other !== older.id), id];
  }
  renderHome();
}

function movePoint(event, index) {
  const buttons = [...chart.querySelectorAll(".point")];
  const target = { ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  const next = buttons[Math.max(0, Math.min(buttons.length - 1, target))];
  buttons.forEach((button) => {
    button.tabIndex = button === next ? 0 : -1;
  });
  next.focus();
}

formTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    form = tab.dataset.form;
    renderHome();
  });
});

// ---------- Other tools ----------

function renderImportButtons() {
  importButtons.replaceChildren(
    ...PacenoteSources.importable.flatMap((tool) => {
      const button = el("button", { className: "btn", type: "button" }, tool.importLabel);
      button.addEventListener("click", () => {
        pendingTool = tool;
        toolFile.accept = tool.accept || "";
        toolFile.click();
      });
      return [button, el("span", { className: "row-sub" }, `Merges an export into a run of the same page. ${tool.importHint}.`)];
    })
  );
}

toolFile.addEventListener("change", async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file || !pendingTool) return;
  try {
    const snapshot = pendingTool.read(JSON.parse(await file.text()));
    pending = { tool: pendingTool.id, snapshot };
    pendingForm.value = snapshot.form;
    $("#pending-label").value = "";
    $("#pending-notes").value = "";
    renderPending(true);
    pendingCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } catch (error) {
    showToast(`Import failed: ${error.message}`);
  }
});

function holdsTest(session, tool, testId) {
  return Object.values(session.sources?.[tool] || {}).some((snapshot) => snapshot.testId === testId);
}

function renderPending(fresh) {
  if (!pending) {
    pendingCard.hidden = true;
    return;
  }
  const { tool, snapshot } = pending;
  const info = PacenoteSources.get(tool);
  const formKey = pendingForm.value;
  // Only runs of the same page can take this test.
  const siteRuns = sessionsForPage(snapshot.testedUrl);
  const holder = siteRuns.find((session) => holdsTest(session, tool, snapshot.testId));

  pendingCard.hidden = false;
  $("#pending-url").textContent = snapshot.testedUrl;
  $("#pending-time").textContent = [
    info.label,
    formatDate(snapshot.fetchTime),
    snapshot.browser,
    snapshot.viewport ? `${snapshot.viewport.width}×${snapshot.viewport.height}` : ""
  ].filter(Boolean).join(" · ");
  $("#pending-metrics").replaceChildren(
    ...["LCP", "TBT", "CLS", "TTFB"]
      .filter((key) => snapshot.metrics[key])
      .map((key) => el(
        "span",
        { className: "score", dataset: { rating: rating(snapshot.metrics[key].score) }, title: snapshot.metrics[key].title },
        snapshot.metrics[key].display,
        el("small", {}, key)
      ))
  );
  const otherPages = sessionsForSite(siteOf(snapshot.testedUrl)).length - siteRuns.length;
  pendingNote.hidden = !holder && !otherPages;
  pendingNote.textContent = holder
    ? `This test is already in “${holder.label || "Untitled run"}”. Saving replaces it there.`
    : otherPages
      ? `Only runs of ${pathOf(snapshot.testedUrl)} are offered: runs of other pages of ${siteOf(snapshot.testedUrl)} measure something else.`
      : "";

  const chosen = pendingTarget.value;
  pendingTarget.replaceChildren(
    ...siteRuns.map((session) => {
      const taken = Boolean(session.sources?.[tool]?.[formKey]) && !holdsTest(session, tool, snapshot.testId);
      return el("option", { value: session.id }, `${session.label || "Untitled run"} · ${runTime(session)}${taken ? ` (replaces ${info.short})` : ""}`);
    }),
    el("option", { value: NEW_RUN }, "New run")
  );
  if (fresh) {
    // Prefer the run that already has this test, then the newest run still
    // missing this tool on this device.
    const open = siteRuns.find((session) => !session.sources?.[tool]?.[formKey]);
    pendingTarget.value = (holder || open)?.id || NEW_RUN;
  } else if ([...pendingTarget.options].some((option) => option.value === chosen)) {
    pendingTarget.value = chosen;
  }
  pendingNew.hidden = pendingTarget.value !== NEW_RUN;
  $("#pending-label").placeholder = siteRuns.length ? "e.g. After image fixes" : "e.g. Baseline";
}

async function savePending() {
  if (!pending) return;
  const { tool, snapshot } = pending;
  const formKey = pendingForm.value;
  const stored = { ...snapshot, form: formKey };
  const target = sessions.find((session) => session.id === pendingTarget.value);
  if (target && pageOf(target.testedUrl) !== pageOf(snapshot.testedUrl)) {
    showToast("That run tested a different page");
    return;
  }
  const holder = sessions.find((other) => holdsTest(other, tool, snapshot.testId));
  const saveButtonEl = $("#pending-save");
  if (!target && holder && saveButtonEl.dataset.armed !== "true") {
    saveButtonEl.dataset.armed = "true";
    showToast(`This test is in “${holder.label || "Untitled run"}”. Click again to move it to a new run.`);
    setTimeout(() => delete saveButtonEl.dataset.armed, 4000);
    return;
  }
  delete saveButtonEl.dataset.armed;
  let session;
  if (target) {
    const kept = Object.fromEntries(
      Object.entries(target.sources?.[tool] || {}).filter(([, other]) => other.testId !== snapshot.testId)
    );
    session = { ...target, sources: { ...target.sources, [tool]: { ...kept, [formKey]: stored } } };
  } else {
    // A unique id: importing the same test again as a new run must never
    // overwrite the run that already holds it.
    const baseId = `${tool}-${snapshot.testId || "run"}`;
    let id = baseId;
    if (sessions.some((other) => other.id === id)) id = `${baseId}-${Date.now().toString(36)}`;
    session = {
      id,
      testedUrl: snapshot.testedUrl,
      forms: {},
      sources: { [tool]: { [formKey]: stored } },
      label: $("#pending-label").value.trim(),
      notes: $("#pending-notes").value.trim(),
      capturedAt: Date.now()
    };
  }
  saveButtonEl.disabled = true;
  try {
    // Moving a re-imported test to another run: drop it from where it was.
    const previous = sessions.find((other) => other.id !== session.id && holdsTest(other, tool, snapshot.testId));
    if (previous) {
      const kept = Object.fromEntries(
        Object.entries(previous.sources[tool]).filter(([, other]) => other.testId !== snapshot.testId)
      );
      const sources = { ...previous.sources, [tool]: kept };
      if (!Object.keys(kept).length) delete sources[tool];
      const rest = { ...previous, sources };
      if (PacenoteCompare.sourcesOf(rest).length) await saveSession(rest);
      else await deleteSession(previous.id);
    }
    await saveSession(session);
  } catch (error) {
    showToast(`Couldn’t save: ${error.message}`);
    return;
  } finally {
    saveButtonEl.disabled = false;
  }
  pending = null;
  await loadSessions();
  site = siteOf(session.testedUrl);
  renderAll();
  showToast(target ? `Added ${PacenoteSources.get(tool).short} to “${target.label || "run"}”` : "Run saved");
}

pendingForm.addEventListener("change", () => renderPending(true));
pendingTarget.addEventListener("change", () => renderPending(false));
$("#pending-save").addEventListener("click", savePending);
$("#pending-cancel").addEventListener("click", () => {
  pending = null;
  renderPending();
});

// ---------- Report, export, import ----------

function openReport(ids) {
  chrome.tabs.create({ url: `report.html?ids=${ids.map(encodeURIComponent).join(",")}` });
}

reportButton.addEventListener("click", () => {
  if (selected.length) openReport(selected);
});

reportCurrentButton.addEventListener("click", () => {
  const saved = current && psiSessionFor(current.analysisId);
  if (saved) openReport([saved.id]);
});

$("#export").addEventListener("click", async () => {
  const all = await listSessions();
  if (!all.length) {
    showToast("Nothing to export yet");
    return;
  }
  const blob = new Blob([JSON.stringify({ app: "pacenote", version: 1, sessions: all }, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const link = el("a", { href: url, download: `pacenote-history-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#import").addEventListener("click", () => $("#import-file").click());
// ---------- History import: only what the UI can render ----------
// An imported file is untrusted. Each run is rebuilt from the fields the
// panel and the report read; anything else is dropped, and a run without the
// shape they need is skipped, so one bad entry cannot break the History list.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value, max = 2000) => (typeof value === "string" ? value.slice(0, max) : "");
const numberOrNull = (value) => (Number.isFinite(value) ? value : null);

function cleanMetrics(raw) {
  if (!isObject(raw)) return {};
  const out = {};
  for (const [key, metric] of Object.entries(raw)) {
    if (!isObject(metric)) continue;
    out[text(key, 40)] = {
      ...metric,
      title: text(metric.title, 200),
      value: numberOrNull(metric.value),
      display: text(metric.display, 80),
      score: numberOrNull(metric.score)
    };
  }
  return out;
}

function cleanAudits(raw) {
  if (!isObject(raw)) return {};
  const out = {};
  for (const [id, audit] of Object.entries(raw)) {
    if (!isObject(audit) || typeof audit.title !== "string" || !Number.isFinite(audit.score)) continue;
    out[text(id, 200)] = {
      ...audit,
      title: text(audit.title, 300),
      category: text(audit.category, 60),
      display: text(audit.display, 200),
      description: text(audit.description, 2000),
      items: Array.isArray(audit.items) ? audit.items.filter((item) => typeof item === "string").slice(0, 20) : []
    };
  }
  return out;
}

function cleanForm(raw) {
  if (!isObject(raw) || !isObject(raw.categories) || !isObject(raw.categories.performance)) return null;
  const categories = {};
  for (const [key, category] of Object.entries(raw.categories)) {
    if (!isObject(category)) continue;
    categories[text(key, 60)] = { title: text(category.title, 100) || key, score: numberOrNull(category.score) };
  }
  return {
    ...raw,
    fetchTime: Number.isFinite(Date.parse(raw.fetchTime)) ? raw.fetchTime : "",
    finalUrl: text(raw.finalUrl, 2000),
    categories,
    metrics: cleanMetrics(raw.metrics),
    audits: cleanAudits(raw.audits),
    screenshot: typeof raw.screenshot === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(raw.screenshot) ? raw.screenshot : "",
    runWarnings: Array.isArray(raw.runWarnings) ? raw.runWarnings.filter((item) => typeof item === "string").slice(0, 4) : []
  };
}

function cleanToolSnapshot(raw) {
  if (!isObject(raw) || !isObject(raw.metrics)) return null;
  return {
    ...raw,
    testId: text(raw.testId, 200),
    testedUrl: text(raw.testedUrl, 2000),
    fetchTime: Number.isFinite(Date.parse(raw.fetchTime)) ? raw.fetchTime : "",
    browser: text(raw.browser, 80),
    metrics: cleanMetrics(raw.metrics),
    checks: Array.isArray(raw.checks)
      ? raw.checks.filter((check) => isObject(check) && typeof check.id === "string" && typeof check.title === "string" && Number.isFinite(check.score))
      : [],
    requests: Array.isArray(raw.requests) ? raw.requests.filter(isObject) : []
  };
}

function cleanSession(raw) {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id || raw.id.length > 200) return null;
  let url;
  try {
    url = new URL(raw.testedUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (raw.forms !== undefined && !isObject(raw.forms)) return null;

  const forms = {};
  for (const device of PacenoteCompare.FORM_ORDER) {
    if (raw.forms?.[device] === undefined) continue;
    const form = cleanForm(raw.forms[device]);
    if (!form) return null;
    forms[device] = form;
  }
  const sources = {};
  for (const [tool, byForm] of Object.entries(isObject(raw.sources) ? raw.sources : {})) {
    if (!isObject(byForm)) continue;
    for (const device of PacenoteCompare.FORM_ORDER) {
      const snapshot = cleanToolSnapshot(byForm[device]);
      if (snapshot) (sources[text(tool, 40)] ||= {})[device] = snapshot;
    }
  }
  if (!Object.keys(forms).length && !Object.keys(sources).length) return null;

  const field = {};
  if (isObject(raw.field)) {
    for (const device of PacenoteCompare.FORM_ORDER) {
      if (isObject(raw.field[device]) && isObject(raw.field[device].metrics)) {
        field[device] = { ...raw.field[device], metrics: cleanMetrics(raw.field[device].metrics) };
      }
    }
    if (Object.keys(field).length) field.fetchedAt = text(raw.field.fetchedAt, 40);
  }

  const session = {
    id: raw.id,
    testedUrl: url.href,
    lighthouseVersion: text(raw.lighthouseVersion, 20),
    analysisId: text(raw.analysisId, 200),
    via: text(raw.via, 20),
    label: text(raw.label, 60),
    notes: text(raw.notes, 2000),
    capturedAt: Number.isFinite(raw.capturedAt) ? raw.capturedAt : Date.now(),
    forms
  };
  if (Object.keys(sources).length) session.sources = sources;
  if (Object.keys(field).length) session.field = field;
  if (typeof raw.psiUrl === "string" && raw.psiUrl.startsWith("https://pagespeed.web.dev/")) session.psiUrl = raw.psiUrl;
  return session;
}

$("#import-file").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > MAX_IMPORT_BYTES) throw new Error("that file is larger than 50 MB");
    const parsed = JSON.parse(await file.text());
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.sessions) ? parsed.sessions : [];
    const incoming = list.map(cleanSession).filter(Boolean);
    const skipped = list.length - incoming.length;
    if (!incoming.length) throw new Error("no usable Pacenote sessions in that file");

    // On an id clash the newer run wins; an older copy never overwrites it.
    const existing = new Map(sessions.map((session) => [session.id, session]));
    const fresh = incoming.filter((session) => {
      const mine = existing.get(session.id);
      return !mine || PacenoteCompare.sessionTime(session) > PacenoteCompare.sessionTime(mine);
    });
    const keptMine = incoming.length - fresh.length;
    await Promise.all(fresh.map(saveSession));
    await loadSessions();
    renderAll();
    const parts = [`Imported ${fresh.length} run${fresh.length === 1 ? "" : "s"}`];
    if (keptMine) parts.push(`kept ${keptMine} newer run${keptMine === 1 ? "" : "s"} you already had`);
    if (skipped) parts.push(`skipped ${skipped} unreadable`);
    showToast(parts.join(" · "));
  } catch (error) {
    showToast(`Import failed: ${error.message}`);
  }
});

// ---------- Wiring ----------

function renderAll() {
  renderSites();
  renderHistory();
  renderPending(false);
  if (current) renderCurrent({ ok: true });
  else renderHome();
}

saveButton.addEventListener("click", saveCurrent);
$("#open-psi").addEventListener("click", () => chrome.tabs.create({ url: PSI_HOST }));
siteSelect.addEventListener("change", () => {
  site = siteSelect.value;
  selected = [];
  renderHistory();
  renderSelectionState();
});

chrome.tabs.onActivated.addListener(() => {
  pickedPage = "";
  scheduleRefresh();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tab.active) return;
  if (changeInfo.url || changeInfo.status === "complete") scheduleRefresh(600);
});
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") scheduleRefresh(0);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[KEYS.backup]) renderBackup(changes[KEYS.backup].newValue);
  if (changes[KEYS.apiKey]) apiKey = changes[KEYS.apiKey].newValue || "";
  if (changes[KEYS.job] || changes[KEYS.pending]) {
    if (changes[KEYS.pending]?.newValue) showToast("Test finished");
    scheduleRefresh(0);
  }
  if (!Object.keys(changes).some((key) => key.startsWith(PacenoteStore.PREFIX))) return;
  loadSessions().then(renderAll);
});

renderImportButtons();

(async () => {
  const stored = await chrome.storage.local.get([KEYS.apiKey, KEYS.backup]);
  apiKey = stored[KEYS.apiKey] || "";
  renderBackup(stored[KEYS.backup]);
  await loadSessions();
  renderAll();
  await readCurrent();
  renderAll();
})().catch((error) => {
  setStatus("issue", "Error");
  currentDetail.textContent = error.message;
});
