const hero = document.querySelector(".hero");
const statusText = document.getElementById("status");
const heroHost = document.getElementById("hero-host");
const kindCount = document.getElementById("kind-count");
const kindCells = [...document.querySelectorAll(".kind")];
const dataTypes = document.getElementById("data-types");
const clearButton = document.getElementById("clear");
const reloadButton = document.getElementById("reload");
const warning = document.getElementById("warning");
const toast = document.getElementById("toast");
const consequence = document.getElementById("consequence");
const draftsHint = document.getElementById("drafts-hint");

// Ticked on every new site, when the site has that kind.
// The hero line reads "3 stored of 5 kinds", one cell per row of the table.
// A kind Chrome cannot count (the HTTP cache, cookies hidden from scripts)
// is not counted as stored, and the line says so.
const KINDS_STATUS = "of 5 kinds";
let kindsStatus = KINDS_STATUS;
const CONFIRM_STATUS = "press again to confirm";
const DEFAULT_TICKED = new Set(["localStorage", "cache"]);
const TICKS_KEY = "siteRinseTicks";
// A second click this soon after arming is the same double-click, not a
// confirmation.
const ARM_GUARD_MS = 800;

let tabId = null;
let origin = null;
let armed = false;
let armedAt = 0;
let clearing = false;
let toastTimer = null;
let inspectRun = 0;
// The user's last ticks, remembered across sites and sessions.
let savedTicks = new Set(DEFAULT_TICKED);
// True when the tab exists but Chrome hides its address (side panel on a tab
// where the icon was not clicked), as opposed to a browser page.
let addressHidden = false;
// Keyboard: a held key must be released between arming and confirming.
let keyDown = false;
let releasedSinceArm = true;

function setStatus(state, label) {
  hero.dataset.state = state;
  statusText.textContent = label;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 1800);
}

function selectedTypes() {
  return [...dataTypes.querySelectorAll("input:checked")].map(
    (input) => input.name
  );
}

// Host with its port, and the scheme when it is not https: clearing is per
// origin, so localhost:3000 and localhost:8080 must read differently.
function hostOf(value) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" ? "" : `${url.protocol}//`) + url.host;
  } catch {
    return "";
  }
}

function originOf(url) {
  try {
    const value = new URL(url || "").origin;
    return /^https?:/.test(value) ? value : null;
  } catch {
    return null;
  }
}

function kindsLabel(count) {
  return `${count} kind${count === 1 ? "" : "s"}`;
}

function inputFor(name) {
  return dataTypes.querySelector(`input[name="${name}"]`);
}

// One plain sentence: what pressing the button will do with these ticks.
function updateConsequence() {
  const selected = selectedTypes();
  draftsHint.hidden = !(
    origin &&
    !inputFor("indexedDB").disabled &&
    !inputFor("indexedDB").checked
  );
  if (!armed) clearButton.textContent = `Clear ${kindsLabel(selected.length)}`;
  if (!origin) {
    consequence.textContent = addressHidden
      ? "Click the SiteRinse icon on this tab to inspect it."
      : "Open a normal website to reset it.";
    return;
  }
  const host = hostOf(origin);
  if (!selected.length) {
    consequence.textContent = `Tick what to clear for ${host}.`;
    return;
  }
  const parts = [`This clears ${kindsLabel(selected.length)} for ${host}.`];
  // Logins live in cookies, but many sites keep them in local storage or a
  // database too, and both can be cleared here.
  if (selected.includes("cookies")) {
    parts.push(
      `You will be signed out of ${host}. Chrome clears cookies for the whole domain, so related addresses may be signed out too.`
    );
  } else if (selected.includes("localStorage") || selected.includes("indexedDB")) {
    parts.push("A site that keeps its login in this storage will sign you out.");
  } else {
    parts.push("You stay signed in.");
  }
  if (selected.includes("indexedDB")) {
    parts.push("Drafts a web app has not synced yet are lost.");
  }
  consequence.textContent = parts.join(" ");
}

function disarm() {
  armed = false;
  warning.hidden = true;
  clearButton.dataset.armed = "false";
  clearButton.textContent = `Clear ${kindsLabel(selectedTypes().length)}`;
  if (hero.dataset.state === "issue" && statusText.textContent === CONFIRM_STATUS) {
    setStatus("ok", kindsStatus);
  }
}

function setRowText(id, text) {
  document.getElementById(id).textContent = text;
}

// The hero shows which of the five kinds this site holds. Per kind: true,
// false, or null when Chrome cannot count it.
function renderKinds(found) {
  for (const cell of kindCells) {
    const has = found ? found[cell.dataset.kind] : null;
    cell.dataset.has = has === null || has === undefined ? "unknown" : String(has);
  }
  kindCount.textContent = found
    ? String(Object.values(found).filter((has) => has === true).length)
    : "—";
  const unknown = found
    ? Object.values(found).filter((has) => has === null).length
    : 0;
  kindsStatus = unknown
    ? `of 5 kinds · ${unknown === 1 ? "1 can't" : `${unknown} can't`} be counted`
    : KINDS_STATUS;
}

