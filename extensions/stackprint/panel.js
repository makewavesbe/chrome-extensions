(() => {
  const {
    CATEGORY_ORDER,
    detectTechnologies
  } = globalThis.StackprintEngine;

  const elements = {
    categoryCount: document.querySelector("#category-count"),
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
    toast: document.querySelector("#toast")
  };

  const state = {
    activeCategory: "All",
    currentOriginPattern: "",
    currentTab: null,
    detections: [],
    isScanning: false,
    needsPermission: false,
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
      return new URL(value).hostname.replace(/^www\./, "");
    } catch {
      return value || "Unavailable";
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

  function setStatus(verdict, detail, mode) {
    elements.scanVerdict.textContent = verdict;
    elements.scanDetail.textContent = detail;
    elements.scanState.dataset.state = mode;
  }

  function setScanning(scanning) {
    state.isScanning = scanning;
    elements.refresh.disabled = scanning;
    elements.refresh.classList.toggle("is-spinning", scanning);
    if (scanning) {
      setStatus("Scanning", "Matching local signatures", "scanning");
      elements.results.innerHTML = `
        <div class="empty-state">
          <span class="loader" aria-hidden="true"></span>
          <strong>Reading this page</strong>
          <span>Matching local technology signatures…</span>
        </div>
      `;
    }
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

  function renderFilters() {
    const present = new Set(
      state.detections.map(({ category }) => category)
    );
    const categories = [
      "All",
      ...CATEGORY_ORDER.filter((category) => present.has(category))
    ];

    if (!categories.includes(state.activeCategory)) {
      state.activeCategory = "All";
    }

    elements.categoryFilter.innerHTML = categories.map((category) => {
      const count = category === "All"
        ? state.detections.length
        : state.detections.filter(
            (technology) => technology.category === category
          ).length;
      return `
        <button
          type="button"
          data-category="${escapeHtml(category)}"
          aria-pressed="${state.activeCategory === category}"
        >
          ${escapeHtml(category)}
          <span>${count}</span>
        </button>
      `;
    }).join("");
  }

  function renderTechnology(technology) {
    const evidence = technology.evidence.map(({ label, value }) => `
      <li>
        <span>${escapeHtml(label)}</span>
        <code>${escapeHtml(value)}</code>
      </li>
    `).join("");

    return `
      <details class="technology-card">
        <summary>
          <span class="technology-mark" aria-hidden="true">
            ${escapeHtml(technology.name.slice(0, 1).toUpperCase())}
          </span>
          <span class="technology-copy">
            <strong>${escapeHtml(technology.name)}</strong>
            <small>${escapeHtml(technology.summary)}</small>
          </span>
          <span
            class="confidence-badge"
            data-confidence="${confidenceLabel(technology.confidence).toLowerCase()}"
            title="Signature confidence: ${technology.confidence}%"
          >
            ${confidenceLabel(technology.confidence)}
          </span>
          <svg class="disclosure-icon" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m7 5 6 5-6 5"></path>
          </svg>
        </summary>
        <div class="technology-evidence">
          <p>Why Stackprint detected it</p>
          <ul>${evidence}</ul>
        </div>
      </details>
    `;
  }

  function renderResults() {
    const filtered = filteredDetections();
    if (!filtered.length) {
      const message = state.detections.length
        ? "No detected technology matches this filter."
        : "No supported technology signatures were found on this page.";
      elements.results.innerHTML = `
        <div class="empty-state compact">
          <span class="empty-glyph" aria-hidden="true">⌁</span>
          <strong>${state.detections.length ? "Nothing matches" : "No matches yet"}</strong>
          <span>${escapeHtml(message)}</span>
        </div>
      `;
      return;
    }

    const groups = CATEGORY_ORDER
      .map((category) => ({
        category,
        technologies: filtered.filter(
          (technology) => technology.category === category
        )
      }))
      .filter(({ technologies }) => technologies.length);

    elements.results.innerHTML = groups.map(({ category, technologies }) => `
      <section class="result-group" aria-labelledby="group-${category.toLowerCase()}">
        <div class="group-heading">
          <h3 id="group-${category.toLowerCase()}">${escapeHtml(category)}</h3>
          <span>${technologies.length}</span>
        </div>
        <div class="technology-list">
          ${technologies.map(renderTechnology).join("")}
        </div>
      </section>
    `).join("");
  }

  function renderReport(report) {
    state.report = report;
    state.detections = report.detections;
    const categories = new Set(
      state.detections.map(({ category }) => category)
    );
    elements.pageHost.textContent = hostname(report.url);
    elements.pageHost.title = report.url;
    elements.technologyCount.textContent = state.detections.length;
    elements.categoryCount.textContent = categories.size;
    elements.copyReport.disabled = false;
    elements.search.disabled = false;
    setStatus(
      state.detections.length ? "Stack found" : "No matches",
      `${state.detections.length} detected · ${report.elapsedMs} ms`,
      state.detections.length ? "ready" : "empty"
    );
    renderFilters();
    renderResults();
  }

  function renderAccessRequired(tab) {
    state.report = null;
    state.detections = [];
    state.needsPermission = true;
    elements.pageHost.textContent = hostname(tab.url);
    elements.technologyCount.textContent = "—";
    elements.categoryCount.textContent = "—";
    elements.copyReport.disabled = true;
    elements.search.disabled = true;
    elements.categoryFilter.innerHTML = "";
    setStatus("Permission needed", "Only for this site and this scan", "permission");
    elements.refresh.setAttribute("aria-label", "Allow and scan this site");
    elements.refresh.title = "Allow and scan this site";
    elements.results.innerHTML = `
      <div class="permission-state">
        <span class="permission-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M8.5 10V7.5a3.5 3.5 0 1 1 7 0V10"></path>
            <rect x="5.5" y="10" width="13" height="10" rx="3"></rect>
          </svg>
        </span>
        <strong>Scan ${escapeHtml(hostname(tab.url))}</strong>
        <span>Stackprint will borrow access to this exact site, inspect it locally, then release access.</span>
        <button id="grant-scan" type="button">Allow and scan</button>
      </div>
    `;
  }

  function renderProtected(tab) {
    state.report = null;
    state.detections = [];
    state.needsPermission = false;
    elements.pageHost.textContent = hostname(tab?.url || "");
    elements.technologyCount.textContent = "—";
    elements.categoryCount.textContent = "—";
    elements.copyReport.disabled = true;
    elements.search.disabled = true;
    elements.categoryFilter.innerHTML = "";
    setStatus("Protected by Chrome", "Open a normal website to inspect it", "protected");
    elements.results.innerHTML = `
      <div class="empty-state compact">
        <span class="empty-glyph" aria-hidden="true">⌁</span>
        <strong>This page cannot be scanned</strong>
        <span>Chrome blocks extensions on browser pages, the Web Store, and some built-in documents.</span>
      </div>
    `;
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
      url: dom.url || tab.url,
      title: dom.title || tab.title,
      detections: deduplicated,
      elapsedMs: Math.max(1, Math.round(performance.now() - startedAt))
    };
  }

  async function scan({ tab = null } = {}) {
    if (state.isScanning) return;
    const nextTab = tab || await activeTab();
    state.currentTab = nextTab;
    state.currentOriginPattern = originPattern(nextTab?.url);
    state.needsPermission = false;
    elements.refresh.setAttribute("aria-label", "Scan page again");
    elements.refresh.title = "Scan page again";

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
      renderReport(report);
    } catch (error) {
      if (looksLikeAccessError(error)) {
        renderAccessRequired(nextTab);
      } else {
        state.report = null;
        state.detections = [];
        setStatus("Scan failed", "Refresh the page and try again", "error");
        elements.results.innerHTML = `
          <div class="empty-state compact">
            <span class="empty-glyph" aria-hidden="true">!</span>
            <strong>Could not inspect this page</strong>
            <span>${escapeHtml(error?.message || "The page stopped responding.")}</span>
          </div>
        `;
      }
    } finally {
      setScanning(false);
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
    const request = chrome.permissions.request({
      origins: [requestedOrigin]
    });

    setScanning(true);
    let accessGranted = false;
    request.then(async (granted) => {
      if (!granted) {
        renderAccessRequired(tab);
        setStatus("Access not granted", "Nothing was scanned", "permission");
        return;
      }

      accessGranted = true;
      state.temporaryOrigin = requestedOrigin;
      const report = await executeScan(tab);
      renderReport(report);
    }).catch((error) => {
      // Access can be granted and the scan itself still fail; say which.
      const heading = accessGranted ? "Could not scan this page" : "Could not request access";
      const fallback = accessGranted
        ? "The page returned an incomplete scan."
        : "Chrome rejected the request.";
      setStatus(
        "Scan failed",
        accessGranted ? "The page could not be read" : "Site access could not be requested",
        "error"
      );
      elements.results.innerHTML = `
        <div class="empty-state compact">
          <span class="empty-glyph" aria-hidden="true">!</span>
          <strong>${heading}</strong>
          <span>${escapeHtml(error?.message || fallback)}</span>
        </div>
      `;
    }).finally(async () => {
      if (state.temporaryOrigin === requestedOrigin) {
        state.temporaryOrigin = "";
        await chrome.permissions.remove({
          origins: [requestedOrigin]
        }).catch(() => {});
      }
      setScanning(false);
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
    elements.toast.classList.add("is-visible");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      elements.toast.classList.remove("is-visible");
    }, 1800);
  }

  elements.refresh.addEventListener("click", () => {
    if (state.needsPermission) {
      requestTemporaryAccess();
    } else {
      void scan();
    }
  });

  elements.results.addEventListener("click", (event) => {
    if (event.target.closest("#grant-scan")) requestTemporaryAccess();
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
    renderFilters();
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

  chrome.runtime.onMessage.addListener((message) => {
    if (
      message?.type === "stackprint-refresh" ||
      message?.type === "stackprint-page-changed"
    ) {
      void scan();
    }
  });

  void scan();
})();
