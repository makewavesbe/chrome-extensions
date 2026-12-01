(() => {
  const {
    CATEGORY_ORDER,
    detectTechnologies
  } = globalThis.StackprintEngine;

  const elements = {
    categoryBar: document.querySelector("#category-bar"),
    copyReport: document.querySelector("#copy-report"),
    pageHost: document.querySelector("#page-host"),
    refresh: document.querySelector("#refresh"),
    results: document.querySelector("#results"),
    scanDetail: document.querySelector("#scan-detail"),
    scanState: document.querySelector("#scan-state"),
    scanVerdict: document.querySelector("#scan-verdict"),
    search: document.querySelector("#technology-search"),
    technologyCount: document.querySelector("#technology-count"),
    technologyWord: document.querySelector("#technology-word"),
    toast: document.querySelector("#toast")
  };

  const state = {
    currentOriginPattern: "",
    currentTab: null,
    detections: [],
    expanded: new Set(),
    openId: "",
    isScanning: false,
    needsPermission: false,
    pendingScan: false,
    query: "",
    report: null,
    temporaryOrigin: ""
  };

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function unique(values) {
    return [...new Set(values.filter(Boolean))];
  }

  function mergeContext(domContext, runtimeContext) {
    const merged = {};
    const sources = unique([
      ...Object.keys(domContext || {}),
      ...Object.keys(runtimeContext || {})
    ]);
    for (const source of sources) {
      merged[source] = unique([
        ...(Array.isArray(domContext?.[source]) ? domContext[source] : []),
        ...(Array.isArray(runtimeContext?.[source]) ? runtimeContext[source] : [])
      ]);
    }
    return merged;
  }

  function hostname(value) {
    try {
      return new URL(value).hostname.replace(/^www\./, "") || "Current tab";
    } catch {
      return value || "Current tab";
    }
  }

  function originPattern(value) {
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return "";
      return `${url.origin}/*`;
    } catch {
      return "";
    }
  }

  function protectedProtocol(value) {
    try {
      return !["http:", "https:"].includes(new URL(value).protocol);
    } catch {
      return true;
    }
  }

  // ---------- Temporary site access bookkeeping ----------
  // The background releases a borrowed origin if this page goes away before
  // its own `finally` runs (popup or panel closed mid-scan).
  let accessPort = null;

  function reportTemporaryOrigin() {
    try {
      if (!accessPort) {
        accessPort = chrome.runtime.connect({ name: "stackprint-page" });
        accessPort.onDisconnect.addListener(() => {
          accessPort = null;
          // A restarted service worker forgot the origin; tell it again.
          if (state.temporaryOrigin) setTimeout(reportTemporaryOrigin, 500);
        });
      }
      accessPort.postMessage({
        type: "stackprint-temporary-origin",
        origin: state.temporaryOrigin
      });
    } catch {
      accessPort = null;
    }
  }

  // ---------- Hero ----------

  function setStatus(verdict, detail, mode) {
    elements.scanVerdict.textContent = verdict;
    elements.scanDetail.textContent = detail ? ` · ${detail}` : "";
    elements.scanState.dataset.state = mode;
  }

  function setCount(count) {
    elements.technologyCount.textContent = count === null ? "—" : String(count);
    elements.technologyWord.textContent = count === 1 ? "technology" : "technologies";
  }

  function categoryCounts() {
    const counts = new Map();
    for (const { category } of state.detections) {
      counts.set(category, (counts.get(category) || 0) + 1);
    }
    const ordered = [
      ...CATEGORY_ORDER.filter((category) => counts.has(category)),
      ...[...counts.keys()].filter((category) => !CATEGORY_ORDER.includes(category))
    ];
    return ordered.map((category) => [category, counts.get(category)]);
  }

  // One cell per detected technology, a wider gap between categories.
  function renderCategoryBar() {
    const bar = elements.categoryBar;
    bar.replaceChildren();
    for (const [category, count] of categoryCounts()) {
      const group = document.createElement("span");
      group.className = "tech-group";
      group.dataset.category = category;
      for (let index = 0; index < count; index += 1) {
        const cell = document.createElement("span");
        cell.className = "tech-cell";
        group.append(cell);
      }
      bar.append(group);
    }
  }

  function setScanning(scanning) {
    state.isScanning = scanning;
    elements.refresh.disabled = scanning;
    if (scanning) {
      setStatus("Scanning", "", "scanning");
      showLine("Reading this page and matching local signatures…");
    }
  }

  function setPrimary(label) {
    elements.refresh.querySelector("span").textContent = label;
    // Anything other than a rescan is the one thing to do: draw it as such.
    elements.refresh.dataset.call = String(label !== "Rescan");
  }

  // The report uses the sheet's words: strong, likely, possible.
  function confidenceLabel(confidence) {
    return confidenceWord(confidence) || "strong";
  }

  function fontDetections(fontFamilies) {
    return unique(fontFamilies || [])
      .filter((family) => !/^(?:serif|sans-serif|monospace|system-ui)$/i.test(family))
      .slice(0, 16)
      .map((family) => ({
        id: `font-family-${family.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}`,
        name: family,
        category: "Fonts",
        summary: "Loaded font family",
        confidence: 100,
        evidence: [{
          label: "FontFaceSet",
          value: "Available in this document"
        }]
      }));
  }

  function filteredDetections() {
    const query = state.query.toLocaleLowerCase();
    return state.detections.filter((technology) => {
      if (!query) return true;
      const haystack = [
        technology.name,
        technology.category,
        technology.summary,
        ...technology.evidence.flatMap(({ label, value }) => [label, value])
      ].join(" ").toLocaleLowerCase();
      return haystack.includes(query);
    });
  }

  // ---------- The sheet: every category, what was found in it ----------

  const CATEGORY_LABELS = { Framework: "Frameworks" };
  const SHOWN_PER_CATEGORY = Infinity; // every name is shown; the +N fold only applies if a cap is set

  function line(text) {
    const paragraph = document.createElement("p");
    paragraph.className = "line";
    paragraph.textContent = text;
    return paragraph;
  }

  function showLine(text) {
    state.openId = "";
    elements.results.replaceChildren(line(text));
  }

  // Only a match that is not strong says how sure it is.
  function confidenceWord(confidence) {
    if (confidence >= 90) return "";
    if (confidence >= 75) return "likely";
    return "possible";
  }

  function evidenceId(technology) {
    return `evidence-${technology.id.replace(/[^a-z0-9-]/gi, "-")}`;
  }

  function nameButton(technology) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tech-name";
    button.dataset.id = technology.id;
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", evidenceId(technology));
    button.append(technology.name);
    const word = confidenceWord(technology.confidence);
    if (word) {
      const note = document.createElement("span");
      note.className = "tech-confidence";
      note.textContent = ` ${word}`;
      note.title = `Signature confidence: ${technology.confidence}%`;
      button.append(note);
    }
    return button;
  }

  // Each name keeps its comma, so a line never starts with one.
  function appendNames(cell, technologies, startWithComma) {
    const items = cell.querySelectorAll(".tech-item");
    if (startWithComma && items.length) items[items.length - 1].append(",");
    technologies.forEach((technology, index) => {
      if (cell.childNodes.length) cell.append(" ");
      const item = document.createElement("span");
      item.className = "tech-item";
      item.append(nameButton(technology));
      if (index < technologies.length - 1) item.append(",");
      cell.append(item);
    });
  }

  // "HubSpot asset" under HubSpot reads as "Asset".
  function evidenceLabel(label, name) {
    if (label.toLowerCase().startsWith(`${name.toLowerCase()} `)) {
      const rest = label.slice(name.length + 1);
      return rest.charAt(0).toUpperCase() + rest.slice(1);
    }
    return label;
  }

  function buildEvidence(technology) {
    const block = document.createElement("dd");
    block.className = "tech-evidence";
    block.id = evidenceId(technology);
    block.dataset.id = technology.id;
    block.setAttribute("aria-label", `Evidence for ${technology.name}`);

    const list = document.createElement("dl");
    list.className = "tech-evidence-list";
    const add = (label, value, mono) => {
      const term = document.createElement("dt");
      term.textContent = label;
      const detail = document.createElement("dd");
      if (mono) detail.className = "mono";
      detail.textContent = value;
      list.append(term, detail);
    };
    add("What", technology.summary, false);
    const word = confidenceWord(technology.confidence);
    add("Match", `${word || "strong"} · ${technology.confidence}%`, false);
    for (const { label, value } of technology.evidence) {
      add(evidenceLabel(label, technology.name), value, true);
    }
    block.append(list);
    return block;
  }

  function closeButton(technology) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "mini tech-close";
    close.textContent = "Close";
    close.setAttribute("aria-label", `Close evidence for ${technology.name}`);
    return close;
  }

  function findTechnology(id) {
    return state.detections.find((technology) => technology.id === id);
  }

  // One evidence block open at a time, directly under its category row.
  function setOpen(id, { focusName = false } = {}) {
    const sheet = elements.results.querySelector(".tech-sheet");
    if (!sheet) return;
    sheet.querySelector(".tech-evidence")?.remove();
    sheet.querySelector(".tech-close")?.remove();
    for (const button of sheet.querySelectorAll(".tech-name[aria-expanded='true']")) {
      button.setAttribute("aria-expanded", "false");
    }
    const previous = state.openId;
    state.openId = id;
    if (!id) {
      if (focusName && previous) {
        sheet.querySelector(`.tech-name[data-id="${CSS.escape(previous)}"]`)?.focus();
      }
      return;
    }
    const technology = findTechnology(id);
    const button = sheet.querySelector(`.tech-name[data-id="${CSS.escape(id)}"]`);
    if (!technology || !button) {
      state.openId = "";
      return;
    }
    button.setAttribute("aria-expanded", "true");
    const row = button.closest("dd");
    row.prepend(closeButton(technology));
    row.after(buildEvidence(technology));
  }

  function renderResults() {
    if (!state.report) return;
    const filtered = filteredDetections();
    const filtering = Boolean(state.query);
    const known = [
      ...CATEGORY_ORDER,
      ...unique(state.detections.map(({ category }) => category))
        .filter((category) => !CATEGORY_ORDER.includes(category))
    ];

    if (filtering && !filtered.length) {
      showLine("No technology on this page matches the filter.");
      return;
    }

    const sheet = document.createElement("dl");
    sheet.className = "sheet kv tech-sheet";
    for (const category of known) {
      const technologies = filtered.filter((technology) => technology.category === category);
      const term = document.createElement("dt");
      term.textContent = CATEGORY_LABELS[category] || category;
      const cell = document.createElement("dd");
      cell.dataset.category = category;
      if (!technologies.length) {
        cell.className = "muted";
        cell.textContent = filtering ? "no match" : "none found";
      } else {
        const showAll = state.expanded.has(category) || filtering;
        const shown = showAll ? technologies : technologies.slice(0, SHOWN_PER_CATEGORY);
        appendNames(cell, shown, false);
        const rest = technologies.length - shown.length;
        if (rest > 0) {
          cell.append(" ");
          const more = document.createElement("button");
          more.type = "button";
          more.className = "mini tech-more";
          more.dataset.category = category;
          more.textContent = `+${rest}`;
          more.setAttribute("aria-label", `Show ${rest} more in ${category}`);
          cell.append(more);
        }
      }
      sheet.append(term, cell);
    }
    elements.results.replaceChildren(sheet);
    // Keep the open evidence across a filter change when its name is shown.
    if (state.openId) setOpen(state.openId);
  }

  // Reveals the rest of a category in place; focus moves to the first new name.
  function revealMore(button) {
    const category = button.dataset.category;
    state.expanded.add(category);
    const cell = button.closest("dd");
    const technologies = filteredDetections()
      .filter((technology) => technology.category === category);
    const already = cell.querySelectorAll(".tech-name").length;
    if (button.previousSibling?.nodeType === Node.TEXT_NODE) button.previousSibling.remove();
    button.remove();
    const firstNew = technologies[already];
    appendNames(cell, technologies.slice(already), true);
    if (firstNew) {
      cell.querySelector(`.tech-name[data-id="${CSS.escape(firstNew.id)}"]`)?.focus();
    }
  }

  function renderReport(report) {
    state.report = report;
    state.detections = report.detections;
    state.expanded = new Set();
    state.openId = "";
    const categories = new Set(
      state.detections.map(({ category }) => category)
    );
    elements.pageHost.textContent = hostname(report.url);
    elements.pageHost.title = report.url;
    setCount(state.detections.length);
    elements.copyReport.disabled = false;
    elements.search.disabled = false;
    setPrimary("Rescan");
    setStatus(
      state.detections.length
        ? `in ${categories.size} ${categories.size === 1 ? "category" : "categories"}`
        : "No matches",
      `${report.elapsedMs} ms`,
      state.detections.length ? "ready" : "empty"
    );
    renderCategoryBar();
    renderResults();
  }

  function clearReport() {
    state.report = null;
    state.detections = [];
    setCount(null);
    elements.copyReport.disabled = true;
    elements.search.disabled = true;
    renderCategoryBar();
  }

  function renderAccessRequired(tab) {
    clearReport();
    state.needsPermission = true;
    elements.pageHost.textContent = hostname(tab.url);
    setStatus("Permission needed", "", "permission");
    setPrimary("Allow and scan");
    showLine(
      `Stackprint needs your OK to read ${hostname(tab.url)}. It borrows access to this one site for this scan and releases it right after.`
    );
  }

  function renderNeedsIcon() {
    clearReport();
    state.needsPermission = false;
    elements.pageHost.textContent = "Current tab";
    elements.pageHost.title = "";
    setStatus("Click the icon to scan", "", "permission");
    showLine("Stackprint cannot see this tab yet. Click the Stackprint icon in the toolbar to scan it.");
  }

  function renderProtected(tab) {
    clearReport();
    state.needsPermission = false;
    elements.pageHost.textContent = hostname(tab?.url || "");
    setStatus("Protected by Chrome", "", "protected");
    showLine("Chrome does not let extensions read browser pages, the Web Store or some built-in documents.");
  }

  function renderFailure(heading, message) {
    clearReport();
    setStatus("Scan failed", "", "error");
    showLine(`${heading}: ${message}`);
  }

  function looksLikeAccessError(error) {
    return /cannot access|cannot be scripted|missing host permission|extensions gallery|not allowed/i.test(
      String(error?.message || error)
    );
  }

  async function activeTab() {
    const tabs = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });
    return tabs[0] || null;
  }

  async function executeScan(tab) {
    const startedAt = performance.now();
    const [domResults, runtimeResults] = await Promise.all([
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "ISOLATED",
        func: collectStackprintDomSnapshot
      }),
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        func: collectStackprintRuntimeSnapshot
      })
    ]);

    const dom = domResults[0]?.result;
    const runtime = runtimeResults[0]?.result;
    if (!dom?.context || !runtime) {
      throw new Error("The page returned an incomplete scan.");
    }

    const context = mergeContext(dom.context, runtime);
    const detections = [
      ...detectTechnologies(context),
      ...fontDetections(context.fontFamilies)
    ];
    const seen = new Set();
    const deduplicated = detections.filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

    return {
      tabId: tab.id,
      url: dom.url || tab.url,
      title: dom.title || tab.title,
      detections: deduplicated,
      elapsedMs: Math.max(1, Math.round(performance.now() - startedAt))
    };
  }

  // A result only counts while its tab is still the one in front.
  async function stillActive(tabId) {
    const tab = await activeTab().catch(() => null);
    return tab?.id === tabId;
  }

  async function scan() {
    // A request that arrives mid-scan (a tab switch) runs once this one ends.
    if (state.isScanning) {
      state.pendingScan = true;
      return;
    }
    state.pendingScan = false;
    const nextTab = await activeTab();
    state.currentTab = nextTab;
    state.currentOriginPattern = originPattern(nextTab?.url);
    state.needsPermission = false;
    setPrimary("Rescan");

    // Without activeTab or site access Chrome hides the tab's URL: that is a
    // tab Stackprint may not read yet, not a protected browser page.
    if (nextTab && Number.isInteger(nextTab.id) && !nextTab.url) {
      renderNeedsIcon();
      return;
    }

    if (
      !nextTab ||
      !Number.isInteger(nextTab.id) ||
      protectedProtocol(nextTab.url)
    ) {
      renderProtected(nextTab);
      return;
    }

    setScanning(true);
    elements.pageHost.textContent = hostname(nextTab.url);

    try {
      const report = await executeScan(nextTab);
      if (await stillActive(nextTab.id)) renderReport(report);
      else state.pendingScan = true;
    } catch (error) {
      if (!(await stillActive(nextTab.id))) {
        state.pendingScan = true;
      } else if (looksLikeAccessError(error)) {
        renderAccessRequired(nextTab);
      } else {
        renderFailure(
          "Could not inspect this page",
          error?.message || "The page stopped responding."
        );
      }
    } finally {
      setScanning(false);
      if (state.pendingScan) void scan();
    }
  }

  function requestTemporaryAccess() {
    if (
      !state.needsPermission ||
      !state.currentOriginPattern ||
      !state.currentTab
    ) {
      void scan();
      return;
    }

    const requestedOrigin = state.currentOriginPattern;
    const tab = state.currentTab;
    // Recorded before the prompt opens: if this page dies while Chrome's
    // prompt is up and the user then allows, background.js still releases it.
    state.temporaryOrigin = requestedOrigin;
    reportTemporaryOrigin();
    // Must stay directly in the click handler (user gesture).
    const request = chrome.permissions.request({
      origins: [requestedOrigin]
    });

    setScanning(true);
    let accessGranted = false;
    request.then(async (granted) => {
      if (!granted) {
        state.temporaryOrigin = "";
        reportTemporaryOrigin();
        renderAccessRequired(tab);
        setStatus("Access not granted", "nothing was scanned", "permission");
        return;
      }

      accessGranted = true;
      const report = await executeScan(tab);
      if (await stillActive(tab.id)) renderReport(report);
      else state.pendingScan = true;
    }).catch((error) => {
      // Access can be granted and the scan itself still fail; say which.
      renderFailure(
        accessGranted ? "Could not scan this page" : "Could not request access",
        error?.message ||
          (accessGranted ? "The page returned an incomplete scan." : "Chrome rejected the request.")
      );
    }).finally(async () => {
      if (state.temporaryOrigin === requestedOrigin) {
        state.temporaryOrigin = "";
        await chrome.permissions.remove({
          origins: [requestedOrigin]
        }).catch(() => {});
        reportTemporaryOrigin();
      }
      setScanning(false);
      if (state.pendingScan) void scan();
    });
  }

  function reportText() {
    if (!state.report) return "";
    const lines = [
      `Stackprint report — ${state.report.title || hostname(state.report.url)}`,
      state.report.url,
      `${state.report.detections.length} technologies detected`,
      ""
    ];
    for (const technology of state.report.detections) {
      lines.push(
        `${technology.category} · ${technology.name} · ${confidenceLabel(technology.confidence)} match`
      );
      for (const evidence of technology.evidence) {
        lines.push(`  ${evidence.label}: ${evidence.value}`);
      }
    }
    lines.push("", "Scanned locally by Stackprint. No page data was uploaded.");
    return lines.join("\n");
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("is-open");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      elements.toast.classList.remove("is-open");
    }, 1800);
  }

  elements.refresh.addEventListener("click", () => {
    if (state.needsPermission) {
      requestTemporaryAccess();
    } else {
      void scan();
    }
  });

  elements.copyReport.addEventListener("click", async () => {
    const text = reportText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Report copied");
    } catch {
      showToast("Chrome blocked the copy · click the panel and try again");
    }
  });

  elements.search.addEventListener("input", () => {
    state.query = elements.search.value.trim();
    renderResults();
  });

  elements.results.addEventListener("click", (event) => {
    const more = event.target.closest(".tech-more");
    if (more) {
      revealMore(more);
      return;
    }
    if (event.target.closest(".tech-close")) {
      setOpen("", { focusName: true });
      return;
    }
    const name = event.target.closest(".tech-name");
    if (!name) return;
    setOpen(state.openId === name.dataset.id ? "" : name.dataset.id);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.openId) {
      event.preventDefault();
      setOpen("", { focusName: true });
      return;
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "k" &&
      !elements.search.disabled
    ) {
      event.preventDefault();
      elements.search.focus();
      elements.search.select();
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (
      message?.type === "sidepanel-action-invoked" ||
      message?.type === "stackprint-refresh" ||
      message?.type === "stackprint-page-changed"
    ) {
      void scan();
    }
  });

  void scan();
})();