// A kind the site does not have is greyed and cannot be ticked; null means
// the count is unknown, so the kind stays available.
function setAvailable(name, has) {
  const input = inputFor(name);
  const available = has !== false;
  input.disabled = !available;
  input.checked = available && savedTicks.has(name);
  input.closest(".trow").dataset.empty = String(!available);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function setUnreadable(note) {
  for (const id of ["local-count", "database-count", "cookie-count", "worker-count"]) {
    setRowText(id, note);
  }
  for (const name of ["localStorage", "cache", "indexedDB", "cookies", "serviceWorkers"]) {
    setAvailable(name, null);
  }
  renderKinds(null);
}

async function inspect() {
  const run = ++inspectRun;
  disarm();
  setStatus("busy", "Inspecting");
  dataTypes.disabled = true;
  clearButton.disabled = true;
  clearButton.hidden = false;
  reloadButton.hidden = true;
  reloadButton.disabled = false;
  renderKinds(null);

  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = null;
  }
  if (run !== inspectRun) return;
  tabId = tab && Number.isInteger(tab.id) ? tab.id : null;
  origin = originOf(tab && tab.url);
  addressHidden = tabId !== null && !tab.url && !tab.pendingUrl;

  if (tabId === null || !origin) {
    origin = null;
    heroHost.textContent = "";
    setUnreadable("—");
    dataTypes.disabled = true;
    updateConsequence();
    setStatus("empty", addressHidden ? "address not shared" : "nothing to clear here");
    return;
  }

  heroHost.textContent = hostOf(origin);
  let result = null;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      args: [origin],
      func: async (expectedOrigin) => {
        if (location.origin !== expectedOrigin) return null;
        const databases =
          typeof indexedDB.databases === "function"
            ? await indexedDB.databases()
            : [];
        const cacheNames =
          typeof caches !== "undefined" ? await caches.keys() : [];
        return {
          local: localStorage.length,
          session: sessionStorage.length,
          cookies: document.cookie
            ? document.cookie.split(";").filter(Boolean).length
            : 0,
          databases: databases.length,
          caches: cacheNames.length,
          worker: Boolean(navigator.serviceWorker && navigator.serviceWorker.controller),
          workers: navigator.serviceWorker
            ? (await navigator.serviceWorker.getRegistrations()).length
            : 0
        };
      }
    });
    result = injection && injection.result;
  } catch {
    result = null;
  }
  if (run !== inspectRun) return;

  if (result && typeof result === "object") {
    const entries = result.local + result.session;
    const workers = Math.max(result.workers || 0, result.worker ? 1 : 0);
    setRowText("local-count", entries ? plural(entries, "entry").replace("entrys", "entries") : "none");
    setRowText(
      "database-count",
      result.databases || result.caches
        ? [
            result.databases ? plural(result.databases, "database") : "",
            result.caches ? plural(result.caches, "cache") : ""
          ].filter(Boolean).join(" · ")
        : "none"
    );
    // document.cookie misses HttpOnly cookies, so this is a lower bound and
    // Cookies is never greyed out.
    setRowText("cookie-count", result.cookies ? `at least ${result.cookies}` : "none readable");
    setRowText("worker-count", workers ? `${workers} registered` : "none");
    setAvailable("localStorage", entries > 0);
    setAvailable("cache", null);
    setAvailable("indexedDB", result.databases + result.caches > 0);
    setAvailable("cookies", null);
    setAvailable("serviceWorkers", workers > 0);
    renderKinds({
      storage: entries > 0,
      cache: null,
      databases: result.databases + result.caches > 0,
      // document.cookie cannot see HttpOnly cookies, so none read is unknown.
      cookies: result.cookies > 0 ? true : null,
      workers: workers > 0
    });
  } else {
    // Clearing works through browsingData without page access; only the
    // counts are missing (side panel after a tab switch, blocked frames).
    setUnreadable("not readable");
  }

  dataTypes.disabled = false;
  clearButton.disabled = selectedTypes().length === 0;
  updateConsequence();
  setStatus("ok", result ? kindsStatus : `${KINDS_STATUS} · counts unavailable`);
}

dataTypes.addEventListener("change", () => {
  // Remember the ticks; a kind greyed out on this site keeps its old choice.
  for (const input of dataTypes.querySelectorAll("input")) {
    if (input.disabled) continue;
    if (input.checked) savedTicks.add(input.name);
    else savedTicks.delete(input.name);
  }
  chrome.storage.local.set({ [TICKS_KEY]: [...savedTicks] }).catch(() => {});
  disarm();
  clearButton.disabled = selectedTypes().length === 0;
  updateConsequence();
});

