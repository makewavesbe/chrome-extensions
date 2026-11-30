const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const originLabel = document.getElementById("origin");
const dataTypes = document.getElementById("data-types");
const clearButton = document.getElementById("clear");
const reloadButton = document.getElementById("reload");
const warning = document.getElementById("warning");
const toast = document.getElementById("toast");

let tabId = null;
let origin = null;
let armed = false;
let toastTimer = null;

function setStatus(state, label) {
  statusChip.dataset.state = state;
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

function disarm() {
  armed = false;
  warning.hidden = true;
  clearButton.textContent = "Clear selected data";
  setStatus("ok", "Ready");
}

async function inspect() {
  disarm();
  setStatus("busy", "Inspecting");
  dataTypes.disabled = true;
  clearButton.disabled = true;
  clearButton.hidden = false;
  reloadButton.hidden = true;
  reloadButton.disabled = false;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && Number.isInteger(tab.id) ? tab.id : null;
  try {
    origin = new URL((tab && tab.url) || "").origin;
    if (!/^https?:/.test(origin)) throw new Error("restricted");
  } catch {
    origin = null;
  }

  if (tabId === null || !origin) {
    originLabel.textContent = "Unavailable on this page";
    setStatus("empty", "Protected");
    return;
  }

  originLabel.textContent = origin;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: async () => {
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
    document.getElementById("local-count").textContent =
      `${result.local} local · ${result.session} session entries`;
    document.getElementById("database-count").textContent =
      `${result.databases} databases · ${result.caches} named caches`;
    document.getElementById("cookie-count").textContent =
      `${result.cookies} script-visible cookies · may sign you out`;
    document.getElementById("worker-count").textContent = result.worker
      ? "A service worker controls this page"
      : "No active controller detected";
  } catch {
    document.getElementById("local-count").textContent = "Available to clear";
    document.getElementById("database-count").textContent = "Available to clear";
  }

  dataTypes.disabled = false;
  clearButton.disabled = selectedTypes().length === 0;
  setStatus("ok", "Ready");
}

dataTypes.addEventListener("change", () => {
  disarm();
  clearButton.disabled = selectedTypes().length === 0;
});

clearButton.addEventListener("click", async () => {
  const selected = selectedTypes();
  if (!selected.length || !origin || tabId === null) return;

  if (!armed) {
    armed = true;
    warning.hidden = false;
    clearButton.textContent = "Confirm clear";
    setStatus("issue", "Confirm");
    return;
  }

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
    await chrome.browsingData.remove({ origins: [origin] }, data);
  } catch {
    clearButton.disabled = false;
    dataTypes.disabled = false;
    setStatus("issue", "Failed");
    showToast("Chrome could not clear this site");
    return;
  }

  // browsingData has no session-storage type, so it is cleared in the page.
  // The removal above already happened; a closed tab only skips this part.
  let sessionCleared = true;
  if (selected.includes("localStorage")) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => sessionStorage.clear()
      });
    } catch {
      sessionCleared = false;
    }
  }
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
  const reloadedTabId = tabId;
  const onUpdated = (updatedTabId, changeInfo) => {
    if (updatedTabId !== reloadedTabId || changeInfo.status !== "complete") return;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    inspect();
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
  try {
    await chrome.tabs.reload(reloadedTabId);
  } catch {
    chrome.tabs.onUpdated.removeListener(onUpdated);
    reloadButton.disabled = false;
    setStatus("issue", "Tab closed");
    showToast("That tab is no longer open");
  }
});

document.getElementById("refresh").addEventListener("click", inspect);

inspect();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
