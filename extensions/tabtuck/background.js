const ALARM_NAME = "sleepyglass-idle-sweep";
const AUTO_SLEEP_ARMED_AT_KEY = "autoSleepArmedAt";
const SUSPEND_PAGE = chrome.runtime.getURL("suspended.html");
const SLEEP_SURFACE_READY_PREFIX = "sleepyglass-surface-ready:";
const VIDEO_STATE_PREFIX = "sleepyglass-video:";
const LAST_ACTIVE_KEY = "lastActiveAt";
const ACTIVE_BY_WINDOW_KEY = "activeTabByWindow";
const SLEEPING_ICON = chrome.runtime.getURL("icons/sleeping-32.png");
// A glass page whose moon icon never lands is still discarded after this long.
const UNTAGGED_DISCARD_GRACE_MS = 60_000;

const DEFAULTS = {
  autoSleep: true,
  idleMinutes: 30,
  deepSleep: true,
  protectPinned: true,
  protectAudio: true,
  protectVideo: true,
  allowlist: [],
};

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  const settings = { ...DEFAULTS, ...stored };
  settings.allowlist = [
    ...new Set(
      (Array.isArray(settings.allowlist) ? settings.allowlist : [])
        .map(normalizeDomain)
        .filter(Boolean)
    ),
  ].sort();
  return settings;
}

async function getAutoSleepArmedAt() {
  const stored = await chrome.storage.session.get(AUTO_SLEEP_ARMED_AT_KEY);
  const armedAt = stored[AUTO_SLEEP_ARMED_AT_KEY];
  if (Number.isFinite(armedAt) && armedAt > 0) return armedAt;
  return resetAutoSleepCountdown();
}

async function resetAutoSleepCountdown() {
  const armedAt = Date.now();
  await chrome.storage.session.set({ [AUTO_SLEEP_ARMED_AT_KEY]: armedAt });
  return armedAt;
}

// Every whole-object read-modify-write on one storage key runs through its own
// queue, so two events landing together cannot overwrite each other's change
// (a lost dirty flag would let a half-typed form be parked).
const storageLocks = new Map();

function withLock(name, task) {
  const previous = storageLocks.get(name) || Promise.resolve();
  const run = previous.then(task, task);
  storageLocks.set(
    name,
    run.catch(() => {})
  );
  return run;
}

// Unsaved input is tracked per frame ({ tabId: { frameId: true } }): an
// embedded form's "dirty" must not be cancelled by the page's own "clean".
// A tab is dirty while any of its frames is.
async function getDirtyFrames() {
  const { dirtyFrames = {} } = await chrome.storage.session.get("dirtyFrames");
  return dirtyFrames;
}

async function getDirtyTabs() {
  const dirtyFrames = await getDirtyFrames();
  const dirtyTabs = {};
  for (const [tabId, frames] of Object.entries(dirtyFrames)) {
    if (frames && Object.keys(frames).length) dirtyTabs[tabId] = true;
  }
  return dirtyTabs;
}

// newPage: the top frame loaded a new document, so every frame's old flag
// goes before this report is applied.
function setDirty(tabId, dirty, frameId = 0, { newPage = false } = {}) {
  return withLock("dirtyFrames", async () => {
    const dirtyFrames = await getDirtyFrames();
    const frames = newPage ? {} : { ...(dirtyFrames[tabId] || {}) };
    if (dirty) frames[frameId] = true;
    else delete frames[frameId];
    if (Object.keys(frames).length) dirtyFrames[tabId] = frames;
    else delete dirtyFrames[tabId];
    await chrome.storage.session.set({ dirtyFrames });
  });
}

function forgetDirtyTab(tabId) {
  return withLock("dirtyFrames", async () => {
    const dirtyFrames = await getDirtyFrames();
    if (!(tabId in dirtyFrames)) return;
    delete dirtyFrames[tabId];
    await chrome.storage.session.set({ dirtyFrames });
  });
}

// Tabs whose forms.js has reported since this worker's install or browser
// startup. A tab open before TabTuck was installed, updated or reloaded has
// no form watcher, so it cannot prove it holds no unsaved input.
async function getCheckedTabs() {
  const { checkedTabs = {} } = await chrome.storage.session.get("checkedTabs");
  return checkedTabs;
}

function markTabChecked(tabId) {
  return withLock("checkedTabs", async () => {
    const checkedTabs = await getCheckedTabs();
    if (checkedTabs[tabId]) return;
    checkedTabs[tabId] = true;
    await chrome.storage.session.set({ checkedTabs });
  });
}

function forgetCheckedTab(tabId) {
  return withLock("checkedTabs", async () => {
    const checkedTabs = await getCheckedTabs();
    if (!(tabId in checkedTabs)) return;
    delete checkedTabs[tabId];
    await chrome.storage.session.set({ checkedTabs });
  });
}