function arm(selected) {
  armed = true;
  armedAt = performance.now();
  releasedSinceArm = !keyDown;
  warning.hidden = false;
  clearButton.dataset.armed = "true";
  clearButton.textContent = `Clear ${kindsLabel(selected.length)} for ${hostOf(origin)}`;
  setStatus("issue", CONFIRM_STATUS);
}

clearButton.addEventListener("click", async () => {
  const selected = selectedTypes();
  if (clearing || !selected.length || !origin || tabId === null) return;

  if (!armed) {
    arm(selected);
    return;
  }
  if (performance.now() - armedAt < ARM_GUARD_MS) return;
  // A held Enter repeats clicks: the key must go up before it can confirm.
  if (!releasedSinceArm) return;

  // The tab may have navigated since it was inspected: never clear a site
  // other than the one named on the button.
  const targetOrigin = origin;
  const targetTabId = tabId;
  let liveTab = null;
  try {
    liveTab = await chrome.tabs.get(targetTabId);
  } catch {
    liveTab = null;
  }
  if (!liveTab || originOf(liveTab.url) !== targetOrigin) {
    showToast("The tab changed site · nothing was cleared");
    inspect();
    return;
  }

  clearing = true;
  clearButton.disabled = true;
  dataTypes.disabled = true;
  setStatus("busy", "Clearing");

  const data = {
    cache: selected.includes("cache"),
    cacheStorage: selected.includes("indexedDB"),
    cookies: selected.includes("cookies"),
    indexedDB: selected.includes("indexedDB"),
    localStorage: selected.includes("localStorage"),
    serviceWorkers: selected.includes("serviceWorkers")
  };

  try {
    await chrome.browsingData.remove({ origins: [targetOrigin] }, data);
  } catch {
    clearing = false;
    disarm();
    clearButton.disabled = false;
    dataTypes.disabled = false;
    setStatus("issue", "Failed");
    showToast("Chrome could not clear this site");
    return;
  }

  // browsingData has no session-storage type, so it is cleared in the page,
  // and only if the page still belongs to the origin that was cleared.
  let sessionCleared = true;
  if (selected.includes("localStorage")) {
    try {
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        args: [targetOrigin],
        func: (expectedOrigin) => {
          if (location.origin !== expectedOrigin) return false;
          sessionStorage.clear();
          return true;
        }
      });
      sessionCleared = injection?.result === true;
    } catch {
      sessionCleared = false;
    }
  }
  clearing = false;
  armed = false;
  clearButton.dataset.armed = "false";
  clearButton.textContent = `Clear ${kindsLabel(selected.length)}`;
  warning.hidden = true;
  clearButton.hidden = true;
  reloadButton.hidden = false;
  dataTypes.disabled = true;
  setStatus("ok", `Cleared ${kindsLabel(selected.length)}`);
  // The focused Clear button is now hidden: keep focus on the next action.
  reloadButton.focus();
  consequence.textContent = `Cleared ${kindsLabel(selected.length)} for ${hostOf(targetOrigin)}. Reload the page to load it fresh.`;
  draftsHint.hidden = true;
  showToast(
    sessionCleared
      ? "Selected site data cleared"
      : "Site data cleared · session storage needs the tab open"
  );
});

reloadButton.addEventListener("click", async () => {
  if (tabId === null) return;
  reloadButton.disabled = true;
  setStatus("busy", "Reloading");
  showToast("Reloading the cleared site");
  try {
    // tabs.onUpdated below inspects again once the page has loaded.
    await chrome.tabs.reload(tabId);
  } catch {
    reloadButton.disabled = false;
    setStatus("issue", "Tab closed");
    showToast("That tab is no longer open");
  }
});

document.getElementById("refresh").addEventListener("click", inspect);

clearButton.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.repeat) {
    event.preventDefault();
    return;
  }
  keyDown = true;
});
clearButton.addEventListener("keyup", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  keyDown = false;
  releasedSinceArm = true;
});
clearButton.addEventListener("blur", () => {
  keyDown = false;
});

// Follow the tab in view (the side panel stays open across tab switches and
// navigations), so the origin on screen is always the one that gets cleared.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (clearing) return;
  if (panelWindowId === null || activeInfo.windowId === panelWindowId) inspect();
});

chrome.tabs.onUpdated.addListener((updatedTabId, changeInfo) => {
  if (clearing || updatedTabId !== tabId) return;
  if (changeInfo.url !== undefined && originOf(changeInfo.url) !== origin) {
    inspect();
  } else if (changeInfo.status === "complete") {
    inspect();
  } else if (changeInfo.status === "loading" && armed) {
    disarm();
  }
});

chrome.storage.local
  .get(TICKS_KEY)
  .then((stored) => {
    if (Array.isArray(stored[TICKS_KEY])) savedTicks = new Set(stored[TICKS_KEY]);
  })
  .catch(() => {})
  .finally(inspect);

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
