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
        // Each node is kept as the page wrote it; the graph's @context is
        // carried beside it for validation only.
        doc["@graph"].forEach((node) => {
          out.entities.push({ format: "JSON-LD", data: node, graphContext: ctx || null });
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

/* ---- The entity tree ----
   One entity is drawn as the page declares it: property, then value; nested
   objects and arrays as branches. Missing properties are empty slots at the
   level where they belong. */
const MAX_STRING = 64;
const RECOMMENDED_FOLD = 3;

function isComplete(result) {
  return result.known && result.level === "ok" && !result.deprecated;
}

function typeLabel(obj) {
  const t = obj && obj["@type"];
  if (!t) return "";
  return Array.isArray(t) ? t.join(", ") : String(t);
}

function samePath(a, b) {
  return a.length === b.length && a.every((part, i) => String(part) === String(b[i]));
}

function treeItem(className) {
  const li = document.createElement("li");
  li.setAttribute("role", "treeitem");
  li.tabIndex = -1;
  li.className = "node" + (className ? ` ${className}` : "");
  const line = document.createElement("span");
  line.className = "node-line";
  li.appendChild(line);
  return { li, line };
}

function span(className, text) {
  const el = document.createElement("span");
  el.className = className;
  el.textContent = text;
  return el;
}

// A branch: collapsed or open, children in a role="group" list.
function makeBranch(li, line, open) {
  li.setAttribute("aria-expanded", String(open));
  line.prepend(span("twisty", ""));
  const group = document.createElement("ul");
  group.setAttribute("role", "group");
  li.appendChild(group);
  return group;
}

function valueSpan(value) {
  if (typeof value === "string") {
    const isUrl = /^(https?:)?\/\//i.test(value);
    const shown = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING - 1)}…` : value;
    const el = span(isUrl ? "val url" : "val str", isUrl ? shown : `"${shown}"`);
    if (shown !== value) el.title = value;
    return el;
  }
  return span("val lit", value === null ? "null" : String(value));
}

function slotItem(names, kind) {
  const { li, line } = treeItem(`slot slot-${kind}`);
  const label = names.length > 1
    ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
    : names[0];
  line.appendChild(
    span(
      "slot-box",
      kind === "required"
        ? `${label} · ${names.length > 1 ? "one required" : "required"}, missing`
        : `${label} · recommended`
    )
  );
  return li;
}

// The issues for one object, split into the gaps to draw there.
function gapsAt(issues, path) {
  const here = issues.filter((issue) => issue.at && samePath(issue.at, path));
  const required = here.filter((issue) => issue.level === "err").map((issue) => issue.names);
  const covered = new Set(required.flat());
  const recommended = here
    .filter((issue) => issue.level === "suggest")
    .flatMap((issue) => issue.names)
    .filter((name) => !covered.has(name));
  return { required, recommended };
}

function hasIssueBelow(issues, path) {
  return issues.some(
    (issue) => issue.at && issue.at.length >= path.length && samePath(issue.at.slice(0, path.length), path)
  );
}

// Fill `group` with the properties of `obj` at `path`, then its gaps.
function fillObject(group, obj, path, issues, depth) {
  const gaps = gapsAt(issues, path);
  const emptyFlags = new Map();
  // A required property that is present but empty is flagged on its row.
  gaps.required.forEach((names) => {
    if (names.length === 1 && Object.prototype.hasOwnProperty.call(obj, names[0])) {
      emptyFlags.set(names[0], "required, empty");
    }
  });
  const showType = Boolean(typeLabel(obj));
  Object.keys(obj).forEach((key) => {
    if (showType && key === "@type") return;
    group.appendChild(propertyItem(key, obj[key], [...path, key], issues, depth, emptyFlags.get(key)));
  });
  gaps.required
    .filter((names) => !(names.length === 1 && emptyFlags.has(names[0])))
    .forEach((names) => group.appendChild(slotItem(names, "required")));
  const recommended = gaps.recommended.filter(
    (name) => !Object.prototype.hasOwnProperty.call(obj, name)
  );
  if (recommended.length > RECOMMENDED_FOLD) {
    const { li, line } = treeItem("fold");
    line.appendChild(span("fold-label", `${recommended.length} recommended properties not set`));
    const inner = makeBranch(li, line, false);
    recommended.forEach((name) => inner.appendChild(slotItem([name], "recommended")));
    group.appendChild(li);
  } else {
    recommended.forEach((name) => group.appendChild(slotItem([name], "recommended")));
  }
}

function propertyItem(key, value, path, issues, depth, flag) {
  const { li, line } = treeItem("");
  line.appendChild(span("key", key));
  const addFlag = () => {
    if (!flag) return;
    const f = span("flag", flag);
    f.dataset.state = "error";
    line.appendChild(f);
  };
  if (value !== null && typeof value === "object") {
    const isArray = Array.isArray(value);
    const label = isArray ? `[${value.length}]` : typeLabel(value) || "{…}";
    line.appendChild(span("val branch-label", label));
    const children = isArray ? value.length : Object.keys(value).length;
    if (!children && !hasIssueBelow(issues, path)) {
      addFlag(); // a required property declared as [] is flagged here
      return li;
    }
    const open = depth < 1 || hasIssueBelow(issues, path);
    const group = makeBranch(li, line, open);
    if (isArray) {
      value.forEach((entry, index) => {
        group.appendChild(propertyItem(String(index), entry, [...path, index], issues, depth + 1));
      });
    } else {
      fillObject(group, value, path, issues, depth + 1);
    }
  } else {
    line.appendChild(valueSpan(value));
  }
  addFlag();
  return li;
}

// Paths run from the entity: [] is the entity, ["offers", 0] its first offer,
// the same form the validator gives each issue in `at`.
function buildTree(entity, result) {
  const tree = document.createElement("ul");
  tree.className = "tree";
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", `${result.type} as declared`);
  const data = entity.data;
  const { li, line } = treeItem("root");
  li.tabIndex = 0;
  line.appendChild(span("key root-key", result.type));
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    const group = makeBranch(li, line, true);
    fillObject(group, data, [], result.issues, 0);
  }
  tree.appendChild(li);
  return tree;
}

/* Tree keyboard: Up/Down through visible items, Right opens or enters,
   Left closes or goes to the parent, Home/End, Enter/Space toggles. */
function visibleItems(tree) {
  return [...tree.querySelectorAll('[role="treeitem"]')].filter((item) => {
    let parent = item.parentElement.closest('[role="treeitem"]');
    while (parent) {
      if (parent.getAttribute("aria-expanded") === "false") return false;
      parent = parent.parentElement.closest('[role="treeitem"]');
    }
    return true;
  });
}

function focusItem(tree, item) {
  tree.querySelectorAll('[role="treeitem"]').forEach((node) => {
    node.tabIndex = node === item ? 0 : -1;
  });
  item.focus();
}

function toggle(item, open) {
  if (!item.hasAttribute("aria-expanded")) return;
  item.setAttribute(
    "aria-expanded",
    String(open === undefined ? item.getAttribute("aria-expanded") !== "true" : open)
  );
}

function wireTree(tree) {
  tree.addEventListener("click", (event) => {
    const item = event.target.closest('[role="treeitem"]');
    if (!item) return;
    event.stopPropagation();
    if (event.target.closest(".node-line")) toggle(item);
    focusItem(tree, item);
  });
  tree.addEventListener("keydown", (event) => {
    const item = event.target.closest('[role="treeitem"]');
    if (!item) return;
    const items = visibleItems(tree);
    const index = items.indexOf(item);
    const expanded = item.getAttribute("aria-expanded");
    let next = null;
    switch (event.key) {
      case "ArrowDown": next = items[index + 1]; break;
      case "ArrowUp": next = items[index - 1]; break;
      case "Home": next = items[0]; break;
      case "End": next = items[items.length - 1]; break;
      case "ArrowRight":
        if (expanded === "false") toggle(item, true);
        else if (expanded === "true") next = item.querySelector('[role="treeitem"]');
        break;
      case "ArrowLeft":
        if (expanded === "true") toggle(item, false);
        else next = item.parentElement.closest('[role="treeitem"]');
        break;
      case "Enter":
      case " ":
        toggle(item);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next) focusItem(tree, next);
  });
}

/* ---- The sheet ---- */
function note(text, className = "sheet-note") {
  const p = document.createElement("p");
  p.className = className;
  p.textContent = text;
  return p;
}

function renderEntity(index) {
  const root = document.getElementById("results");
  const item = validated[index];
  selectedIndex = index;
  document.querySelectorAll("#entity-tabs [role=tab]").forEach((tab, i) => {
    tab.setAttribute("aria-selected", String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
    if (i === index) {
      root.setAttribute("aria-labelledby", tab.id);
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
  root.replaceChildren();
  extracted.parseErrors.forEach((message) => root.appendChild(note(message, "sheet-note parse-error")));
  if (!item) return;
  const { entity, result } = item;
  document.getElementById("format").textContent = entity.format;

  const tree = buildTree(entity, result);
  wireTree(tree);
  root.appendChild(tree);

  if (result.issues.some((issue) => issue.names && !issue.names.length)) {
    root.appendChild(note("This entry is not a JSON object, so it cannot be checked.", "hint"));
  } else if (!result.known) {
    root.appendChild(note("No Google ruleset for this type; only the basic structure is checked.", "hint"));
  } else if (isComplete(result)) {
    root.appendChild(note("Every required and recommended property is set.", "hint"));
  }
  if (result.deprecated) root.appendChild(note(result.deprecated, "hint"));

  const rawRow = document.createElement("div");
  rawRow.className = "raw-row";
  const rawButton = document.createElement("button");
  rawButton.type = "button";
  rawButton.className = "mini";
  rawButton.textContent = "Raw JSON";
  rawButton.setAttribute("aria-expanded", "false");
  const pre = document.createElement("pre");
  pre.className = "json";
  pre.id = `raw-${index}`;
  pre.hidden = true;
  pre.innerHTML = syntaxHighlight(entity.data);
  rawButton.setAttribute("aria-controls", pre.id);
  rawButton.addEventListener("click", () => {
    pre.hidden = !pre.hidden;
    rawButton.setAttribute("aria-expanded", String(!pre.hidden));
  });
  rawRow.appendChild(rawButton);
  root.append(rawRow, pre);
}

function errorCount(result) {
  return result.issues.filter((issue) => issue.level === "err").length;
}

function renderTabs() {
  const tabs = document.getElementById("entity-tabs");
  tabs.replaceChildren();
  const totals = {};
  validated.forEach(({ result }) => {
    totals[result.type] = (totals[result.type] || 0) + 1;
  });
  const seen = {};
  validated.forEach(({ result }, index) => {
    seen[result.type] = (seen[result.type] || 0) + 1;
    const tab = document.createElement("button");
    tab.type = "button";
    tab.id = `entity-tab-${index}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", "results");
    tab.append(span("tab-name", result.type));
    if (totals[result.type] > 1) tab.append(span("tab-count", ` ${seen[result.type]}`));
    const errors = errorCount(result);
    if (errors) {
      const flag = span("flag", plural(errors, "error"));
      flag.dataset.state = "error";
      tab.append(flag);
    }
    tabs.appendChild(tab);
  });
  document.getElementById("sheet-head").hidden = false;
}

