(() => {
  const {
    CATEGORY_ORDER,
    detectTechnologies
  } = globalThis.StackprintEngine;

  const elements = {
    categoryBar: document.querySelector("#category-bar"),
    categoryFilter: document.querySelector("#category-filter"),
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
    activeCategory: "All",
    currentOriginPattern: "",
    currentTab: null,
    detections: [],
    filterKey: "",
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

  function markFittingLabels() {
    for (const segment of elements.categoryBar.children) {
      const label = segment.firstElementChild;
      segment.dataset.fits = String(label.scrollWidth + 4 <= segment.clientWidth);
    }
  }

  function renderCategoryBar() {
    const bar = elements.categoryBar;
    bar.replaceChildren();
    for (const [category, count] of categoryCounts()) {
      const segment = document.createElement("span");
      segment.className = "category-segment";
      segment.dataset.category = category;
      segment.style.flex = `${count} 1 0`;
      const label = document.createElement("span");
      label.textContent = String(count);
      segment.append(label);
      bar.append(segment);
    }
    updateCategoryBarActive();
    requestAnimationFrame(markFittingLabels);
  }

  function updateCategoryBarActive() {
    for (const segment of elements.categoryBar.children) {
      segment.dataset.active = String(
        state.activeCategory === "All" ||
          segment.dataset.category === state.activeCategory
      );
    }
  }

  function setScanning(scanning) {
    state.isScanning = scanning;
    elements.refresh.disabled = scanning;
    if (scanning) {
      setStatus("Scanning", "", "scanning");
      elements.results.innerHTML = `
        <div class="card empty">
          <strong>Reading this page</strong>
          <span>Matching local technology signatures…</span>
        </div>
      `;
    }
  }

  function setPrimary(label) {
    elements.refresh.textContent = label;
  }

  function confidenceLabel(confidence) {
    if (confidence >= 90) return "Strong";
    if (confidence >= 75) return "Good";
    return "Likely";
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
      if (
        state.activeCategory !== "All" &&
        technology.category !== state.activeCategory
      ) {
        return false;
      }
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

  // Buttons are only rebuilt when the categories themselves change (a new
  // scan); a click just moves aria-pressed, so keyboard focus stays put.
  function renderFilters() {
    const counts = categoryCounts();
    const categories = ["All", ...counts.map(([category]) => category)];
    if (!categories.includes(state.activeCategory)) {
      state.activeCategory = "All";
    }

    const key = JSON.stringify(counts);
    if (key !== state.filterKey) {
      state.filterKey = key;
      elements.categoryFilter.replaceChildren();
      for (const category of categories) {
        const count = category === "All"
          ? state.detections.length
          : counts.find(([name]) => name === category)[1];
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.category = category;
        button.append(category);
        const number = document.createElement("span");
        number.textContent = String(count);
        button.append(number);
        elements.categoryFilter.append(button);
      }
    }
    elements.categoryFilter.hidden = state.detections.length === 0;
    updatePressed();
  }

  function updatePressed() {
    for (const button of elements.categoryFilter.children) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.category === state.activeCategory)
      );
    }
    updateCategoryBarActive();
  }

  function renderTechnology(technology) {
    const evidence = technology.evidence.map(({ label, value }) => `
      <li>
        <span>${escapeHtml(label)}</span>
        <code>${escapeHtml(value)}</code>
      </li>
    `).join("");

    return `
      <details class="technology">
        <summary class="row">
          <span class="row-main">
            <span class="row-title">${escapeHtml(technology.name)}</span>
            <span class="row-sub">${escapeHtml(technology.summary)}</span>
          </span>
          <span class="row-end" title="Signature confidence: ${technology.confidence}%">
            ${confidenceLabel(technology.confidence)}
            <svg class="chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="m4.5 2.5 3.5 3.5-3.5 3.5"/></svg>
          </span>
        </summary>
        <div class="evidence">
          <p>Why Stackprint detected it</p>
          <ul>${evidence}</ul>
        </div>
      </details>
    `;
  }

  function emptyCard(title, message) {
    return `
      <div class="card empty">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(message)}</span>
      </div>
    `;
  }

  function renderResults() {
    const filtered = filteredDetections();
    if (!filtered.length) {
      elements.results.innerHTML = state.detections.length
        ? emptyCard("Nothing matches", "No detected technology matches this filter.")
        : emptyCard("No matches yet", "No supported technology signatures were found on this page.");
      return;
    }

    const groups = categoryCounts()
      .map(([category]) => ({
        category,
        technologies: filtered.filter(
          (technology) => technology.category === category
        )
      }))
      .filter(({ technologies }) => technologies.length);

    elements.results.innerHTML = groups.map(({ category, technologies }) => {
      const id = `group-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      return `
        <h2 class="label" id="${id}">${escapeHtml(category)} · ${technologies.length}</h2>
        <section class="card" aria-labelledby="${id}">
          ${technologies.map(renderTechnology).join("")}
        </section>
      `;
    }).join("");
  }

  function renderReport(report) {
    state.report = report;
    state.detections = report.detections;
    const categories = new Set(
      state.detections.map(({ category }) => category)
    );
    elements.pageHost.textContent = hostname(report.url);
    elements.pageHost.title = report.url;
    setCount(state.detections.length);
    elements.copyReport.disabled = false;
    elements.search.disabled = false;
    setPrimary("Scan again");
    setStatus(
      state.detections.length
        ? `in ${categories.size} ${categories.size === 1 ? "category" : "categories"}`
        : "No matches",
      `${report.elapsedMs} ms`,
      state.detections.length ? "ready" : "empty"
    );
    renderFilters();
    renderCategoryBar();
    renderResults();
  }

  function clearReport() {
    state.report = null;
    state.detections = [];
    setCount(null);
    elements.copyReport.disabled = true;
    elements.search.disabled = true;
    renderFilters();
    renderCategoryBar();
  }

  function renderAccessRequired(tab) {
    clearReport();
    state.needsPermission = true;
    elements.pageHost.textContent = hostname(tab.url);
    setStatus("Permission needed", "", "permission");
    setPrimary("Allow and scan");
    elements.results.innerHTML = emptyCard(
      `Scan ${hostname(tab.url)}`,
      "Stackprint will borrow access to this exact site, inspect it locally, then release access."
    );
  }

  function renderProtected(tab) {
    clearReport();
    state.needsPermission = false;
    elements.pageHost.textContent = hostname(tab?.url || "");
    setStatus("Protected by Chrome", "", "protected");
    elements.results.innerHTML = emptyCard(
      "This page cannot be scanned",
      "Chrome blocks extensions on browser pages, the Web Store, and some built-in documents."
    );
  }

  function renderFailure(heading, message) {
    clearReport();
    setStatus("Scan failed", "", "error");
    elements.results.innerHTML = emptyCard(heading, message);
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
    setPrimary("Scan again");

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
    // Must stay directly in the click handler (user gesture).
    const request = chrome.permissions.request({
      origins: [requestedOrigin]
    });

    setScanning(true);
    let accessGranted = false;
    request.then(async (granted) => {
      if (!granted) {
        renderAccessRequired(tab);
        setStatus("Access not granted", "nothing was scanned", "permission");
        return;
      }

      accessGranted = true;
      state.temporaryOrigin = requestedOrigin;
      reportTemporaryOrigin();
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
        `${technology.category} · ${technology.name} · ${confidenceLabel(technology.confidence)} evidence`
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

  elements.categoryFilter.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    state.activeCategory = button.dataset.category;
    updatePressed();
    renderResults();
  });

  document.addEventListener("keydown", (event) => {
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

  if (typeof ResizeObserver === "function") {
    new ResizeObserver(markFittingLabels).observe(elements.categoryBar);
  }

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
