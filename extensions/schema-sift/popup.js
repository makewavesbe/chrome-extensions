/* Popup orchestrator: inject the extractor into the page, validate, render. */

/* ---- Injected into the page context (must be fully self-contained) ---- */
function extractStructuredData() {
  const out = { entities: [], parseErrors: [] };

  // --- JSON-LD ---
  document.querySelectorAll('script[type="application/ld+json"]').forEach((el, idx) => {
    const raw = (el.textContent || "").trim();
    if (!raw) return;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      out.parseErrors.push("JSON-LD block #" + (idx + 1) + ": " + e.message);
      return;
    }
    (Array.isArray(parsed) ? parsed : [parsed]).forEach((doc) => {
      if (doc && Array.isArray(doc["@graph"])) {
        const ctx = doc["@context"];
        doc["@graph"].forEach((node) => {
          if (node && typeof node === "object" && ctx && !node["@context"]) node["@context"] = ctx;
          out.entities.push({ format: "JSON-LD", data: node });
        });
      } else {
        out.entities.push({ format: "JSON-LD", data: doc });
      }
    });
  });

  // --- Microdata ---
  function propValue(el) {
    const tag = el.tagName;
    if (tag === "META") return el.getAttribute("content") || "";
    if (tag === "A" || tag === "LINK" || tag === "AREA") return el.getAttribute("href") || "";
    if (["IMG", "AUDIO", "VIDEO", "SOURCE", "IFRAME", "EMBED", "TRACK"].includes(tag))
      return el.getAttribute("src") || "";
    if (tag === "TIME") return el.getAttribute("datetime") || el.textContent.trim();
    if (el.hasAttribute("content")) return el.getAttribute("content");
    return el.textContent.trim();
  }
  function addProp(obj, k, v) {
    if (k in obj) {
      if (!Array.isArray(obj[k])) obj[k] = [obj[k]];
      obj[k].push(v);
    } else obj[k] = v;
  }
  function parseItem(scope) {
    const item = {};
    const type = scope.getAttribute("itemtype");
    // itemtype may list several type URLs separated by spaces.
    const types = (type || "")
      .trim()
      .split(/\s+/)
      .map((url) => url.split("/").filter(Boolean).pop())
      .filter(Boolean);
    if (types.length) item["@type"] = types.length > 1 ? types : types[0];
    const id = scope.getAttribute("itemid");
    if (id) item["@id"] = id;
    (function walk(node) {
      for (const child of node.children) {
        const isScope = child.hasAttribute("itemscope");
        const propName = child.getAttribute("itemprop");
        if (propName) {
          const value = isScope ? parseItem(child) : propValue(child);
          propName.split(/\s+/).forEach((p) => addProp(item, p, value));
        }
        if (!isScope) walk(child);
      }
    })(scope);
    return item;
  }
  document.querySelectorAll("[itemscope]").forEach((el) => {
    if (el.hasAttribute("itemprop")) return; // nested — captured by its parent scope
    out.entities.push({ format: "Microdata", data: parseItem(el) });
  });

  return out;
}

/* ---- Rendering (popup context) ---- */
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function syntaxHighlight(obj) {
  let json = JSON.stringify(obj, null, 2);
  json = escapeHtml(json);
  return json.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
    (match) => {
      let cls = "n";
      if (/^"/.test(match)) cls = /:$/.test(match) ? "k" : "s";
      return `<span class="${cls}">${match}</span>`;
    }
  );
}

// The verdict as a dot plus a word, so it never depends on colour alone.
function verdict(result, complete) {
  let state, label;
  if (result.level === "err") {
    [state, label] = ["error", "Errors"];
  } else if (result.level === "rec") {
    [state, label] = ["idle", "Optional"];
  } else if (complete) {
    [state, label] = ["ok", "Complete"]; // nothing missing at all
  } else {
    [state, label] = ["ok", "Valid"]; // valid, but deprecated or no ruleset
  }
  const el = document.createElement("span");
  el.className = "row-end verdict";
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.dataset.state = state;
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = label;
  el.append(dot, text);
  return el;
}

function isComplete(result) {
  return result.known && result.level === "ok" && !result.deprecated;
}