async function getVideoTabs() {
  const stored = await chrome.storage.session.get(null);
  const videoTabs = {};
  for (const [key, value] of Object.entries(stored)) {
    if (!key.startsWith(VIDEO_STATE_PREFIX) || !value) continue;
    // Keys are "<prefix><tabId>:<frameId>" (older ones "<prefix><tabId>").
    const tabId = Number(key.slice(VIDEO_STATE_PREFIX.length).split(":")[0]);
    if (Number.isInteger(tabId)) videoTabs[tabId] = true;
  }
  return videoTabs;
}

async function videoKeysFor(tabId) {
  const stored = await chrome.storage.session.get(null);
  const prefix = `${VIDEO_STATE_PREFIX}${tabId}`;
  return Object.keys(stored).filter(
    (key) => key === prefix || key.startsWith(`${prefix}:`)
  );
}

async function setVideo(tabId, hasVideo, frameId = 0, { newPage = false } = {}) {
  if (newPage) await forgetVideoTab(tabId);
  const key = `${VIDEO_STATE_PREFIX}${tabId}:${frameId}`;
  if (hasVideo) await chrome.storage.session.set({ [key]: true });
  else await chrome.storage.session.remove(key);
}

async function forgetVideoTab(tabId) {
  const keys = await videoKeysFor(tabId);
  if (keys.length) await chrome.storage.session.remove(keys);
}

async function sleepSurfaceReadyAt(tabId) {
  const key = `${SLEEP_SURFACE_READY_PREFIX}${tabId}`;
  const stored = await chrome.storage.session.get(key);
  const value = stored[key];
  if (value === true) return 1;
  return Number.isFinite(value) ? value : 0;
}

async function setSleepSurfaceReady(tabId, ready) {
  const key = `${SLEEP_SURFACE_READY_PREFIX}${tabId}`;
  if (ready) await chrome.storage.session.set({ [key]: Date.now() });
  else await chrome.storage.session.remove(key);
}

async function getLastActive() {
  const { [LAST_ACTIVE_KEY]: lastActive = {} } =
    await chrome.storage.session.get(LAST_ACTIVE_KEY);
  return lastActive;
}

async function stampLastActive(tabIds, at = Date.now()) {
  const ids = tabIds.filter(Number.isInteger);
  if (!ids.length) return;
  await withLock(LAST_ACTIVE_KEY, async () => {
    const lastActive = await getLastActive();
    for (const id of ids) lastActive[id] = at;
    await chrome.storage.session.set({ [LAST_ACTIVE_KEY]: lastActive });
  });
}

function forgetLastActive(tabId) {
  return withLock(LAST_ACTIVE_KEY, async () => {
    const lastActive = await getLastActive();
    if (!(tabId in lastActive)) return;
    delete lastActive[tabId];
    await chrome.storage.session.set({ [LAST_ACTIVE_KEY]: lastActive });
  });
}

// Chrome's tab.lastAccessed only moves when a tab becomes active, so a tab
// used for an hour would look idle the moment you leave it. Record when each
// tab stops being the active tab of its window instead.
async function noteTabActivated(tabId, windowId) {
  const previous = await withLock(ACTIVE_BY_WINDOW_KEY, async () => {
    const { [ACTIVE_BY_WINDOW_KEY]: activeByWindow = {} } =
      await chrome.storage.session.get(ACTIVE_BY_WINDOW_KEY);
    const before = activeByWindow[windowId];
    activeByWindow[windowId] = tabId;
    await chrome.storage.session.set({ [ACTIVE_BY_WINDOW_KEY]: activeByWindow });
    return before;
  });
  await stampLastActive(previous === undefined ? [tabId] : [previous, tabId]);
}

async function getSleepRecords() {
  const { sleepRecords = {} } = await chrome.storage.local.get("sleepRecords");
  return sleepRecords;
}

// change(records) edits the object in place and returns true when it changed.
function updateSleepRecords(change) {
  return withLock("sleepRecords", async () => {
    const sleepRecords = await getSleepRecords();
    if (change(sleepRecords)) await chrome.storage.local.set({ sleepRecords });
  });
}

function saveSleepRecord(key, record) {
  return updateSleepRecords((sleepRecords) => {
    sleepRecords[key] = record;
    return true;
  });
}

async function removeSleepRecord(key) {
  if (!key) return;
  await updateSleepRecords((sleepRecords) => {
    if (!(key in sleepRecords)) return false;
    delete sleepRecords[key];
    return true;
  });
}

function removeSleepRecordsForTab(tabId) {
  return updateSleepRecords((sleepRecords) => {
    let changed = false;
    for (const [key, record] of Object.entries(sleepRecords)) {
      if (record.tabId === tabId) {
        delete sleepRecords[key];
        changed = true;
      }
    }
    return changed;
  });
}

async function getShelfRecords() {
  const { shelfRecords = [] } = await chrome.storage.local.get("shelfRecords");
  return shelfRecords;
}

// change(list) returns the new list; read and write happen under one lock.
function updateShelfRecords(change) {
  return withLock("shelfRecords", async () => {
    const shelfRecords = change(await getShelfRecords());
    await chrome.storage.local.set({ shelfRecords });
  });
}

function isWebUrl(url) {
  return /^https?:\/\//i.test(url || "");
}