/* ---- State + init ---- */
let extracted = { entities: [], parseErrors: [] };
let validated = [];
let selectedIndex = 0;
let lastSignature = null;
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

// One plain cell per item, solid when it has errors. The tabs below name and
// select the items; the cells only show how many there are and which fail.
function renderTypePills() {
  const root = document.getElementById("type-pills");
  root.replaceChildren();
  validated.forEach(({ result }) => {
    const cell = document.createElement("span");
    cell.className = "item-cell";
    if (errorCount(result)) cell.dataset.state = "error";
    root.appendChild(cell);
  });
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

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function render() {
  const root = document.getElementById("results");
  // Required properties missing, across all items (an entry that is not an
  // object has no property to name, so it is not counted here).
  let missing = 0;
  let optional = 0;
  validated = extracted.entities.map((entity) => {
    // Microdata has no @context, so the @context check is JSON-LD only. A
    // @graph node inherits the graph's @context for the check, not for display.
    const data = entity.data;
    const checked =
      entity.graphContext && data && typeof data === "object" && !Array.isArray(data) && !data["@context"]
        ? { ...data, "@context": entity.graphContext }
        : data;
    const result = window.validateEntity(checked, true, entity.format);
    missing += result.issues.filter(
      (issue) => issue.level === "err" && issue.names && issue.names.length
    ).length;
    optional += result.issues.filter((issue) => issue.level === "suggest").length;
    return { entity, result };
  });
  setCount(validated.length);
  renderTypePills();

  if (!validated.length) {
    document.getElementById("sheet-head").hidden = true;
    root.removeAttribute("aria-labelledby");
    root.replaceChildren();
    const parseErrors = extracted.parseErrors.length;
    extracted.parseErrors.forEach((message) => root.appendChild(note(message, "sheet-note parse-error")));
    if (!parseErrors) {
      root.appendChild(note("No JSON-LD or Microdata was found on this page."));
    }
    setStatus(
      parseErrors ? "error" : "empty",
      parseErrors ? plural(parseErrors, "parse error") : "No schema"
    );
    document.getElementById("copy-all").disabled = true;
    return;
  }

  // Keep the selected tab across a rescan when the items are the same ones.
  const signature = validated.map(({ result }) => result.type).join("\n");
  const keep = signature === lastSignature && selectedIndex < validated.length;
  lastSignature = signature;
  renderTabs();
  renderEntity(keep ? selectedIndex : 0);
  const anyError =
    extracted.parseErrors.length || validated.some(({ result }) => errorCount(result));
  setStatus(
    anyError ? "error" : "ok",
    (missing
      ? `${missing} required propert${missing === 1 ? "y" : "ies"} missing`
      : "Nothing required is missing") +
      (optional ? ` · ${optional} optional` : "")
  );
  document.getElementById("copy-all").disabled = false;
}

function showFailure(sentence, status, label) {
  extracted = { entities: [], parseErrors: [] };
  validated = [];
  lastSignature = null; // another page: start again at its first item
  document.getElementById("sheet-head").hidden = true;
  const root = document.getElementById("results");
  root.removeAttribute("aria-labelledby");
  root.replaceChildren(note(sentence));
  setCount(null);
  renderTypePills();
  setStatus(status, label);
  document.getElementById("copy-all").disabled = true;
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
    showFailure("Reading the structured data on this page…", "scanning", "Scanning");
  }

  const restricted = /^(chrome|edge|about|chrome-extension|view-source|https:\/\/chromewebstore)/.test(pageUrl);
  if (!tab || restricted) {
    showFailure(
      "Chrome does not let extensions read its own pages or the Chrome Web Store.",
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
        "Click the Schema Sift icon on this tab to let it read the page.",
        "error",
        "Needs access"
      );
    } else {
      showFailure(
        `The page could not be read${e && e.message ? `: ${e.message}` : "."}`,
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

// Tabs: click or arrow keys switch the item; the tab buttons are kept, only
// their selection changes.
const entityTabs = document.getElementById("entity-tabs");
entityTabs.addEventListener("click", (event) => {
  const tab = event.target.closest("[role=tab]");
  if (!tab) return;
  renderEntity([...entityTabs.children].indexOf(tab));
});
entityTabs.addEventListener("keydown", (event) => {
  const tabs = [...entityTabs.children];
  const index = tabs.indexOf(event.target.closest("[role=tab]"));
  if (index < 0) return;
  const next = {
    ArrowRight: (index + 1) % tabs.length,
    ArrowLeft: (index - 1 + tabs.length) % tabs.length,
    Home: 0,
    End: tabs.length - 1
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  renderEntity(next);
  tabs[next].focus();
  tabs[next].scrollIntoView({ block: "nearest", inline: "nearest" });
});

document.getElementById("copy-all").addEventListener("click", async () => {
  // A @graph node is copied with the graph's @context so it stands alone.
  const payload = extracted.entities.map((x) =>
    x.graphContext && x.data && typeof x.data === "object" && !Array.isArray(x.data) && !x.data["@context"]
      ? { "@context": x.graphContext, ...x.data }
      : x.data
  );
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
