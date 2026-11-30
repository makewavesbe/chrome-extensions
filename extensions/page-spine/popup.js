const list = document.getElementById("heading-list");
const globalIssues = document.getElementById("global-issues");
const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const headingCount = document.getElementById("heading-count");
const headingWord = document.getElementById("heading-word");
const rhythm = document.getElementById("rhythm");
const pageHost = document.getElementById("page-host");
const toast = document.getElementById("toast");

const MAX_RHYTHM_BARS = 60;

let activeTabId = null;
let scanResult = null;
let currentFilter = "all";
let toastTimer = null;
let scanRun = 0;

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
}

function hostFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current page";
  } catch {
    return "Current page";
  }
}

function setCount(count) {
  headingCount.textContent = count === null ? "—" : String(count);
  headingWord.textContent = count === 1 ? "heading" : "headings";
}

// One bar per heading in document order: height by level, solid on an issue.
function renderRhythm(headings) {
  rhythm.replaceChildren();
  headings.slice(0, MAX_RHYTHM_BARS).forEach((heading) => {
    const bar = document.createElement("span");
    bar.className = "rhythm-bar";
    bar.dataset.level = String(heading.level);
    if (heading.issues.length) bar.dataset.issue = "";
    rhythm.appendChild(bar);
  });
  if (headings.length > MAX_RHYTHM_BARS) {
    const more = document.createElement("span");
    more.className = "rhythm-more";
    more.textContent = `+${headings.length - MAX_RHYTHM_BARS}`;
    rhythm.appendChild(more);
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 1800);
}

function emptyState(title, note) {
  const item = document.createElement("li");
  item.className = "empty";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  item.append(heading, copy);
  return item;
}

function headingRow(heading) {
  const item = document.createElement("li");
  item.className = [
    heading.hidden ? "is-hidden" : "",
    heading.text ? "" : "is-empty"
  ].filter(Boolean).join(" ");

  const button = document.createElement("button");
  button.className = "heading-button row";
  button.type = "button";
  button.dataset.headingIndex = String(heading.index);
  button.style.setProperty(
    "--indent",
    `${Math.min(heading.level - 1, 5) * 10}px`
  );
  const label = [`H${heading.level}: ${heading.text || "Empty heading"}`];
  if (heading.hidden) label.push("Hidden");
  if (heading.issues.length) label.push(heading.issues.join(", "));
  button.setAttribute("aria-label", label.join(". "));

  const level = document.createElement("span");
  level.className = "chip";
  if (heading.issues.length) level.dataset.state = "error";
  level.textContent = `H${heading.level}`;

  const copy = document.createElement("span");
  copy.className = "row-main";
  const text = document.createElement("span");
  text.className = "row-title";
  text.textContent = heading.text || "Empty heading";
  copy.appendChild(text);

  if (heading.issues.length) {
    const meta = document.createElement("span");
    meta.className = "row-sub heading-issue";
    meta.textContent = heading.issues.join(" · ");
    copy.appendChild(meta);
  }

  button.append(level, copy);
  if (heading.hidden) {
    const hidden = document.createElement("span");
    hidden.className = "row-end";
    hidden.textContent = "Hidden";
    button.appendChild(hidden);
  }
  item.appendChild(button);
  return item;
}

function render() {
  if (!scanResult) return;
  list.replaceChildren();
  globalIssues.replaceChildren();

  scanResult.globalIssues.forEach((message) => {
    const row = document.createElement("div");
    row.className = "row global-issue";
    row.setAttribute("role", "listitem");
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.dataset.state = "error";
    dot.setAttribute("aria-hidden", "true");
    const copy = document.createElement("span");
    copy.className = "row-main";
    const title = document.createElement("span");
    title.className = "row-title";
    title.textContent = message;
    copy.appendChild(title);
    row.append(dot, copy);
    globalIssues.appendChild(row);
  });
  globalIssues.hidden = scanResult.globalIssues.length === 0;

  const filtered = scanResult.headings.filter((heading) => {
    return currentFilter === "all" || heading.issues.length > 0;
  });

  if (!filtered.length) {
    list.appendChild(
      emptyState(
        currentFilter === "issues" ? "No row-level issues" : "No headings found",
        currentFilter === "issues"
          ? "This outline has no row-level problems."
          : "No H1–H6 elements in this page's own document. Headings inside frames or shadow DOM are not read."
      )
    );
    return;
  }

  filtered.forEach((heading) => {
    list.appendChild(headingRow(heading));
  });
}

function scanPageHeadings() {
  const selector = "h1, h2, h3, h4, h5, h6";
  // The source text, not innerText: CSS such as text-transform must not change
  // it, and an image inside a heading counts through its alt text. Parts
  // hidden from assistive tech (aria-hidden, hidden) are left out, as in the
  // heading's accessible name; a styled duplicate of the text is often one.
  const textOf = (element) => {
    let text = "";
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.data;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(node.tagName)) return;
        if (node !== element && (node.hidden || node.getAttribute("aria-hidden") === "true")) return;
        if (node.tagName === "IMG" || (node.tagName === "INPUT" && node.type === "image")) {
          text += ` ${node.getAttribute("alt") || ""} `;
          return;
        }
        node.childNodes.forEach(walk);
      }
    };
    walk(element);
    text = text.replace(/\s+/g, " ").trim();
    if (text) return text;
    const labelled = [element, ...element.querySelectorAll("[aria-label]")]
      .map((node) => (node.getAttribute("aria-label") || "").trim())
      .find(Boolean);
    return (labelled || "").replace(/\s+/g, " ");
  };
  return [...document.querySelectorAll(selector)].map((element, index) => {
    const style = getComputedStyle(element);
    const hidden =
      element.hidden ||
      element.getAttribute("aria-hidden") === "true" ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      element.getClientRects().length === 0;
    return {
      index,
      level: Number(element.tagName.slice(1)),
      text: textOf(element),
      hidden
    };
  });
}