function entityCard(entity, result, open) {
  const card = document.createElement("details");
  const complete = isComplete(result);
  card.className = "entity";
  card.open = open;

  const summary = document.createElement("summary");
  summary.className = "row";
  const caret = document.createElement("span");
  caret.className = "caret";
  caret.setAttribute("aria-hidden", "true");
  const main = document.createElement("span");
  main.className = "row-main";
  const type = document.createElement("span");
  type.className = "row-title";
  type.textContent = result.type;
  const fmt = document.createElement("span");
  fmt.className = "row-sub";
  fmt.textContent = result.deprecated ? `${entity.format} · no rich result` : entity.format;
  main.append(type, fmt);
  summary.append(caret, main, verdict(result, complete));
  card.appendChild(summary);

  const body = document.createElement("div");
  body.className = "entity-body";

  if (result.deprecated) {
    const dep = document.createElement("p");
    dep.className = "note";
    dep.textContent = result.deprecated;
    body.appendChild(dep);
  }

  const errors = result.issues.filter((i) => i.level === "err");
  const suggests = result.issues.filter((i) => i.level === "suggest");

  function issueList(items, kind, icon) {
    const ul = document.createElement("ul");
    ul.className = "issues";
    items.forEach((iss) => {
      const li = document.createElement("li");
      li.className = "issue " + kind;
      const ico = document.createElement("span");
      ico.className = "ico";
      ico.setAttribute("aria-hidden", "true");
      ico.textContent = icon;
      const copy = document.createElement("span");
      const code = document.createElement("code");
      code.textContent = iss.prop;
      copy.append(code, ` — ${iss.msg}`);
      li.append(ico, copy);
      ul.appendChild(li);
    });
    return ul;
  }

  // Errors (missing required) — the only thing that actually needs fixing.
  if (errors.length) body.appendChild(issueList(errors, "err", "✕"));

  // A clean confirmation when nothing is wrong.
  if (!errors.length) {
    const clean = document.createElement("p");
    clean.className = "clean";
    clean.textContent = complete
      ? "✓ Complete — every required & recommended property present."
      : result.known
        ? "✓ Valid — all required properties present."
        : "✓ Well-formed. No specific ruleset for this type — generic checks only.";
    body.appendChild(clean);
  }

  // Optional suggestions — recommended-only, explicitly safe to skip.
  if (suggests.length) {
    const label = document.createElement("p");
    label.className = "sug-label";
    label.textContent = `Recommended — optional, safe to skip (${suggests.length})`;
    body.appendChild(label);
    body.appendChild(issueList(suggests, "suggest", "+"));
  }

  const raw = document.createElement("details");
  raw.className = "raw";
  const rawSummary = document.createElement("summary");
  rawSummary.textContent = "Raw JSON";
  const pre = document.createElement("pre");
  pre.className = "json";
  pre.innerHTML = syntaxHighlight(entity.data);
  raw.append(rawSummary, pre);
  body.appendChild(raw);

  card.appendChild(body);
  return card;
}

function parseErrorRow(msg) {
  const row = document.createElement("div");
  row.className = "row parse-err";
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.dataset.state = "error";
  dot.setAttribute("aria-hidden", "true");
  const main = document.createElement("span");
  main.className = "row-main";
  const title = document.createElement("span");
  title.className = "row-title";
  title.textContent = "Parse error";
  const message = document.createElement("span");
  message.className = "row-sub";
  message.textContent = msg;
  main.append(title, message);
  row.append(dot, main);
  return row;
}

function emptyState(title, note) {
  const empty = document.createElement("div");
  empty.className = "empty";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  empty.append(heading, copy);
  return empty;
}

/* ---- State + init ---- */
const MAX_TYPE_PILLS = 4;
let extracted = { entities: [], parseErrors: [] };
let pageUrl = "";
let toastTimer;
let scanRun = 0;
let activeTabId = null;

function setStatus(state, label) {
  document.querySelector(".hero").dataset.state = state;
  document.getElementById("summary").textContent = label;
}

function setCount(count) {
  document.getElementById("item-count").textContent =
    count === null ? "—" : String(count);
  document.getElementById("item-word").textContent = count === 1 ? "item" : "items";
}

// One pill per entity with its @type: solid when it has errors.
function renderTypePills(validated) {
  const root = document.getElementById("type-pills");
  root.replaceChildren();
  validated.slice(0, MAX_TYPE_PILLS).forEach(({ result }) => {
    const pill = document.createElement("span");
    pill.className = "type-pill";
    if (result.level === "err") pill.dataset.state = "error";
    pill.textContent = result.type;
    root.appendChild(pill);
  });
  if (validated.length > MAX_TYPE_PILLS) {
    const more = document.createElement("span");
    more.className = "type-more";
    more.textContent = `+${validated.length - MAX_TYPE_PILLS}`;
    root.appendChild(more);
  }
}

function pageHost() {
  try {
    return new URL(pageUrl).hostname.replace(/^www\./, "") || "Current tab";
  } catch {
    return "Current tab";
  }
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 2200);
}

