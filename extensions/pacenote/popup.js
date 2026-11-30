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
const pageRunList = $("#page-runs");
const runsHeading = $("#runs-heading");
const savedHeading = $("#saved-heading");
const savedPages = $("#saved-pages");
const savedCount = $("#saved-count");
const detailsView = $("#details");
const siteRow = $("#site-row");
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
    followRunUrl(tab?.url || "");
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
  }
  runStatus.hidden = !running;
  renderTestError();
}

// The URL field follows the page in view, unless the user typed in it since
// the last page change.
let runUrlPage = "";
let runUrlTyped = false;
runUrl.addEventListener("input", () => {
  runUrlTyped = true;
});

function followRunUrl(url) {
  if (!/^https?:\/\//.test(url)) return;
  const changed = pageOf(url) !== runUrlPage;
  if (changed) {
    runUrlPage = pageOf(url);
    runUrlTyped = false;
    pageChanged();
  }
  if (!runUrlTyped && document.activeElement !== runUrl) runUrl.value = url;
}

// ---------- Test errors: always visible, tied to the page ----------
const testError = $("#test-error");
const testErrorText = $("#test-error-text");
const testErrorSettings = $("#test-error-settings");
let dismissedJobAt = 0;

function renderTestError() {
  const failed = job?.state === "error" && job.startedAt !== dismissedJobAt;
  testError.hidden = !failed;
  if (!failed) return;
  testErrorText.textContent = `The test of ${pathOf(job.url) || job.url} failed: ${job.error}`;
  // A missing or refused key, or a used-up quota, is fixed in Settings.
  testErrorSettings.hidden = !/api key|quota|\bkey\b/i.test(job.error || "");
  setStatus("issue", "Test failed");
}

testErrorSettings.addEventListener("click", () => openSettings());

// Leaving a page clears its test error and closes Details and More.
function pageChanged() {
  if (job?.state === "error") dismissedJobAt = job.startedAt;
  testError.hidden = true;
  if (!detailsView.hidden || !moreView.hidden) showHome();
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
    job = { url: url.href, startedAt: Date.now(), state: "error", error: "Pacenote needs your free Google API key to run tests." };
    renderJob();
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

function showView(view) {
  for (const candidate of [homeView, detailsView, moreView]) candidate.hidden = candidate !== view;
  const more = view === moreView;
  moreToggle.setAttribute("aria-expanded", String(more));
  moreToggle.setAttribute("aria-label", more ? "Back to the comparison" : "More: history, import and settings");
  moreToggle.title = more ? "Back" : "History, import & export, settings";
  $("#more-label").textContent = more ? "Back" : "More";
  document.querySelector(".shell").scrollTop = 0;
}

function showMore(tabId = "tab-history") {
  // History opens on the site of the page in view when it has runs.
  const viewSite = current?.testedUrl ? siteOf(current.testedUrl) : tabSite;
  if (viewSite && sessions.some((session) => siteOf(session.testedUrl) === viewSite)) {
    site = viewSite;
    renderSites();
  }
  showView(moreView);
  selectTab(tabId);
  renderHistory();
}

function showHome() {
  showView(homeView);
  renderHome();
}

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || openedMenu || event.defaultPrevented) return;
  if (!detailsView.hidden) {
    showHome();
    issueToggle.focus();
  } else if (!moreView.hidden) {
    showHome();
    moreToggle.focus();
  }
});

function showDetails() {
  showView(detailsView);
  const heading = detailsView.querySelector("h2");
  heading.tabIndex = -1;
  heading.focus();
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
issueToggle.addEventListener("click", showDetails);
$("#details-back").addEventListener("click", () => {
  showHome();
  issueToggle.focus();
});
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
  // A failed backup is said on the home screen too, not only under More.
  $("#backup-alert").hidden = !info?.error;
  if (info?.error) {
    $("#backup-alert-text").textContent = `Automatic backup failed (${info.error}).`;
  }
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
      : sites.includes(tabSite) ? tabSite : sites[0] || "";
  }
  siteRow.hidden = true;
  siteSelect.replaceChildren(...sites.map((key) => el("option", { value: key, selected: key === site }, key)));
}