function isSleepingUrl(url) {
  return Boolean(url?.startsWith(SUSPEND_PAGE));
}

function isTaggedFavicon(url) {
  return url === SLEEPING_ICON || /^data:image\/png[;,]/i.test(url || "");
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function normalizeDomain(value) {
  const candidate = String(value || "").trim().toLowerCase();
  if (!candidate) return "";

  try {
    const parsed = new URL(
      candidate.includes("://") ? candidate : `https://${candidate}`
    );
    // A saved domain already covers its subdomains, so "*.example.com" means
    // example.com. Any other wildcard would be stored and match nothing.
    const host = parsed.hostname
      .replace(/^\*\./, "")
      .replace(/^www\./, "")
      .replace(/\.$/, "");
    if (!host || host.includes("*")) return "";
    return host;
  } catch {
    return "";
  }
}

function sleepKeyFromUrl(url) {
  try {
    return new URL(url).searchParams.get("key") || "";
  } catch {
    return "";
  }
}

function fallbackDetailsFromUrl(url) {
  try {
    const params = new URL(url).searchParams;
    return {
      url: params.get("uri") || "",
      title: params.get("title") || "",
      favicon: params.get("favicon") || "",
    };
  } catch {
    return { url: "", title: "", favicon: "" };
  }
}

function originalUrlForTab(tab) {
  return isSleepingUrl(tab?.url)
    ? fallbackDetailsFromUrl(tab.url).url
    : tab?.url || "";
}

// The never-sleep entry that covers this address ("example.com" also covers
// app.example.com), or "".
function allowRuleFor(url, allowlist) {
  const host = normalizeDomain(hostOf(url));
  if (!host) return "";
  return (
    allowlist.find((domain) => host === domain) ||
    allowlist.find((domain) => host.endsWith(`.${domain}`)) ||
    ""
  );
}

function isAllowlisted(url, allowlist) {
  return Boolean(allowRuleFor(url, allowlist));
}

// Pages where forms.js never runs (a PDF, a restricted site) stay in this
// state; the panel offers "Sleep anyway" for them, one tab at a time.
const NOT_CHECKED = "Not checked yet · reload this tab";

function protectionReason(
  tab,
  settings,
  dirtyTabs,
  videoTabs,
  checkedTabs,
  { allowActive = false } = {}
) {
  if (!tab?.id) return "This tab is unavailable";
  // Private windows are never parked, so their addresses never reach storage.
  if (tab.incognito) return "Private window";
  if (isSleepingUrl(tab.url)) return "Already sleeping";
  if (!allowActive && tab.active) return "Currently in use";
  if (!isWebUrl(tab.url)) return "Chrome pages cannot sleep";
  if (tab.status === "loading") return "Still loading";
  if (settings.protectPinned && tab.pinned) return "Pinned tab";
  if (settings.protectAudio && tab.audible) return "Playing audio";
  if (settings.protectVideo && videoTabs[tab.id]) return "Video in progress";
  if (dirtyTabs[tab.id]) return "Unsaved form changes";
  if (!checkedTabs[tab.id]) return NOT_CHECKED;
  if (isAllowlisted(tab.url, settings.allowlist)) return "Kept awake for this site";
  return "";
}

// Short words for the panel's tab list; the long reason stays for toasts.
const REASON_WORDS = {
  "Unsaved form changes": "unsaved text",
  "Playing audio": "playing audio",
  "Pinned tab": "pinned",
  "Not checked yet · reload this tab": "not checked yet, reload once",
  "Kept awake for this site": "never-sleep site",
  "Private window": "private window",
  "Video in progress": "video started",
  "Chrome pages cannot sleep": "Chrome page",
  "Still loading": "loading",
};

function buildSleepUrl(tab, key) {
  const params = new URLSearchParams({
    key,
    uri: tab.url,
    title: (tab.title || hostOf(tab.url) || "Sleeping tab").slice(0, 300),
  });
  if (tab.favIconUrl && tab.favIconUrl.length <= 4096) {
    params.set("favicon", tab.favIconUrl);
  }
  return `${SUSPEND_PAGE}?${params.toString()}`;
}

async function parkTab(tab) {
  const key = crypto.randomUUID();
  const record = {
    tabId: tab.id,
    url: tab.url,
    title: tab.title || hostOf(tab.url) || "Sleeping tab",
    favicon: tab.favIconUrl || "",
    sleptAt: Date.now(),
  };

  await saveSleepRecord(key, record);
  try {
    await setSleepSurfaceReady(tab.id, false);
    await chrome.tabs.update(tab.id, { url: buildSleepUrl(tab, key) });
    await Promise.all([forgetDirtyTab(tab.id), forgetVideoTab(tab.id)]);
    return true;
  } catch {
    await Promise.all([
      removeSleepRecord(key),
      setSleepSurfaceReady(tab.id, false),
    ]);
    return false;
  }
}

async function deepSleepTab(tab) {
  if (
    !isSleepingUrl(tab.url) ||
    tab.active ||
    tab.discarded ||
    tab.status !== "complete"
  ) {
    return false;
  }
  const readyAt = await sleepSurfaceReadyAt(tab.id);
  if (!readyAt) return false;
  // Chrome keeps showing the icon a page had when it was discarded, so wait
  // until the moon-tagged favicon has registered on the tab.
  if (
    !isTaggedFavicon(tab.favIconUrl) &&
    Date.now() - readyAt < UNTAGGED_DISCARD_GRACE_MS
  ) {
    return false;
  }
  try {
    const discarded = await chrome.tabs.discard(tab.id);
    return Boolean(discarded?.discarded);
  } catch {
    return false;
  }
}

async function deepSleepAllParked(windowId) {
  const tabs = await chrome.tabs.query(
    windowId === undefined ? {} : { windowId }
  );
  let count = 0;
  for (const tab of tabs) {
    if (await deepSleepTab(tab)) count += 1;
  }
  await refreshBadge();
  return count;
}

async function sleepTabs(tabs, { idleOnly = false } = {}) {
  const settings = await getSettings();
  const autoSleepArmedAt = idleOnly ? await getAutoSleepArmedAt() : 0;
  const cutoff = Date.now() - settings.idleMinutes * 60_000;
  let count = 0;

  for (const snapshotTab of tabs) {
    // Parking a tab takes several awaits, so the list passed in goes stale:
    // re-read the tab and its protection state right before each decision.
    let tab;
    try {
      tab = await chrome.tabs.get(snapshotTab.id);
    } catch {
      continue;
    }
    if (tab.active || tab.url !== snapshotTab.url) continue;
    const [dirtyTabs, videoTabs, checkedTabs, lastActive] = await Promise.all([
      getDirtyTabs(),
      getVideoTabs(),
      getCheckedTabs(),
      idleOnly ? getLastActive() : {},
    ]);
    if (protectionReason(tab, settings, dirtyTabs, videoTabs, checkedTabs)) {
      continue;
    }
    const lastActivity = Math.max(
      tab.lastAccessed ?? 0,
      lastActive[tab.id] ?? 0,
      autoSleepArmedAt
    );
    if (idleOnly && lastActivity > cutoff) continue;
    if (await parkTab(tab)) count += 1;
  }

  await refreshBadge();
  return count;
}

async function sleepCurrentTab(tabId) {
  const [tab, settings, dirtyTabs, videoTabs, checkedTabs] = await Promise.all([
    chrome.tabs.get(tabId),
    getSettings(),
    getDirtyTabs(),
    getVideoTabs(),
    getCheckedTabs(),
  ]);
  const reason = protectionReason(
    tab,
    settings,
    dirtyTabs,
    videoTabs,
    checkedTabs,
    { allowActive: true }
  );
  if (reason) return { slept: false, reason };

  const slept = await parkTab(tab);
  await refreshBadge();
  return {
    slept,
    reason: slept ? "" : "Chrome could not park this tab",
  };
}

async function detailsForSleepingTab(tab) {
  const key = sleepKeyFromUrl(tab.url);
  const records = await getSleepRecords();
  return {
    key,
    ...(records[key] || fallbackDetailsFromUrl(tab.url)),
  };
}

async function restoreTab(tab, { activate = false } = {}) {
  if (!isSleepingUrl(tab?.url)) return false;
  const details = await detailsForSleepingTab(tab);
  if (!details.url || !isWebUrl(details.url)) return false;

  try {
    if (activate) {
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(tab.id, { active: true });
    }
    await chrome.tabs.update(tab.id, { url: details.url });
    await removeSleepRecord(details.key);
    return true;
  } catch {
    return false;
  }
}

async function wakeTab(tabId, activate = true) {
  return restoreTab(await chrome.tabs.get(tabId), { activate });
}

// One tab from the panel's list: same safeguards as automatic sleep, read
// fresh at the moment of the click. force only skips the "not checked yet"
// guard, after a deliberate "Sleep anyway" on that one row.
async function sleepOneTab(tabId, { force = false } = {}) {
  const [tab, settings, dirtyTabs, videoTabs, checkedTabs] = await Promise.all([
    chrome.tabs.get(tabId),
    getSettings(),
    getDirtyTabs(),
    getVideoTabs(),
    getCheckedTabs(),
  ]);
  const reason = protectionReason(
    tab,
    settings,
    dirtyTabs,
    videoTabs,
    checkedTabs,
    { allowActive: true }
  );
  if (reason && !(force && reason === NOT_CHECKED)) {
    return { slept: false, reason };
  }
  const slept = await parkTab(tab);
  await refreshBadge();
  return { slept, reason: slept ? "" : "Chrome could not park this tab" };
}

async function wakeAll() {
  const tabs = (await chrome.tabs.query({})).filter((tab) =>
    isSleepingUrl(tab.url)
  );
  let count = 0;
  for (const tab of tabs) {
    if (await restoreTab(tab)) count += 1;
  }
  await refreshBadge();
  return count;
}

async function stashSleepingTabs() {
  const tabs = (await chrome.tabs.query({})).filter((tab) =>
    isSleepingUrl(tab.url)
  );
  let count = 0;

  for (const tab of tabs) {
    if (tab.incognito) continue;
    const details = await detailsForSleepingTab(tab);
    if (!details.url || !isWebUrl(details.url)) continue;

    const item = {
      id: crypto.randomUUID(),
      url: details.url,
      title: details.title || hostOf(details.url) || "Saved tab",
      favicon: details.favicon || "",
      savedAt: Date.now(),
    };
    // Saved before the tab closes, so the address is never only in the tab.
    await updateShelfRecords((list) => [item, ...list]);

    try {
      await chrome.tabs.remove(tab.id);
      await removeSleepRecord(details.key);
      count += 1;
    } catch {
      await updateShelfRecords((list) =>
        list.filter((record) => record.id !== item.id)
      );
    }
  }

  await refreshBadge();
  return count;
}

async function openShelfItem(itemId) {
  const shelfRecords = await getShelfRecords();
  const item = shelfRecords.find((record) => record.id === itemId);
  if (!item) return false;

  try {
    await chrome.tabs.create({ url: item.url, active: true });
    await updateShelfRecords((list) =>
      list.filter((record) => record.id !== itemId)
    );
    return true;
  } catch {
    return false;
  }
}

async function openAllShelfItems() {
  const shelfRecords = await getShelfRecords();
  let count = 0;

  for (const item of [...shelfRecords].reverse()) {
    try {
      await chrome.tabs.create({ url: item.url, active: false });
      await updateShelfRecords((list) =>
        list.filter((record) => record.id !== item.id)
      );
      count += 1;
    } catch {
      // Keep records that Chrome could not reopen.
    }
  }

  return count;
}

async function reloadSleepingPages() {
  const tabs = await chrome.tabs.query({ discarded: true });
  for (const tab of tabs) {
    if (!isSleepingUrl(tab.url)) continue;
    try {
      await chrome.tabs.reload(tab.id);
    } catch {
      // A tab can disappear while settings are changing.
    }
  }
}

async function setDomainAllowed(value, allowed) {
  const domain = normalizeDomain(value);
  if (!domain) return "";

  await withLock("allowlist", async () => {
    const settings = await getSettings();
    const next = new Set(settings.allowlist);
    if (allowed) next.add(domain);
    else next.delete(domain);
    await chrome.storage.local.set({ allowlist: [...next].sort() });
  });
  return domain;
}

async function setSiteAllowed(url, allowed) {
  return setDomainAllowed(hostOf(url), allowed);
}

async function buildSnapshot() {
  const [
    tabs,
    settings,
    dirtyTabs,
    videoTabs,
    checkedTabs,
    records,
    shelfRecords,
  ] = await Promise.all([
    chrome.tabs.query({}),
    getSettings(),
    getDirtyTabs(),
    getVideoTabs(),
    getCheckedTabs(),
    getSleepRecords(),
    getShelfRecords(),
  ]);
  const [current] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  const sleeping = tabs.filter((tab) => isSleepingUrl(tab.url));
  const eligible = tabs.filter(
    (tab) =>
      !protectionReason(tab, settings, dirtyTabs, videoTabs, checkedTabs)
  );
  const currentReason = current
    ? protectionReason(current, settings, dirtyTabs, videoTabs, checkedTabs, {
        allowActive: true,
      })
    : "No active tab";
  // The panel's main view: every tab of the current window in tab-strip
  // order, with its state and, when it cannot sleep, the reason in words.
  const rowFor = (tab) => {
    const sleeping = isSleepingUrl(tab.url);
    const details = sleeping
      ? records[sleepKeyFromUrl(tab.url)] || fallbackDetailsFromUrl(tab.url)
      : null;
    const url = sleeping ? details.url || "" : tab.url || "";
    const reason = sleeping
      ? ""
      : protectionReason(tab, settings, dirtyTabs, videoTabs, checkedTabs, {
          allowActive: true,
        });
    return {
      id: tab.id,
      title: (sleeping ? details.title : tab.title) || hostOf(url) || "Tab",
      url,
      active: Boolean(current && tab.id === current.id),
      sleeping,
      deep: sleeping && Boolean(tab.discarded),
      canSleep: !sleeping && !reason,
      notChecked: reason === NOT_CHECKED,
      note: REASON_WORDS[reason] ?? (reason ? reason.toLowerCase() : ""),
    };
  };
  const windowRows = current
    ? tabs
        .filter((tab) => tab.windowId === current.windowId)
        .sort((a, b) => a.index - b.index)
        .map(rowFor)
    : [];
  const otherSleeping = tabs
    .filter(
      (tab) =>
        isSleepingUrl(tab.url) && (!current || tab.windowId !== current.windowId)
    )
    .map(rowFor);
  const windowTabs = windowRows.map((row) => ({
    sleeping: row.sleeping,
    active: row.active,
  }));
  const sleepingTabs = sleeping.map((tab) => {
    const key = sleepKeyFromUrl(tab.url);
    const details = records[key] || fallbackDetailsFromUrl(tab.url);
    return {
      id: tab.id,
      title: details.title || "Sleeping tab",
      url: details.url || "",
      favicon: details.favicon || "",
      deep: tab.discarded,
    };
  });

  return {
    settings,
    totals: {
      total: tabs.length,
      sleeping: sleeping.length,
      deep: sleeping.filter((tab) => tab.discarded).length,
      eligible: eligible.length,
      protected: tabs.length - sleeping.length - eligible.length,
      shelf: shelfRecords.length,
    },
    current: current
      ? {
          id: current.id,
          // Only web pages have a site to keep awake; chrome:// and private
          // tabs show no host.
          host:
            current.incognito || !isWebUrl(originalUrlForTab(current))
              ? ""
              : hostOf(originalUrlForTab(current)),
          allowlisted: isAllowlisted(
            originalUrlForTab(current),
            settings.allowlist
          ),
          // A broader entry (example.com for app.example.com) that this
          // switch cannot remove; "" when the site's own entry or none.
          allowRule: (() => {
            const rule = allowRuleFor(originalUrlForTab(current), settings.allowlist);
            return rule && rule !== normalizeDomain(hostOf(originalUrlForTab(current)))
              ? rule
              : "";
          })(),
          canSleep: !currentReason,
          reason: currentReason,
        }
      : null,
    windowTabs,
    windowRows,
    otherSleeping,
    sleepingTabs,
    shelfTabs: [...shelfRecords].sort((a, b) => b.savedAt - a.savedAt),
  };
}

async function refreshBadge() {
  const tabs = await chrome.tabs.query({});
  // pendingUrl: a tab parked a moment ago still reports its old url until the
  // navigation commits, which made the count miss just-slept tabs.
  const sleeping = tabs.filter((tab) =>
    isSleepingUrl(tab.pendingUrl || tab.url)
  );
  await chrome.action.setBadgeBackgroundColor({ color: "#5b5bd6" });
  await chrome.action.setBadgeText({
    text: sleeping.length ? String(sleeping.length) : "",
  });
  await chrome.action.setTitle({
    title: sleeping.length
      ? `TabTuck · ${sleeping.length} tab${sleeping.length === 1 ? "" : "s"} sleeping`
      : "TabTuck · No tabs sleeping",
  });
}

async function reconcileAlarm() {
  const { autoSleep } = await getSettings();
  const alarm = await chrome.alarms.get(ALARM_NAME);
  if (autoSleep && !alarm) {
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  } else if (!autoSleep && alarm) {
    await chrome.alarms.clear(ALARM_NAME);
  }
}

async function reconcileSleepRecords() {
  const tabs = await chrome.tabs.query({});
  const live = new Map();
  for (const tab of tabs) {
    const key = sleepKeyFromUrl(tab.url);
    if (key) live.set(key, tab.id);
  }

  await updateSleepRecords((records) => {
    let changed = false;
    for (const [key, record] of Object.entries(records)) {
      if (!live.has(key)) {
        delete records[key];
        changed = true;
      } else if (record.tabId !== live.get(key)) {
        record.tabId = live.get(key);
        changed = true;
      }
    }
    return changed;
  });
}

async function buildMenus() {
  const menuIds = ["sleep-current", "sleep-others", "keep-site-awake"];
  await Promise.allSettled(
    menuIds.map((menuItemId) => chrome.contextMenus.remove(menuItemId))
  );
  chrome.contextMenus.create({
    id: "sleep-current",
    title: "Sleep this tab",
    contexts: ["page"],
  });
  chrome.contextMenus.create({
    id: "sleep-others",
    title: "Sleep other tabs in this window",
    contexts: ["page"],
  });
  chrome.contextMenus.create({
    id: "keep-site-awake",
    title: "Keep this site awake",
    contexts: ["page"],
    documentUrlPatterns: ["http://*/*", "https://*/*"],
  });
}

// Tabs that were open before an install, update or reload never got this
// version's forms.js, so they could not sleep until reloaded by hand. Run it
// in them now; each tab then reports like a freshly loaded one.
async function recheckOpenTabs() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"], discarded: false });
  } catch {
    return;
  }
  await Promise.allSettled(
    tabs
      .filter((tab) => Number.isInteger(tab.id) && tab.status === "complete")
      .map((tab) =>
        chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["forms.js"],
        })
      )
  );
}

