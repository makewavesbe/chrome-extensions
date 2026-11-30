const $ = (selector) => document.querySelector(selector);
const hero = $("#hero");
const heroHost = $("#hero-host");
const heroScore = $("#hero-score");
const heroRuns = $("#hero-runs");
const runBars = $("#run-bars");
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
const compareDetail = $("#compare-detail");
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
const MAX_HERO_BARS = 24;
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
}

// ---------- Hero ----------
// The site in view: the page a pending result tested, else the active tab,
// else the site picked under History.
function heroSite() {
  if (current?.testedUrl) return siteOf(current.testedUrl);
  return tabSite || site || "";
}

function mobileScore(session) {
  const score = session?.forms?.mobile?.categories?.performance?.score;
  return Number.isFinite(score) ? score : null;
}

function renderHero() {
  const key = heroSite();
  heroHost.textContent = key || "Current tab";
  const runs = key ? sessionsForSite(key) : [];
  const newest = runs[0];
  const score = mobileScore(newest);
  heroScore.textContent = score === null ? "—" : String(score);
  heroRuns.textContent = runs.length
    ? `${runs.length} run${runs.length === 1 ? "" : "s"} saved for ${key}`
    : "No runs yet";

  // One bar per saved run, oldest left, height = its mobile performance score.
  const shown = runs.slice(0, MAX_HERO_BARS).reverse();
  runBars.replaceChildren(
    ...shown.map((session, index) => {
      const value = mobileScore(session);
      return el("span", {
        className: "run-bar",
        dataset: { newest: String(index === shown.length - 1), empty: String(value === null) },
        style: `height: ${value === null ? 2 : Math.max(2, value * 0.2)}px`
      });
    })
  );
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
  tabSite = /^https?:\/\//.test(tab?.url || "") && !isAnalysisUrl(tab.url) ? siteOf(tab.url) : "";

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
  renderHero();
  if (!current) {
    currentCard.hidden = true;
    noAnalysis.hidden = false;
    if (result?.reason === "not-ready") {
      currentDetail.textContent = "Results aren’t ready yet — this updates when they are";
      setStatus("busy", "Waiting");
      scheduleRefresh(3000);
    } else if (result?.reason === "blocked") {
      currentDetail.textContent = "Chrome blocked access to this tab";
      setStatus("issue", "Blocked");
    } else {
      currentDetail.textContent = "";
      setStatus("empty", "Idle");
    }
    renderJob();
    return;
  }

  noAnalysis.hidden = true;
  currentCard.hidden = false;
  const saved = psiSessionFor(current.analysisId);
  currentDetail.textContent = saved ? "Already in your history" : current.via === "api" ? "Test finished · save it to your history" : "Ready to save";
  setStatus(saved ? "ok" : "busy", saved ? "Saved" : "Unsaved");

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
    setStatus("busy", "Testing");
  } else if (job?.state === "error") {
    runStatus.textContent = job.error;
  }
}

runForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  let url;
  try {
    url = new URL(runUrl.value.trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    showToast("Enter a full address, starting with https://");
    runUrl.focus();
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
});

$("#discard").addEventListener("click", async () => {
  await chrome.storage.local.remove(KEYS.pending);
  current = null;
  renderCurrent();
});

// ---------- Settings ----------

function openSettings(open = true) {
  settingsSection.hidden = !open;
  settingsButton.setAttribute("aria-expanded", String(open));
  if (open) {
    apiKeyInput.value = apiKey;
    settingsSection.scrollIntoView({ block: "nearest", behavior: "smooth" });
    apiKeyInput.focus();
  }
}