// ---------- Run rows (home list and History) ----------
// One design everywhere: tick box, label and date, the two scores as
// coloured numbers, and one "···" menu for the row's other actions.

function scoreFigure(session, key) {
  const score = formScore(session, key);
  if (score === null) return null;
  return el("span", { className: "fig", dataset: { band: scoreBand(score).key }, title: `${FORM_LABEL[key]} performance ${score}` },
    String(score), el("small", { "aria-hidden": "true" }, key === "mobile" ? "M" : "D"));
}

function runRow(session) {
  const checkbox = el("input", {
    type: "checkbox",
    className: "tick",
    checked: selected.includes(session.id),
    "aria-label": `Compare ${session.label || "Untitled run"} from ${runTime(session)}`
  });
  checkbox.dataset.id = session.id;
  checkbox.addEventListener("change", () => toggleSelected(session.id, checkbox.checked));
  const tools = sourcesOf(session).filter((tool) => tool !== "psi").map((tool) => PacenoteSources.get(tool).short);
  if (PacenoteCompare.FORM_ORDER.some((key) => session.field?.[key])) tools.push("Visitors");
  const more = el("button", {
    className: "more",
    type: "button",
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    "aria-label": `Actions for ${session.label || "Untitled run"}`,
    title: "More actions"
  }, "···");
  more.addEventListener("click", () => openMenu(more, [
    session.psiUrl ? ["Open in PageSpeed Insights", () => chrome.tabs.create({ url: session.psiUrl })] : null,
    ["Create PDF of this run", () => openReport([session.id])],
    ["Delete", (item) => confirmDelete(item, session), "danger"]
  ]));
  return el("li", { className: "run-row", dataset: { id: session.id, selected: String(selected.includes(session.id)) } },
    checkbox,
    el("span", { className: "run-main" },
      el("span", { className: "run-label" }, session.label || "Untitled run"),
      el("span", { className: "run-date" }, [runTime(session), ...tools].join(" · ")),
      session.notes ? el("span", { className: "run-date run-notes", title: session.notes }, session.notes) : null),
    el("span", { className: "run-figs" }, scoreFigure(session, "mobile"), scoreFigure(session, "desktop")),
    more);
}

// Rebuilds a list only when its runs changed, so ticking keeps focus.
function fillRuns(list, runs) {
  const key = runs.map((run) => `${run.id}:${run.label}:${mobileScore(run)}:${formScore(run, "desktop")}:${run.psiUrl ? 1 : 0}`).join(",");
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...runs.map(runRow));
  }
}

function markTicks() {
  for (const box of document.querySelectorAll("input.tick")) {
    const on = selected.includes(box.dataset.id);
    box.checked = on;
    box.closest("li").dataset.selected = String(on);
  }
}

// History lists every run of the site, grouped by page.
function renderHistory() {
  // Everything that is saved, on one screen: no site to pick first.
  const rows = sessions;
  historyEmpty.hidden = rows.length > 0;
  historyDetail.hidden = rows.length === 0;
  const pages = new Map();
  for (const session of rows) {
    const key = pageOf(session.testedUrl);
    if (!pages.has(key)) pages.set(key, []);
    pages.get(key).push(session);
  }
  historyDetail.textContent = `${rows.length} run${rows.length === 1 ? "" : "s"} of ${pages.size} page${pages.size === 1 ? "" : "s"}. Tick two runs of one page to compare them.`;
  const groupKey = [...pages.keys()].join("|");
  if (historyList.dataset.key !== groupKey) {
    historyList.dataset.key = groupKey;
    historyList.replaceChildren(...[...pages.values()].flatMap((runs) => [
      el("div", { className: "title-row" }, el("h3", {}, `${siteOf(runs[0].testedUrl)}${pathOf(runs[0].testedUrl) === "/" ? "" : pathOf(runs[0].testedUrl)}`), el("span", { className: "group-count" })),
      el("ol", { className: "sheet run-list" })
    ]));
  }
  const lists = [...historyList.querySelectorAll("ol")];
  const counts = [...historyList.querySelectorAll(".group-count")];
  [...pages.values()].forEach((runs, index) => {
    counts[index].textContent = `${runs.length} run${runs.length === 1 ? "" : "s"}`;
    fillRuns(lists[index], runs);
  });
  markTicks();
}