chrome.runtime.onInstalled.addListener(async () => {
  // Content scripts in tabs that were open before this install, update or
  // reload are cut off from the new worker; those tabs must report again.
  await withLock("checkedTabs", () =>
    chrome.storage.session.remove("checkedTabs")
  );
  await recheckOpenTabs();
  await resetAutoSleepCountdown();
  await reconcileAlarm();
  await reconcileSleepRecords();
  await buildMenus();
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await resetAutoSleepCountdown();
  await reconcileAlarm();
  await reconcileSleepRecords();
  await buildMenus();
  await refreshBadge();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const settings = await getSettings();
  const tabs = await chrome.tabs.query({});

  await stampLastActive(tabs.filter((tab) => tab.active).map((tab) => tab.id));

  if (settings.deepSleep) {
    for (const tab of tabs) {
      if (isSleepingUrl(tab.url)) await deepSleepTab(tab);
    }
  }
  if (settings.autoSleep) await sleepTabs(tabs, { idleOnly: true });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.autoSleep) reconcileAlarm();
});

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await noteTabActivated(tabId, windowId);
  const { deepSleep } = await getSettings();
  if (!deepSleep) return;
  await deepSleepAllParked(windowId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (
    changeInfo.status === "loading" &&
    isSleepingUrl(changeInfo.url || tab.url)
  ) {
    await setSleepSurfaceReady(tabId, false);
  }

  // Dirty and video flags are not cleared here: a download or mailto: link
  // also reports "loading" while the form stays on screen. Each new document
  // reports its own clean state from forms.js once it has loaded.
  if (changeInfo.status === "loading" && !isSleepingUrl(changeInfo.url)) {
    await setSleepSurfaceReady(tabId, false);
  }

  if (changeInfo.url && !isSleepingUrl(changeInfo.url)) {
    await removeSleepRecordsForTab(tabId);
  }

  if (
    (changeInfo.status === "complete" || changeInfo.favIconUrl) &&
    isSleepingUrl(tab.url)
  ) {
    const { deepSleep } = await getSettings();
    if (deepSleep) await deepSleepTab(tab);
  }

  if (
    changeInfo.discarded !== undefined ||
    changeInfo.url !== undefined ||
    changeInfo.status === "complete"
  ) {
    await refreshBadge();
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await Promise.all([
    forgetDirtyTab(tabId),
    forgetCheckedTab(tabId),
    forgetVideoTab(tabId),
    setSleepSurfaceReady(tabId, false),
    removeSleepRecordsForTab(tabId),
    forgetLastActive(tabId),
  ]);
  await refreshBadge();
});

