const list = document.getElementById("heading-list");
const globalIssues = document.getElementById("global-issues");
const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const headingCount = document.getElementById("heading-count");
const issueCount = document.getElementById("issue-count");
const pageHost = document.getElementById("page-host");
const toast = document.getElementById("toast");

let activeTabId = null;
let scanResult = null;
let currentFilter = "all";
let toastTimer = null;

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
  item.className = "empty-state";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  item.append(heading, copy);
  return item;
}

function headingRow(heading, visibleIndex) {
  const item = document.createElement("li");
  item.className = `heading-row${heading.hidden ? " is-hidden" : ""}`;
  item.style.setProperty(
    "--indent",
    `${Math.min(heading.level - 1, 5) * 9}px`
  );
  item.style.setProperty("--delay", `${Math.min(visibleIndex, 8) * 35}ms`);

  const button = document.createElement("button");
  button.className = "heading-button";
  button.type = "button";
  button.dataset.headingIndex = String(heading.index);
  button.setAttribute(
    "aria-label",
    `H${heading.level}: ${heading.text || "Empty heading"}`
  );

  const level = document.createElement("span");
  level.className = "heading-level";
  level.textContent = `H${heading.level}`;

  const copy = document.createElement("span");
  copy.className = "heading-copy";
  const text = document.createElement("span");
  text.className = "heading-text";
  text.textContent = heading.text || "Empty heading";
  copy.appendChild(text);

  if (heading.issues.length) {
    const meta = document.createElement("span");
    meta.className = "heading-meta";
    meta.textContent = heading.issues.join(" · ");
    copy.appendChild(meta);
  }

  let trailing;
  if (heading.issues.length) {
    trailing = document.createElement("span");
    trailing.className = "issue-mark";
    trailing.setAttribute("aria-hidden", "true");
    trailing.textContent = "!";
  } else if (heading.hidden) {
    trailing = document.createElement("span");
    trailing.className = "hidden-label";
    trailing.textContent = "Hidden";
  } else {
    trailing = document.createElement("span");
    trailing.setAttribute("aria-hidden", "true");
  }

  button.append(level, copy, trailing);
  item.appendChild(button);
  return item;
}

function render() {
  if (!scanResult) return;
  list.replaceChildren();
  globalIssues.replaceChildren();

  scanResult.globalIssues.forEach((message) => {
    const chip = document.createElement("span");
    chip.className = "issue-chip";
    chip.textContent = message;
    globalIssues.appendChild(chip);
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
          : "This page does not contain H1–H6 elements."
      )
    );
    return;
  }

  filtered.forEach((heading, index) => {
    list.appendChild(headingRow(heading, index));
  });
}

function scanPageHeadings() {
  const selector = "h1, h2, h3, h4, h5, h6";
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
      text: (element.innerText || element.textContent || "")
        .replace(/\s+/g, " ")
        .trim(),
      hidden
    };
  });
}

async function scan() {
  setStatus("scanning", "Scanning");
  headingCount.textContent = "—";
  issueCount.textContent = "—";
  globalIssues.hidden = true;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab && tab.id;
  pageHost.textContent = hostFromUrl((tab && tab.url) || "");

  const restricted =
    !tab ||
    /^(chrome|edge|about|chrome-extension|view-source):/.test(tab.url || "") ||
    /^https:\/\/chromewebstore\.google\.com\//.test(tab.url || "");

  if (restricted) {
    scanResult = {
      headings: [],
      globalIssues: [],
      issueCount: 0,
      totalCount: 0,
      visibleCount: 0
    };
    headingCount.textContent = "0";
    issueCount.textContent = "0";
    setStatus("empty", "Unavailable");
    list.replaceChildren(
      emptyState(
        "Can't inspect this page",
        "Chrome protects browser pages and the Chrome Web Store."
      )
    );
    return;
  }

  try {
    const [{ result: headings }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanPageHeadings
    });
    scanResult = PageSpineAnalyzer.analyzeHeadings(headings || []);
    headingCount.textContent = String(scanResult.totalCount);
    issueCount.textContent = String(scanResult.issueCount);
    setStatus(
      scanResult.issueCount ? "issue" : scanResult.totalCount ? "ok" : "empty",
      scanResult.issueCount
        ? `${scanResult.issueCount} issue${scanResult.issueCount === 1 ? "" : "s"}`
        : scanResult.totalCount
          ? "All clear"
          : "No headings"
    );
    render();
  } catch (error) {
    scanResult = null;
    headingCount.textContent = "0";
    issueCount.textContent = "0";
    // No URL means Chrome has not given this tab to Page Spine: activeTab
    // covers only the tab the toolbar icon was clicked on.
    const needsAccess = !tab.url;
    setStatus("issue", needsAccess ? "Needs access" : "Scan failed");
    list.replaceChildren(
      needsAccess
        ? emptyState(
            "Click Page Spine to inspect this tab",
            "Chrome shares a tab with the extension only after you click its toolbar icon on that tab."
          )
        : emptyState("Page scan failed", "Reload the page and try again.")
    );
  }
}

async function revealHeading(index) {
  if (activeTabId === null) return;
  try {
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
        : "That heading is no longer on the page"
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

scan();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