// Ticking updates the rows in place, so the focused box keeps focus. A third
// tick replaces the older of the two (by test date).
function toggleSelected(id, on) {
  if (!on) {
    selected = selected.filter((candidate) => candidate !== id);
  } else if (!selected.includes(id)) {
    const chosen = chosenRuns();
    const page = pageOf(sessions.find((session) => session.id === id)?.testedUrl || "");
    if (chosen.some((session) => pageOf(session.testedUrl) !== page)) {
      // A run of another page starts a new selection on its own.
      selected = [];
    } else if (chosen.length >= 2) {
      const [older] = orderPair(chosen[0], chosen[1]);
      selected = selected.filter((other) => other !== older.id);
    }
    selected = [...selected, id];
  }
  const pages = [...new Set(chosenRuns().map((session) => pageOf(session.testedUrl)))];
  if (pages.length === 1) pickedPage = pages[0];
  markTicks();
  renderSelectionState();
  if (!homeView.hidden) renderHome();
}

// ---------- Row menu ----------
// Real buttons; Escape or a click elsewhere closes it and focus returns.

let openedMenu = null;

function closeMenu(returnFocus = true) {
  if (!openedMenu) return;
  const { menu, button } = openedMenu;
  openedMenu = null;
  menu.remove();
  button.setAttribute("aria-expanded", "false");
  if (returnFocus) button.focus();
}

function openMenu(button, items) {
  const wasOpen = openedMenu?.button === button;
  closeMenu(false);
  if (wasOpen) return;
  const menu = el("div", { className: "menu", role: "menu" },
    items.filter(Boolean).map(([label, action, tone]) => {
      const item = el("button", { type: "button", role: "menuitem", className: tone || "" }, label);
      item.addEventListener("click", () => {
        const keep = action(item);
        if (keep !== true) closeMenu();
      });
      return item;
    }));
  menu.addEventListener("keydown", (event) => {
    const entries = [...menu.querySelectorAll("button")];
    const index = entries.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      entries[(index + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length].focus();
    } else if (event.key === "Tab") {
      closeMenu(false);
    }
  });
  document.body.append(menu);
  const box = button.getBoundingClientRect();
  const below = box.bottom + 4;
  const top = below + menu.offsetHeight > window.innerHeight - 70 ? box.top - menu.offsetHeight - 4 : below;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.style.right = `${Math.max(8, document.documentElement.clientWidth - box.right)}px`;
  button.setAttribute("aria-expanded", "true");
  openedMenu = { menu, button };
  menu.querySelector("button")?.focus();
}

document.addEventListener("pointerdown", (event) => {
  if (openedMenu && !openedMenu.menu.contains(event.target) && event.target !== openedMenu.button) closeMenu(false);
});
document.querySelector(".shell").addEventListener("scroll", () => closeMenu(false), { passive: true });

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
    button.textContent = "Click again to delete";
    showToast("Click delete again to remove this run");
    setTimeout(() => {
      delete button.dataset.armed;
      button.textContent = "Delete";
    }, 3000);
    return true;
  }
  // Remember where the row was, so focus can go to the next run's "···".
  const row = document.querySelector(`li.run-row[data-id="${CSS.escape(session.id)}"] .more`)?.closest("li");
  const list = row?.parentElement;
  const index = list ? [...list.children].indexOf(row) : -1;
  deleteSession(session.id).then(async () => {
    // Deleting one of the compared pair falls back to the default pair.
    if (selected.includes(session.id)) selected = [];
    await loadSessions();
    renderAll();
    const rows = list?.isConnected ? [...list.querySelectorAll(".run-row .more")] : [];
    (rows[Math.min(index, rows.length - 1)] || moreToggle).focus();
    showToast("Run deleted");
  });
}

// ---------- Comparison ----------

function sourceLabel(audit) {
  if (audit.confirmedBy?.length) return `PSI + ${audit.confirmedBy.map((entry) => PacenoteSources.get(entry.tool).short).join(" + ")}`;
  return PacenoteSources.get(audit.source || "psi").short;
}

function trendClass(trend) {
  return trend === "better" ? "better" : trend === "worse" ? "worse" : "muted";
}

// ---------- Home view ----------

