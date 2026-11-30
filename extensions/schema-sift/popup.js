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

function pill(result, complete) {
  let cls, label;
  if (result.level === "err") {
    [cls, label] = ["err", "✕ Errors"];
  } else if (result.level === "rec") {
    [cls, label] = ["rec", "Optional"];
  } else if (complete) {
    [cls, label] = ["done", "✓ Complete"]; // nothing missing at all
  } else {
    [cls, label] = ["ok", "✓ Valid"]; // valid, but deprecated or no ruleset
  }
  const el = document.createElement("span");
  el.className = "pill " + cls;
  el.textContent = label;
  return el;
}

function entityCard(entity, result, open) {
  const card = document.createElement("details");
  const complete = result.known && result.level === "ok" && !result.deprecated;
  card.className = "card" + (complete ? " card--complete" : result.level === "err" ? " card--error" : "");
  card.open = open;

  const summary = document.createElement("summary");
  const type = document.createElement("span");
  type.className = "type";
  type.textContent = result.type;
  const fmt = document.createElement("span");
  fmt.className = "fmt";
  fmt.textContent = entity.format;
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  summary.append(type, fmt, spacer);
  if (result.deprecated) {
    const tag = document.createElement("span");
    tag.className = "fmt tag-dep";
    tag.textContent = "no rich result";
    summary.appendChild(tag);
  }
  summary.appendChild(pill(result, complete));
  card.appendChild(summary);

  const body = document.createElement("div");
  body.className = "body";

  if (result.deprecated) {
    const dep = document.createElement("p");
    dep.className = "depnote";
    dep.innerHTML = `<span class="ico" aria-hidden="true">ℹ</span><span>${escapeHtml(result.deprecated)}</span>`;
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
      li.innerHTML =
        `<span class="ico" aria-hidden="true">${icon}</span>` +
        `<span><code>${escapeHtml(iss.prop)}</code> — ${escapeHtml(iss.msg)}</span>`;
      ul.appendChild(li);
    });
    return ul;
  }

  // Errors (missing required) — the only thing that actually needs fixing.
  if (errors.length) body.appendChild(issueList(errors, "err", "✕"));

  // A clean confirmation when nothing is wrong.
  if (!errors.length) {
    const clean = document.createElement("p");
    clean.className = "clean" + (complete ? " clean--done" : "");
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

function parseErrorCard(msg) {
  const card = document.createElement("div");
  card.className = "card parse-err";
  const body = document.createElement("div");
  body.className = "parse-error-body";
  const title = document.createElement("strong");
  title.textContent = "✕ Parse error";
  const message = document.createElement("span");
  message.textContent = msg;
  body.append(title, message);
  card.appendChild(body);
  return card;
}

function emptyState(title, note, mark = "◇") {
  const empty = document.createElement("div");
  empty.className = "empty";
  const icon = document.createElement("span");
  icon.className = "empty-mark";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = mark;
  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  empty.append(icon, heading, copy);
  return empty;
}

/* ---- State + init ---- */
let extracted = { entities: [], parseErrors: [] };
let pageUrl = "";
let toastTimer;

function setStatus(state, label) {
  const chip = document.querySelector(".status-chip");
  chip.dataset.state = state;
  document.getElementById("summary").textContent = label;
}

function setOverview({ title, note, items = 0, errors = 0, suggestions = 0 }) {
  document.getElementById("scan-title").textContent = title;
  document.getElementById("scan-note").textContent = note;
  document.getElementById("item-count").textContent = String(items);
  document.getElementById("error-count").textContent = String(errors);
  document.getElementById("suggestion-count").textContent =
    String(suggestions);
}

function pageHost() {
  try {
    return new URL(pageUrl).hostname.replace(/^www\./, "");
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

function render() {
  const root = document.getElementById("results");
  root.replaceChildren();

  extracted.parseErrors.forEach((message, index) => {
    const card = parseErrorCard(message);
    card.style.setProperty("--delay", `${Math.min(index, 8) * 45}ms`);
    root.appendChild(card);
  });

  if (!extracted.entities.length) {
    if (!extracted.parseErrors.length) {
      root.appendChild(
        emptyState(
          "No structured data found",
          "No JSON-LD or Microdata was found in the rendered page.",
          "◇"
        )
      );
    }
    const hasParseErrors = extracted.parseErrors.length > 0;
    setStatus(hasParseErrors ? "error" : "empty", hasParseErrors ? "Parse issue" : "No schema");
    setOverview({
      title: hasParseErrors ? "Structured data could not be parsed" : "No schema items found",
      note: `${pageHost()} · live rendered DOM`,
      errors: extracted.parseErrors.length
    });
    document.getElementById("copy-all").disabled = true;
    setEntityActionsEnabled(false);
    return;
  }

  let errors = extracted.parseErrors.length;
  let suggestions = 0;
  const validated = extracted.entities.map((entity) => {
    const result = window.validateEntity(entity.data, true);
    errors += result.issues.filter((issue) => issue.level === "err").length;
    suggestions += result.issues.filter((issue) => issue.level === "suggest").length;
    return { entity, result };
  });

  // Cards start collapsed — the user opens each item themselves.
  validated.forEach(({ entity, result }, index) => {
    const card = entityCard(entity, result, false);
    card.style.setProperty(
      "--delay",
      `${Math.min(index + extracted.parseErrors.length, 8) * 45}ms`
    );
    root.appendChild(card);
  });

  const itemCount = extracted.entities.length;
  setStatus(errors ? "error" : "ok", errors ? "Needs attention" : "All clear");
  setOverview({
    title: `${itemCount} schema item${itemCount === 1 ? "" : "s"} found`,
    note: `${pageHost()} · live rendered DOM`,
    items: itemCount,
    errors,
    suggestions
  });
  document.getElementById("copy-all").disabled = false;
  setEntityActionsEnabled(true);
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  pageUrl = (tab && tab.url) || "";
  setOverview({
    title: "Reading structured data…",
    note: `${pageHost()} · live rendered DOM`
  });

  const restricted = /^(chrome|edge|about|chrome-extension|view-source|https:\/\/chromewebstore)/.test(pageUrl);
  if (!tab || restricted) {
    document.getElementById("results").replaceChildren(
      emptyState(
        "Can't inspect this page",
        "Browser pages and the Chrome Web Store are protected by Chrome.",
        "—"
      )
    );
    setStatus("empty", "Unavailable");
    setOverview({
      title: "This page can't be inspected",
      note: "Open a normal website, then try again."
    });
    document.getElementById("copy-all").disabled = true;
    document.getElementById("rich-results").disabled = true;
    setEntityActionsEnabled(false);
    return;
  }

  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractStructuredData
    });
    extracted = (res && res.result) || { entities: [], parseErrors: [] };
  } catch (e) {
    document.getElementById("results").replaceChildren(
      emptyState(
        "Couldn't read the page",
        e && e.message ? e.message : "Chrome did not allow access to this tab.",
        "!"
      )
    );
    setStatus("error", "Scan failed");
    setOverview({
      title: "Page scan failed",
      note: `${pageHost()} · try reloading the page`,
      errors: 1
    });
    document.getElementById("copy-all").disabled = true;
    setEntityActionsEnabled(false);
    return;
  }
  document.getElementById("rich-results").disabled = false;
  render();
}

/* ---- Footer actions ---- */
document.getElementById("rich-results").addEventListener("click", () => {
  const url = pageUrl
    ? "https://search.google.com/test/rich-results?url=" + encodeURIComponent(pageUrl)
    : "https://search.google.com/test/rich-results";
  chrome.tabs.create({ url });
});

document.getElementById("expand-all").addEventListener("click", () => {
  document.querySelectorAll("#results > details.card").forEach((card) => {
    card.open = true;
  });
});

document.getElementById("collapse-all").addEventListener("click", () => {
  document.querySelectorAll("#results > details.card").forEach((card) => {
    card.open = false;
  });
});

document.getElementById("copy-all").addEventListener("click", async () => {
  const payload = extracted.entities.map((x) => x.data);
  try {
    const json = JSON.stringify(payload, null, 2);
    await navigator.clipboard.writeText(json);
    const label = document.getElementById("copy-label");
    label.textContent = "Copied";
    showToast(`${payload.length} schema item${payload.length === 1 ? "" : "s"} copied`);
    setTimeout(() => {
      label.textContent = "Copy JSON";
    }, 1200);
  } catch {
    showToast("Clipboard unavailable — try again");
  }
});

init();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