function clearOutline(title, note) {
  scanResult = null;
  setCount(null);
  renderRhythm([]);
  globalIssues.replaceChildren();
  globalIssues.hidden = true;
  list.replaceChildren(emptyState(title, note));
}

async function scan() {
  // A tab switch or a finished load can start a scan while one is running;
  // only the newest may write to the panel.
  const run = ++scanRun;
  setStatus("scanning", "Scanning");

  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = null;
  }
  if (run !== scanRun) return;
  const tabChanged = (tab && tab.id) !== activeTabId;
  activeTabId = tab ? tab.id : null;
  pageHost.textContent = hostFromUrl((tab && tab.url) || "");
  // Rows from another tab must not stay clickable while this one is read.
  if (tabChanged) clearOutline("Reading this page", "Building its heading outline…");

  const restricted =
    !tab ||
    /^(chrome|edge|about|chrome-extension|view-source):/.test(tab.url || "") ||
    /^https:\/\/chromewebstore\.google\.com\//.test(tab.url || "");

  if (restricted) {
    clearOutline(
      "Can't inspect this page",
      "Chrome protects browser pages and the Chrome Web Store."
    );
    setStatus("empty", "Unavailable");
    return;
  }

  try {
    const [{ result: headings }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanPageHeadings
    });
    if (run !== scanRun) return;
    scanResult = PageSpineAnalyzer.analyzeHeadings(headings || []);
    setCount(scanResult.totalCount);
    renderRhythm(scanResult.headings);
    setStatus(
      scanResult.issueCount ? "issue" : scanResult.totalCount ? "ok" : "empty",
      scanResult.issueCount
        ? `${scanResult.issueCount} issue${scanResult.issueCount === 1 ? "" : "s"}`
        : scanResult.totalCount
          ? "No issues"
          : "No headings"
    );
    render();
  } catch (error) {
    if (run !== scanRun) return;
    // No URL means Chrome has not given this tab to Page Spine: activeTab
    // covers only the tab the toolbar icon was clicked on, and a navigation to
    // another site takes it away again.
    const needsAccess = !tab.url;
    if (needsAccess) {
      clearOutline(
        "Click Page Spine to inspect this tab",
        "Chrome shares a tab with the extension only after you click its toolbar icon on that tab."
      );
    } else {
      clearOutline("Page scan failed", "Reload the page and try again.");
    }
    setStatus("issue", needsAccess ? "Needs access" : "Scan failed");
  }
}

async function revealHeading(index) {
  if (activeTabId === null) return;
  const row = scanResult?.headings.find((heading) => heading.index === index);
  if (!row) return;
  try {
    // The page may have changed since the scan. Read its headings again the
    // same way and highlight only if this index is still the same heading.
    const [{ result: current }] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: scanPageHeadings
    });
    const now = (current || [])[index];
    if (!now || now.level !== row.level || now.text !== row.text) {
      showToast("The page changed. Scan it again.");
      return;
    }
    const [{ result: found }] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: (headingIndex) => {
        const headings = [
          ...document.querySelectorAll("h1, h2, h3, h4, h5, h6")
        ];
        const element = headings[headingIndex];
        if (!element) return false;

        const reduceMotion = matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        element.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "center"
        });

        const storageKey = "pageSpineHighlightOriginal";
        if (!element.dataset[storageKey]) {
          element.dataset[storageKey] = JSON.stringify({
            outline: element.style.outline,
            outlineOffset: element.style.outlineOffset,
            borderRadius: element.style.borderRadius,
            transition: element.style.transition
          });
        }
        const token = `${Date.now()}-${Math.random()}`;
        element.dataset.pageSpineHighlightToken = token;
        element.style.transition =
          "outline-color 250ms ease, outline-offset 250ms ease";
        element.style.outline = "3px solid #5d7ff5";
        element.style.outlineOffset = "7px";
        element.style.borderRadius = "4px";
        setTimeout(() => {
          if (element.dataset.pageSpineHighlightToken !== token) return;
          const previous = JSON.parse(element.dataset[storageKey]);
          Object.assign(element.style, previous);
          delete element.dataset[storageKey];
          delete element.dataset.pageSpineHighlightToken;
        }, 1400);
        return true;
      },
      args: [index]
    });
    showToast(
      found
        ? "Heading highlighted on the page"
        : "The page changed. Scan it again."
    );
  } catch {
    showToast("Could not reveal that heading");
  }
}

document.getElementById("refresh").addEventListener("click", scan);

document.querySelector(".filters").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) return;
  currentFilter = button.dataset.filter;
  document.querySelectorAll(".filters button").forEach((candidate) => {
    candidate.setAttribute(
      "aria-pressed",
      String(candidate === button)
    );
  });
  render();
});

list.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-heading-index]");
  if (!button) return;
  revealHeading(Number(button.dataset.headingIndex));
});

// The side panel stays open across tab switches and navigations: follow the
// tab in view so the outline, and every row's click, belong to that tab.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});
chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId === null || activeInfo.windowId === panelWindowId) scan();
});
chrome.tabs.onUpdated.addListener((updatedTabId, changeInfo) => {
  if (updatedTabId === activeTabId && changeInfo.status === "complete") scan();
});

scan();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