function renderHome() {
  const runs = homeRuns();
  const page = homePage();
  heroHost.textContent = page ? siteOf(homeUrl()) : tabSite || "This tab";
  renderSavedPages(runs.length > 0);
  // The URL field stays on screen so any page can be tested at any time.
  noAnalysis.hidden = Boolean(current);
  $("#run-intro").hidden = runs.length > 0;
  $("#run-url-label").hidden = runs.length === 0;
  compareSection.hidden = runs.length === 0;

  // Keep the selection on this page; default to its first and newest run.
  if (!moreView.hidden) {
    // Ticks under History are left alone while that view is open.
  } else {
    selected = selected.filter((id) => runs.some((session) => session.id === id));
    if (!selected.length) {
      // Default pair: the newest run that has an earlier run to compare
      // with (same tool on a device), and the first such earlier run; else
      // simply the first and newest run.
      let pair = runs.length >= 2 ? [runs[0].id, runs[runs.length - 1].id] : runs.map((run) => run.id);
      for (let index = runs.length - 1; index > 0; index -= 1) {
        const first = runs.slice(0, index).find((run) => formsOf(run, runs[index]).length);
        if (first) {
          pair = [first.id, runs[index].id];
          break;
        }
      }
      selected = pair;
    }
  }
  renderSelectionState();

  runsHeading.hidden = runs.length === 0;
  pageRunList.hidden = runs.length === 0;
  fillRuns(pageRunList, runs.slice().reverse());
  markTicks();
  if (!runs.length) {
    const score = current ? formScore(current, "mobile") : null;
    setHero(score === null ? "—" : String(score), current ? "Not saved yet" : sessions.length ? "No runs of this page yet" : "No runs yet");
    return;
  }

  const chosen = runs.filter((session) => selected.includes(session.id));
  if (chosen.length === 2) renderPair(...orderPair(chosen[0], chosen[1]), runs);
  else renderSingle(chosen[0] || runs[runs.length - 1], runs);
}

