importScripts("sidepanel-controller.js", "compare.js", "store.js", "snapshot.js", "field.js", "psi-api.js");

setupExtensionSurface({
  appName: "Pacenote",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: false
});

const KEYS = {
  apiKey: "googleApiKey",
  job: "psiJob",
  pending: "psiPending",
  backup: "backupInfo"
};

// ---------- PageSpeed runs from the panel ----------
// The panel can close mid-run, so the worker owns the job and leaves the
// result in storage for the panel to pick up.

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type !== "pacenote-run-test") return;
  runTest(message.url).catch(() => {});
  reply({ started: true });
});

async function runTest(url) {
  const stored = await chrome.storage.local.get([KEYS.job, KEYS.apiKey]);
  const job = stored[KEYS.job];
  if (job?.state === "running" && Date.now() - job.startedAt < 180_000) return;
  const startedAt = Date.now();
  await chrome.storage.local.set({ [KEYS.job]: { url, startedAt, state: "running" } });

  // Chrome stops an idle worker after 30 s; any extension API call resets that.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20_000);
  try {
    const key = stored[KEYS.apiKey] || "";
    const snapshot = await PacenotePsiApi.run(url, key);
    if (key) {
      try {
        snapshot.field = await PacenoteField.fetchField(snapshot.testedUrl, key);
      } catch (error) {
        snapshot.fieldError = error.message;
      }
    }
    await chrome.storage.local.set({
      [KEYS.pending]: snapshot,
      [KEYS.job]: { url, startedAt, state: "done" }
    });
  } catch (error) {
    await chrome.storage.local.set({ [KEYS.job]: { url, startedAt, state: "error", error: error.message } });
  } finally {
    clearInterval(keepAlive);
  }
}

// ---------- Automatic backup ----------
// Removing an unpacked extension card deletes its storage, so every change to
// the history is also written to Downloads/Pacenote backups (one file per day).

let backupTimer = 0;

chrome.downloads.setUiOptions({ enabled: true }).catch(() => {});

// First backup right after installing or updating, before any new change.
chrome.runtime.onInstalled.addListener(() => {
  setTimeout(() => backup().catch(() => {}), 5000);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !Object.keys(changes).some((key) => key.startsWith(PacenoteStore.PREFIX))) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => backup().catch(() => {}), 3000);
});

function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function finished(id) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => done("timeout"), 30_000);
    function done(state) {
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(listen);
      resolve(state);
    }
    function listen(delta) {
      if (delta.id === id && delta.state?.current && delta.state.current !== "in_progress") done(delta.state.current);
    }
    chrome.downloads.onChanged.addListener(listen);
    chrome.downloads.search({ id }).then(([item]) => {
      if (item && item.state !== "in_progress") done(item.state);
    });
  });
}

async function backup() {
  const sessions = await PacenoteStore.listSessions();
  // An empty history never overwrites a good backup.
  if (!sessions.length) return;
  const day = new Date().toISOString().slice(0, 10);
  const text = JSON.stringify({ app: "pacenote", version: 1, backedUpAt: new Date().toISOString(), sessions });
  // Hide the download bubble for this one file; it is switched back on below
  // and again whenever the worker starts.
  await chrome.downloads.setUiOptions({ enabled: false }).catch(() => {});
  try {
    const id = await chrome.downloads.download({
      url: `data:application/json;base64,${base64(text)}`,
      filename: `Pacenote backups/pacenote-history-${day}.json`,
      conflictAction: "overwrite",
      saveAs: false
    });
    const state = await finished(id);
    if (state === "complete") {
      await chrome.downloads.erase({ id });
      await chrome.storage.local.set({ [KEYS.backup]: { at: Date.now(), runs: sessions.length, file: `Pacenote backups/pacenote-history-${day}.json` } });
    } else {
      await chrome.storage.local.set({ [KEYS.backup]: { at: Date.now(), error: `backup ${state}` } });
    }
  } finally {
    await chrome.downloads.setUiOptions({ enabled: true }).catch(() => {});
  }
}