// Discarding can give a tab a new id; keep the sleep record pointing at it so
// leaving the tab by hand still cleans the record up.
chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
  await updateSleepRecords((sleepRecords) => {
    let changed = false;
    for (const record of Object.values(sleepRecords)) {
      if (record.tabId === removedTabId) {
        record.tabId = addedTabId;
        changed = true;
      }
    }
    return changed;
  });
  await Promise.all([
    forgetDirtyTab(removedTabId),
    forgetCheckedTab(removedTabId),
    forgetVideoTab(removedTabId),
    setSleepSurfaceReady(removedTabId, false),
    forgetLastActive(removedTabId),
  ]);
});

// Shortcuts and the right-click menu have no panel to show a result in:
// for three seconds the toolbar title says why, and the badge shows "!".
let flashTimer = null;
async function flashReason(reason) {
  clearTimeout(flashTimer);
  await chrome.action.setBadgeBackgroundColor({ color: "#b86e00" });
  await chrome.action.setBadgeText({ text: "!" });
  await chrome.action.setTitle({ title: `TabTuck · ${reason}` });
  flashTimer = setTimeout(() => {
    refreshBadge().catch(() => {});
  }, 3000);
}

async function sleepCurrentWithFeedback(tabId) {
  const result = await sleepCurrentTab(tabId);
  if (!result.slept) await flashReason(`This tab cannot sleep: ${result.reason}`);
}