function setEntityActionsEnabled(enabled) {
  document.getElementById("expand-all").disabled = !enabled;
  document.getElementById("collapse-all").disabled = !enabled;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function render() {
  const root = document.getElementById("results");
  root.replaceChildren();

  extracted.parseErrors.forEach((message) => {
    root.appendChild(parseErrorRow(message));
  });

  if (!extracted.entities.length) {
    if (!extracted.parseErrors.length) {
      root.appendChild(
        emptyState(
          "No structured data found",
          "No JSON-LD or Microdata was found in the rendered page."
        )
      );
    }
    const parseErrors = extracted.parseErrors.length;
    setCount(0);
    renderTypePills([]);
    setStatus(
      parseErrors ? "error" : "empty",
      parseErrors ? `${plural(parseErrors, "parse error")}` : "No schema"
    );
    document.getElementById("copy-all").disabled = true;
    setEntityActionsEnabled(false);
    return;
  }

  let errors = extracted.parseErrors.length;
  let suggestions = 0;
  const validated = extracted.entities.map((entity) => {
    // Microdata has no @context, so the @context check is JSON-LD only.
    const result = window.validateEntity(entity.data, true, entity.format);
    errors += result.issues.filter((issue) => issue.level === "err").length;
    suggestions += result.issues.filter((issue) => issue.level === "suggest").length;
    return { entity, result };
  });

  // Rows start collapsed — the user opens each item themselves.
  validated.forEach(({ entity, result }) => {
    root.appendChild(entityCard(entity, result, false));
  });

  setCount(extracted.entities.length);
  renderTypePills(validated);
  const allComplete = validated.every(({ result }) => isComplete(result));
  setStatus(
    errors ? "error" : "ok",
    errors || suggestions
      ? `${plural(errors, "error")} · ${suggestions} optional`
      : allComplete
        ? "All complete"
        : "No errors"
  );
  document.getElementById("copy-all").disabled = false;
  setEntityActionsEnabled(true);
}

function showFailure(title, note, status, label) {
  extracted = { entities: [], parseErrors: [] };
  document.getElementById("results").replaceChildren(emptyState(title, note));
  setCount(null);
  renderTypePills([]);
  setStatus(status, label);
  document.getElementById("copy-all").disabled = true;
  setEntityActionsEnabled(false);
}

async function init() {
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
  const tabChanged = (tab ? tab.id : null) !== activeTabId;
  activeTabId = tab ? tab.id : null;
  pageUrl = (tab && tab.url) || "";
  document.getElementById("page-host").textContent = pageHost();
  // Results from another tab must not stay on screen (or in Copy JSON).
  if (tabChanged) {
    showFailure("Reading this page", "Looking for JSON-LD and Microdata…", "scanning", "Scanning");
  }

  const restricted = /^(chrome|edge|about|chrome-extension|view-source|https:\/\/chromewebstore)/.test(pageUrl);
  if (!tab || restricted) {
    showFailure(
      "Can't inspect this page",
      "Browser pages and the Chrome Web Store are protected by Chrome.",
      "empty",
      "Unavailable"
    );
    document.getElementById("rich-results").disabled = true;
    return;
  }

  let result;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractStructuredData
    });
    result = (res && res.result) || { entities: [], parseErrors: [] };
  } catch (e) {
    if (run !== scanRun) return;
    // No URL means Chrome has not given this tab to Schema Sift: activeTab
    // covers only the tab the toolbar icon was clicked on.
    if (!tab.url) {
      showFailure(
        "Click Schema Sift to inspect this tab",
        "Chrome shares a tab with the extension only after you click its toolbar icon on that tab.",
        "error",
        "Needs access"
      );
    } else {
      showFailure(
        "Couldn't read the page",
        e && e.message ? e.message : "Chrome did not allow access to this tab.",
        "error",
        "Scan failed"
      );
    }
    document.getElementById("rich-results").disabled = !/^https?:/i.test(pageUrl);
    return;
  }
  if (run !== scanRun) return;
  extracted = result;
  document.getElementById("rich-results").disabled = false;
  render();
}

/* ---- Footer actions ---- */
document.getElementById("rich-results").addEventListener("click", async () => {
  // Ask for the tab in view at click time, so a stale scan never sends
  // another page to Google.
  let url = "";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    url = (tab && tab.url) || "";
  } catch {
    url = "";
  }
  chrome.tabs.create({
    url: /^https?:/i.test(url)
      ? "https://search.google.com/test/rich-results?url=" + encodeURIComponent(url)
      : "https://search.google.com/test/rich-results"
  });
});

document.getElementById("rescan").addEventListener("click", () => init());

document.getElementById("expand-all").addEventListener("click", () => {
  document.querySelectorAll("#results > details.entity").forEach((card) => {
    card.open = true;
  });
});

document.getElementById("collapse-all").addEventListener("click", () => {
  document.querySelectorAll("#results > details.entity").forEach((card) => {
    card.open = false;
  });
});

document.getElementById("copy-all").addEventListener("click", async () => {
  const payload = extracted.entities.map((x) => x.data);
  try {
    const json = JSON.stringify(payload, null, 2);
    await navigator.clipboard.writeText(json);
    showToast(`${payload.length} schema item${payload.length === 1 ? "" : "s"} copied`);
  } catch {
    showToast("Clipboard unavailable — try again");
  }
});

// The side panel stays open across tab switches and navigations: follow the
// tab in view so the results, Copy JSON and Rich Results Test belong to it.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});
chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId === null || activeInfo.windowId === panelWindowId) init();
});
chrome.tabs.onUpdated.addListener((updatedTabId, changeInfo) => {
  if (updatedTabId === activeTabId && changeInfo.status === "complete") init();
});

init();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