settingsButton.addEventListener("click", () => openSettings(settingsSection.hidden));
$("#save-key").addEventListener("click", async () => {
  apiKey = apiKeyInput.value.trim();
  await chrome.storage.local.set({ [KEYS.apiKey]: apiKey });
  showToast(apiKey ? "Key saved" : "Key removed");
  openSettings(false);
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
    backupNote.textContent = `Automatic backup failed ${formatDate(info.failedAt || info.at)} (${info.error}). Use Export (↓) to keep a copy.` +
      (info.file && info.at ? ` Last good backup: ${formatDate(info.at)}.` : "");
    return;
  }
  backupNote.textContent = `Backed up automatically to Downloads/${info.file} · ${formatDate(info.at)}` +
    (info.screenshotsLeftOut ? " · without page screenshots (too large for an automatic file); Export keeps them." : "");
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
    ? `${rows.length} run${rows.length === 1 ? "" : "s"} · tick two of one page to compare`
    : "tick two to compare";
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
  renderCompare();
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

function renderCompare() {
  const chosen = sessions.filter((session) => selected.includes(session.id));
  reportButton.disabled = chosen.length === 0;
  reportButton.textContent = chosen.length === 2 ? "Create PDF comparison" : "Create PDF report";

  if (chosen.length !== 2) {
    compareSection.hidden = true;
    return;
  }
  const [before, after] = orderPair(chosen[0], chosen[1]);
  if (pageOf(before.testedUrl) !== pageOf(after.testedUrl)) {
    // "/" and "/pricing" are different pages; a diff between them means nothing.
    reportButton.disabled = true;
    compareSection.hidden = false;
    compareDetail.textContent = "different pages";
    formTabs.forEach((tab) => {
      tab.hidden = true;
    });
    compareCard.replaceChildren(
      el("p", { className: "empty warn-note" },
        el("strong", {}, "These runs tested different pages"),
        el("span", {}, `${pathOf(before.testedUrl)} and ${pathOf(after.testedUrl)} cannot be compared. Tick two runs of the same page.`))
    );
    return;
  }
  const forms = formsOf(before, after);
  if (!forms.length) {
    compareSection.hidden = true;
    return;
  }
  if (!forms.includes(form)) form = forms[0];
  compareSection.hidden = false;
  compareDetail.textContent = `${before.label || "Earlier run"} → ${after.label || "Later run"}`;

  formTabs.forEach((tab) => {
    tab.hidden = !forms.includes(tab.dataset.form);
    tab.setAttribute("aria-pressed", String(tab.dataset.form === form));
  });

  const was = combinedForm(before, form);
  const now = combinedForm(after, form);
  const diff = diffForm(was, now);
  const titles = Object.fromEntries(diff.categories.map((category) => [category.key, category.title]));
  const withCategory = (audit) => ({ ...audit, categoryTitle: titles[audit.category] || CATEGORY_TITLE[audit.category] || audit.category });
  const extraTables = Object.keys(now.extras)
    .filter((tool) => was.extras[tool])
    .map((tool) => deltaTable(
      `${PacenoteSources.get(tool).timingsTitle || "Timings"} (${PacenoteSources.get(tool).short})`,
      diffExtra(was.extras[tool], now.extras[tool]).map((metric) =>
        el(
          "div",
          { className: "delta-row" },
          el("span", { title: metric.title }, metric.key),
          el("span", { className: "was" }, metric.before.display),
          el("span", { className: "now", dataset: { rating: rating(metric.after.score) }, style: "color: var(--rating)" }, metric.after.display),
          deltaChip(valueDelta(metric), metric.trend)
        )
      )
    ));

  compareCard.replaceChildren(...[
    deltaTable(
      "Scores",
      diff.categories.map((category) =>
        el(
          "div",
          { className: "delta-row" },
          el("span", {}, category.title),
          el("span", { className: "was" }, String(category.before ?? "–")),
          el("span", { className: "now", dataset: { rating: rating(category.after) }, style: "color: var(--rating)" }, String(category.after ?? "–")),
          deltaChip(signed(category.delta), category.delta > 0 ? "better" : category.delta < 0 ? "worse" : "same")
        )
      )
    ),
    deltaTable(
      "Lab metrics (PSI)",
      diff.metrics.map((metric) =>
        el(
          "div",
          { className: "delta-row" },
          el("span", { title: metric.title }, metric.acronym),
          el("span", { className: "was" }, metric.before.display),
          el("span", { className: "now", dataset: { rating: rating(metric.after.score) }, style: "color: var(--rating)" }, metric.after.display),
          deltaChip(metricDelta(metric), metric.trend)
        )
      )
    ),
    before.field?.[form] && after.field?.[form]
      ? deltaTable(
        "Real visitors (Chrome UX Report)",
        diffExtra(before.field[form], after.field[form]).map((metric) =>
          el(
            "div",
            { className: "delta-row" },
            el("span", { title: metric.title }, metric.key),
            el("span", { className: "was" }, metric.before.display),
            el("span", { className: "now", dataset: { rating: rating(metric.after.score) }, style: "color: var(--rating)" }, metric.after.display),
            deltaChip(valueDelta(metric), metric.trend)
          )
        )
      )
      : null,
    extraTables,
    issueGroup("Fixed", "good", diff.fixed.map(withCategory), (audit) => (audit.display ? `was ${audit.display}` : ""), true),
    diff.noLongerReported.length
      ? issueGroup("No longer reported", "none", diff.noLongerReported.map(withCategory), (audit) => `not counted as fixed · ${audit.reason}`)
      : null,
    issueGroup("New issues", "poor", diff.regressed.map(withCategory), (audit) => audit.display || ""),
    issueGroup("Still open", "average", diff.remaining.map(withCategory), (audit) => audit.display || "")
  ].flat().filter(Boolean));
}

formTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    form = tab.dataset.form;
    renderCompare();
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
  renderCompare();
  renderPending(false);
  if (current) renderCurrent({ ok: true });
  else renderHero();
}

saveButton.addEventListener("click", saveCurrent);
$("#open-psi").addEventListener("click", () => chrome.tabs.create({ url: PSI_HOST }));
siteSelect.addEventListener("change", () => {
  site = siteSelect.value;
  selected = [];
  renderHistory();
  renderCompare();
});

chrome.tabs.onActivated.addListener(() => scheduleRefresh());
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
