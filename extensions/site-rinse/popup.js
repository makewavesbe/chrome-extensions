const hero = document.querySelector(".hero");
const statusText = document.getElementById("status");
const originLabel = document.getElementById("origin");
const heroHost = document.getElementById("hero-host");
const kindCount = document.getElementById("kind-count");
const kindCells = [...document.querySelectorAll(".kind")];
const dataTypes = document.getElementById("data-types");
const clearButton = document.getElementById("clear");
const reloadButton = document.getElementById("reload");
const warning = document.getElementById("warning");
const toast = document.getElementById("toast");

const DEFAULT_CLEAR_LABEL = "Clear selected data";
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

function hostOf(value) {
  try {
    return new URL(value).hostname;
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

function disarm() {
  armed = false;
  warning.hidden = true;
  clearButton.dataset.armed = "false";
  clearButton.textContent = DEFAULT_CLEAR_LABEL;
  if (hero.dataset.state === "issue" && statusText.textContent === "Confirm") {
    setStatus("ok", "Ready");
  }
}

function setRowText(id, text) {
  document.getElementById(id).textContent = text;
}

// The hero shows which of the five kinds this site holds; null = unknown.
function renderKinds(found) {
  for (const cell of kindCells) {
    cell.dataset.has = String(Boolean(found?.[cell.dataset.kind]));
  }
  kindCount.textContent = found
    ? String(Object.values(found).filter(Boolean).length)
    : "—";
}

function setUnreadable(note) {
  setRowText("local-count", note);
  setRowText("database-count", note);
  setRowText("cookie-count", `${note} · may sign you out`);
  setRowText("worker-count", note);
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

  if (tabId === null || !origin) {
    origin = null;
    originLabel.textContent = "Unavailable on this page";
    heroHost.textContent = "Current tab";
    setUnreadable("Not available here");
    setStatus("empty", "Protected");
    return;
  }

  originLabel.textContent = origin;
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
          worker: Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)
        };
      }
    });
    result = injection && injection.result;
  } catch {
    result = null;
  }
  if (run !== inspectRun) return;

  if (result && typeof result === "object") {
    setRowText("local-count", `${result.local} local · ${result.session} session entries`);
    setRowText("database-count", `${result.databases} databases · ${result.caches} named caches`);
    setRowText("cookie-count", `${result.cookies} script-visible cookies · may sign you out`);
    setRowText(
      "worker-count",
      result.worker ? "A service worker controls this page" : "No active controller detected"
    );
    renderKinds({
      storage: result.local + result.session > 0,
      databases: result.databases > 0,
      cache: result.caches > 0,
      cookies: result.cookies > 0,
      workers: result.worker
    });
  } else {
    // Clearing works through browsingData without page access; only the
    // counts are missing (side panel after a tab switch, blocked frames).
    setUnreadable("Could not read · available to clear");
  }

  dataTypes.disabled = false;
  clearButton.disabled = selectedTypes().length === 0;
  setStatus("ok", result ? "Ready" : "Ready · counts unavailable");
}

dataTypes.addEventListener("change", () => {
  disarm();
  clearButton.disabled = selectedTypes().length === 0;
});

function arm(selected) {
  armed = true;
  armedAt = performance.now();
  warning.hidden = false;
  clearButton.dataset.armed = "true";
  const kinds = `${selected.length} kind${selected.length === 1 ? "" : "s"}`;
  clearButton.textContent = `Clear ${kinds} for ${hostOf(origin)}`;
  setStatus("issue", "Confirm");
}

clearButton.addEventListener("click", async () => {
  const selected = selectedTypes();
  if (clearing || !selected.length || !origin || tabId === null) return;

  if (!armed) {
    arm(selected);
    return;
  }
  if (performance.now() - armedAt < ARM_GUARD_MS) return;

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
  clearButton.textContent = DEFAULT_CLEAR_LABEL;
  warning.hidden = true;
  clearButton.hidden = true;
  reloadButton.hidden = false;
  dataTypes.disabled = true;
  setStatus("ok", "Cleared");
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

inspect();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