// Every saved page, newest first, so the runs are one click away on a tab
// that has none. Shown when the page in view has no runs, and while a page
// other than the tab's is open (then it is the way to another page).
function renderSavedPages(pageHasRuns) {
  const away = Boolean(pickedPage) && pickedPage !== (tabUrl ? pageOf(tabUrl) : "");
  const pages = new Map();
  for (const session of sessions) {
    const key = pageOf(session.testedUrl);
    if (!pages.has(key)) pages.set(key, []);
    pages.get(key).push(session);
  }
  const open = homePage();
  if (pageHasRuns) pages.delete(open);
  const show = pages.size > 0;
  savedHeading.querySelector("h2").textContent = pageHasRuns ? "Other pages" : "Saved pages";
  savedHeading.hidden = !show;
  savedPages.hidden = !show;
  if (!show) return;
  const count = [...pages.values()].reduce((sum, runs) => sum + runs.length, 0);
  savedCount.textContent = `${count} run${count === 1 ? "" : "s"}`;
  const tabPage = tabUrl ? pageOf(tabUrl) : "";
  const key = [...pages].map(([page, runs]) => `${page}:${runs.length}:${runs[0].id}`).join(",") + `|${open}|${away ? tabPage : ""}`;
  if (savedPages.dataset.key === key) return;
  savedPages.dataset.key = key;
  const back = away && tabPage && !pages.has(tabPage) ? el("button", { className: "page-row", type: "button" },
    el("span", { className: "run-main" },
      el("span", { className: "run-label" }, `This tab: ${tabSite}${pathOf(tabUrl) === "/" ? "" : pathOf(tabUrl)}`),
      el("span", { className: "run-date" }, "No runs yet"))) : null;
  back?.addEventListener("click", () => {
    pickedPage = "";
    selected = [];
    renderHome();
  });
  savedPages.replaceChildren(...(back ? [el("li", { className: "run-row page-item" }, back)] : []), ...[...pages].map(([page, runs]) => {
    const latest = runs[0];
    const button = el("button", { className: "page-row", type: "button", "aria-current": page === open ? "true" : "false" },
      el("span", { className: "run-main" },
        el("span", { className: "run-label" }, `${siteOf(latest.testedUrl)}${pathOf(latest.testedUrl) === "/" ? "" : pathOf(latest.testedUrl)}`),
        el("span", { className: "run-date" }, `${runs.length} run${runs.length === 1 ? "" : "s"} · last ${runTime(latest)}`)),
      el("span", { className: "run-figs" }, scoreFigure(latest, "mobile"), scoreFigure(latest, "desktop")));
    button.addEventListener("click", () => {
      pickedPage = page;
      selected = [];
      renderHome();
      homeView.scrollTo?.({ top: 0 });
      window.scrollTo({ top: 0 });
    });
    return el("li", { className: "run-row page-item" }, button);
  }));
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

function metricRow(name, title, values, change, tone) {
  return el("div", { className: "mrow", role: "listitem" },
    el("span", { className: "mrow-name", title }, name),
    el("span", { className: "mrow-values" }, values),
    change === null ? el("span") : el("span", { className: `mrow-change ${tone}` }, change));
}

function renderSingle(run, runs) {
  setForms(PacenoteCompare.formKeys(run));
  const score = formScore(run, form);
  setHero(score === null ? "—" : String(score), `${FORM_LABEL[form].toLowerCase()} performance, ${run.label || "Untitled run"}`);
  gauges.replaceChildren(gauge(run, form));
  gauges.dataset.count = "1";
  const now = combinedForm(run, form);
  const rows = orderedMetrics(now ? metricRows(now) : [], (metric) => metric.key);
  compareCard.replaceChildren(...rows.map((metric) =>
    metricRow(metric.name, metric.title, el("b", {}, metric.display), null)));
  summaryRow.hidden = true;
  singleHint.textContent = runs.length > 1
    ? "Tick a second run below to compare it with this one."
    : "Test this page again after your changes; a second run makes a comparison.";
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
  const forms = formsOf(before, after);
  setForms(forms.length ? forms : PacenoteCompare.formKeys(after));
  const was = formScore(before, form);
  const now = formScore(after, form);
  setHero(signedGain(was, now), `points on ${FORM_LABEL[form].toLowerCase()}, ${before.label || "Earlier run"} to ${after.label || "Later run"}`);
  gauges.dataset.count = "2";
  gauges.replaceChildren(gauge(before, form), el("span", { className: "gauge-arrow", "aria-hidden": "true" }, "→"), gauge(after, form));
  if (!forms.length) {
    compareCard.replaceChildren(el("p", { className: "hint pad-y" }, "These two runs share no tool on the same device, so there is nothing to compare."));
    reportButton.hidden = true;
    summaryRow.hidden = true;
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
      trendClass(metric.trend)
    )));

  summaryRow.hidden = false;
  summaryCounts.replaceChildren(
    el("span", {}, countText(diff.fixed.length, "fixed", "good")),
    el("span", {}, countText(diff.regressed.length, "new", "poor")),
    el("span", {}, countText(diff.remaining.length, "still open", "plain"))
  );
  issuesBox.replaceChildren(...issueDetails(before, after, wasForm, nowForm, diff));
}

// ---------- Details ----------
// Each group: a heading with its count, one sheet, rows like the metric
// rows. Long lists show three rows and "N more", which expands in place.

const DETAIL_ROWS = 3;

function detailGroup(title, rows, count = rows.length, limit = DETAIL_ROWS) {
  if (!rows.length) return [];
  const list = el("div", { className: "sheet detail-list", role: "list" }, rows.slice(0, limit));
  if (rows.length > limit) {
    const more = el("button", { type: "button", className: "more-rows" }, `${rows.length - DETAIL_ROWS} more`);
    more.addEventListener("click", () => {
      const first = rows[DETAIL_ROWS];
      more.replaceWith(...rows.slice(DETAIL_ROWS));
      if (!first.hasAttribute("tabindex")) first.tabIndex = -1;
      first.focus();
    });
    list.append(more);
  }
  return [el("div", { className: "title-row" }, el("h3", {}, title), el("span", {}, count === null ? "" : String(count))), list];
}

// "Est savings of 479 KiB" → "479 KiB": the group heading already says what it is.
function plainDisplay(text) {
  return String(text || "").replace(/^est(imated)? savings of\s*/i, "");
}