async function sleepOthersWithFeedback(windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  const count = await sleepTabs(tabs);
  if (!count) await flashReason("No other tabs were ready to sleep");
}

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (!tab) return;

  if (command === "sleep-current") {
    await sleepCurrentWithFeedback(tab.id);
  } else if (command === "sleep-others") {
    await sleepOthersWithFeedback(tab.windowId);
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === "sleep-current") {
    await sleepCurrentWithFeedback(tab.id);
  } else if (info.menuItemId === "sleep-others") {
    await sleepOthersWithFeedback(tab.windowId);
  } else if (info.menuItemId === "keep-site-awake") {
    if (tab.incognito) return;
    await setSiteAllowed(originalUrlForTab(tab), true);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === "formDirty") {
      if (sender.tab?.id) {
        const frameId = Number.isInteger(sender.frameId) ? sender.frameId : 0;
        const newPage = frameId === 0 && message.initial === true;
        if (newPage) await forgetVideoTab(sender.tab.id);
        await setDirty(sender.tab.id, Boolean(message.dirty), frameId, { newPage });
        if (frameId === 0) await markTabChecked(sender.tab.id);
      }
      return { ok: true };
    }

    if (message.type === "videoState") {
      if (sender.tab?.id) {
        const frameId = Number.isInteger(sender.frameId) ? sender.frameId : 0;
        await setVideo(sender.tab.id, Boolean(message.hasVideo), frameId);
      }
      return { ok: true };
    }

    if (message.type === "snapshot") {
      return { ok: true, ...(await buildSnapshot()) };
    }

    if (message.type === "getSleepDetails") {
      if (!sender.tab) return { ok: false, error: "No sleeping tab" };
      const details = await detailsForSleepingTab(sender.tab);
      return { ok: Boolean(details.url), details };
    }

    if (message.type === "sleepSurfaceReady") {
      if (!sender.tab?.id || !isSleepingUrl(sender.tab.url)) {
        return { ok: false, error: "No sleeping tab" };
      }
      await setSleepSurfaceReady(sender.tab.id, true);
      const { deepSleep } = await getSettings();
      if (deepSleep) {
        const tab = await chrome.tabs.get(sender.tab.id);
        await deepSleepTab(tab);
      }
      return { ok: true };
    }

    if (message.type === "wakeMe") {
      if (!sender.tab) return { ok: false, error: "No sleeping tab" };
      return { ok: true, woke: await restoreTab(sender.tab) };
    }

    if (message.type === "wakeAndKeep") {
      if (!sender.tab) return { ok: false, error: "No sleeping tab" };
      const details = await detailsForSleepingTab(sender.tab);
      if (details.url) await setSiteAllowed(details.url, true);
      return { ok: true, woke: await restoreTab(sender.tab) };
    }

    if (message.type === "saveSettings") {
      const previous = await getSettings();
      const patch = {};
      if (typeof message.settings?.autoSleep === "boolean") {
        patch.autoSleep = message.settings.autoSleep;
      }
      if (typeof message.settings?.deepSleep === "boolean") {
        patch.deepSleep = message.settings.deepSleep;
      }
      if ([10, 15, 30, 60, 120, 240].includes(message.settings?.idleMinutes)) {
        patch.idleMinutes = message.settings.idleMinutes;
      }
      if (typeof message.settings?.protectPinned === "boolean") {
        patch.protectPinned = message.settings.protectPinned;
      }
      if (typeof message.settings?.protectAudio === "boolean") {
        patch.protectAudio = message.settings.protectAudio;
      }
      if (typeof message.settings?.protectVideo === "boolean") {
        patch.protectVideo = message.settings.protectVideo;
      }
      await chrome.storage.local.set(patch);
      if (
        (!previous.autoSleep && patch.autoSleep === true) ||
        (Number.isFinite(patch.idleMinutes) &&
          patch.idleMinutes !== previous.idleMinutes)
      ) {
        await resetAutoSleepCountdown();
      }
      await reconcileAlarm();
      if (previous.deepSleep && patch.deepSleep === false) {
        await reloadSleepingPages();
      } else if (!previous.deepSleep && patch.deepSleep === true) {
        await deepSleepAllParked();
      }
      return { ok: true };
    }

    if (message.type === "sleepCurrent") {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      return tab
        ? { ok: true, ...(await sleepCurrentTab(tab.id)) }
        : { ok: true, slept: false, reason: "No active tab" };
    }

    if (message.type === "sleepOthers") {
      const [active] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      if (!active) return { ok: true, count: 0 };
      const tabs = await chrome.tabs.query({ windowId: active.windowId });
      return { ok: true, count: await sleepTabs(tabs) };
    }

    if (message.type === "wakeTab") {
      return {
        ok: true,
        woke: await wakeTab(message.tabId, message.activate !== false),
      };
    }

    if (message.type === "sleepTab") {
      return {
        ok: true,
        ...(await sleepOneTab(message.tabId, { force: message.force === true })),
      };
    }

    if (message.type === "removeShelfItem") {
      await updateShelfRecords((list) =>
        list.filter((record) => record.id !== message.itemId)
      );
      return { ok: true };
    }

    if (message.type === "wakeAll") {
      return { ok: true, count: await wakeAll() };
    }

    if (message.type === "stashSleeping") {
      return { ok: true, count: await stashSleepingTabs() };
    }

    if (message.type === "openShelfItem") {
      return { ok: true, opened: await openShelfItem(message.itemId) };
    }

    if (message.type === "openAllShelf") {
      return { ok: true, count: await openAllShelfItems() };
    }

    if (message.type === "setSiteAllowed") {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      const host = tab && !tab.incognito
        ? await setSiteAllowed(
            originalUrlForTab(tab),
            Boolean(message.allowed)
          )
        : "";
      if (host && !message.allowed) {
        // Removing the site's own entry does not help when a broader rule
        // still covers it: say so instead of reporting success.
        const { allowlist } = await getSettings();
        const rule = allowRuleFor(originalUrlForTab(tab), allowlist);
        if (rule) {
          return {
            ok: false,
            host,
            rule,
            error: `Kept awake by the rule ${rule}. Remove it in Settings.`,
          };
        }
      }
      return { ok: true, host };
    }

    if (message.type === "setDomainAllowed") {
      const domain = await setDomainAllowed(
        message.domain,
        Boolean(message.allowed)
      );
      return {
        ok: Boolean(domain),
        domain,
        error: domain ? "" : "Enter a valid website domain",
      };
    }

    return { ok: false, error: "Unknown message" };
  })()
    .then(sendResponse)
    .catch((error) =>
      sendResponse({ ok: false, error: error?.message || "Unexpected error" })
    );
  return true;
});

reconcileAlarm();
reconcileSleepRecords();
refreshBadge();
importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "TabTuck",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: false
});