function auditRow(audit, end, tone = "muted") {
  return el("div", { className: "drow", role: "listitem", tabIndex: -1 },
    el("span", { className: "drow-name" }, audit.title,
      el("small", {}, [audit.categoryTitle, audit.source && audit.source !== "psi" || audit.confirmedBy?.length ? sourceLabel(audit) : ""].filter(Boolean).join(" · "))),
    el("span", { className: `drow-end ${tone}` }, end || ""));
}

function issueDetails(before, after, was, now, diff) {
  const titles = Object.fromEntries(diff.categories.map((category) => [category.key, category.title]));
  const withCategory = (audit) => ({ ...audit, categoryTitle: titles[audit.category] || CATEGORY_TITLE[audit.category] || audit.category });
  const valueRows = (list, delta) => orderedMetrics(list, (metric) => metric.key).map((metric) =>
    metricRow(METRIC_NAME[metric.key] || metric.key, metric.title,
      [metric.before.display || "–", " → ", el("b", {}, metric.after.display || "–")],
      metric.trend === "same" ? "same" : delta(metric), trendClass(metric.trend)));
  const scoreRows = diff.categories.map((category) =>
    metricRow(category.title, category.title,
      [String(category.before ?? "–"), " → ", el("b", {}, String(category.after ?? "–"))],
      !Number.isFinite(category.delta) ? "n/a" : category.delta === 0 ? "same" : signed(category.delta),
      category.delta > 0 ? "better" : category.delta < 0 ? "worse" : "muted"));
  return [
    detailGroup("Scores", scoreRows, null, Infinity),
    detailGroup("Fixed", diff.fixed.map(withCategory).map((audit) => auditRow(audit, plainDisplay(audit.display)))),
    detailGroup("New", diff.regressed.map(withCategory).map((audit) => auditRow(audit, plainDisplay(audit.display), "worse"))),
    detailGroup("Still open", diff.remaining.map(withCategory).map((audit) => auditRow(audit, plainDisplay(audit.display)))),
    detailGroup("No longer reported", diff.noLongerReported.map(withCategory).map((audit) => auditRow(audit, "not counted as fixed"))),
    before.field?.[form] && after.field?.[form]
      ? detailGroup("Real visitors", valueRows(diffExtra(before.field[form], after.field[form]), valueDelta), null)
      : [],
    Object.keys(now.extras).filter((tool) => was.extras[tool]).map((tool) =>
      detailGroup(`${PacenoteSources.get(tool).timingsTitle || "Timings"} (${PacenoteSources.get(tool).short})`,
        valueRows(diffExtra(was.extras[tool], now.extras[tool]), valueDelta), null))
  ].flat(Infinity);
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
      const button = el("button", { className: "mini", type: "button", title: tool.importLabel }, "Import JSON");
      button.addEventListener("click", () => {
        pendingTool = tool;
        toolFile.accept = tool.accept || "";
        toolFile.click();
      });
      return [button];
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

    // On an id clash the newer run wins. At the same time, the copy that
    // holds more wins: more tools, or a note where the other has none.
    const existing = new Map(sessions.map((session) => [session.id, session]));
    const holds = (session) => sourcesOf(session).length + (session.notes ? 0.5 : 0);
    let keptNewer = 0;
    let unchanged = 0;
    const fresh = incoming.filter((session) => {
      const mine = existing.get(session.id);
      if (!mine) return true;
      const theirs = PacenoteCompare.sessionTime(session);
      const ours = PacenoteCompare.sessionTime(mine);
      if (theirs > ours) return true;
      if (theirs < ours) {
        keptNewer += 1;
        return false;
      }
      if (holds(session) > holds(mine)) return true;
      unchanged += 1;
      return false;
    });
    await Promise.all(fresh.map(saveSession));
    await loadSessions();
    renderAll();
    const parts = [`Imported ${fresh.length} run${fresh.length === 1 ? "" : "s"}`];
    if (keptNewer) parts.push(`kept your newer copy of ${keptNewer} run${keptNewer === 1 ? "" : "s"}`);
    if (unchanged) parts.push(`${unchanged} already up to date`);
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
  if (!detailsView.hidden) showHome();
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

$("#backup-alert-export").addEventListener("click", () => $("#export").click());
