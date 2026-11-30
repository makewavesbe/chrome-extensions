const $ = (selector) => document.querySelector(selector);

const controls = {
  auto: $("#auto-toggle"),
  deep: $("#deep-toggle"),
  pinned: $("#pinned-toggle"),
  audio: $("#audio-toggle"),
  video: $("#video-toggle"),
  site: $("#site-toggle"),
};

const sleepingList = $("#sleeping-list");
const shelfList = $("#shelf-list");
const domainList = $("#domain-list");
const emptyState = $("#empty-state");
const shelfEmptyState = $("#shelf-empty-state");
const toast = $("#toast");
const tabBar = $(".t-tabs");
const tabPill = $(".t-tabs-pill");
const viewTabs = [...document.querySelectorAll(".t-tab")];
$(".settings-card").before($(".library-section"));
let toastTimer;
let refreshTimer;
let snapshot;

function send(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload });
}

function setToggle(control, on) {
  control.dataset.on = String(on);
  control.setAttribute("aria-checked", String(on));
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 2200);
}

function readableHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url || "Saved tab";
  }
}

function createWakeGlyph() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("wake-glyph");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M8 7h9v9M17 7 7 17");
  svg.append(path);
  return svg;
}

function createSleepingRow(tab) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tab-row";
  button.setAttribute("aria-label", `Open ${tab.title} and show its wake page`);

  const faviconWrap = document.createElement("span");
  faviconWrap.className = "tab-favicon-wrap";
  const favicon = document.createElement("img");
  favicon.className = "tab-favicon";
  favicon.alt = "";
  favicon.src = tab.favicon || "icons/icon-32.png";
  favicon.addEventListener(
    "error",
    () => {
      favicon.src = "icons/icon-32.png";
    },
    { once: true }
  );
  faviconWrap.append(favicon);

  const copy = document.createElement("span");
  copy.className = "tab-copy";
  const title = document.createElement("b");
  title.textContent = tab.title;
  const detail = document.createElement("small");
  detail.textContent = `${readableHost(tab.url)} · ${tab.deep ? "deep sleep" : "sleeping"}`;
  copy.append(title, detail);

  button.append(faviconWrap, copy, createWakeGlyph());
  button.addEventListener("click", async () => {
    button.disabled = true;
    const result = await send("wakeTab", { tabId: tab.id });
    if (!result?.woke) {
      button.disabled = false;
      showToast(result?.error || "This tab could not be opened");
    }
  });
  item.append(button);
  return item;
}

function createShelfRow(tab) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tab-row";
  button.setAttribute("aria-label", `Open ${tab.title} from the Shelf`);

  const faviconWrap = document.createElement("span");
  faviconWrap.className = "tab-favicon-wrap";
  const favicon = document.createElement("img");
  favicon.className = "tab-favicon";
  favicon.alt = "";
  favicon.src = tab.favicon || "icons/icon-32.png";
  favicon.addEventListener(
    "error",
    () => {
      favicon.src = "icons/icon-32.png";
    },
    { once: true }
  );
  faviconWrap.append(favicon);

  const copy = document.createElement("span");
  copy.className = "tab-copy";
  const title = document.createElement("b");
  title.textContent = tab.title;
  const detail = document.createElement("small");
  detail.textContent = `${readableHost(tab.url)} · on Shelf`;
  copy.append(title, detail);

  button.append(faviconWrap, copy, createWakeGlyph());
  button.addEventListener("click", async () => {
    button.disabled = true;
    const result = await send("openShelfItem", { itemId: tab.id });
    if (!result?.opened) {
      button.disabled = false;
      showToast(result?.error || "This saved tab could not be opened");
    }
  });
  item.append(button);
  return item;
}

function createDomainChip(domain) {
  const item = document.createElement("li");
  item.className = "domain-chip";

  const label = document.createElement("span");
  label.textContent = domain;

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "domain-remove";
  remove.setAttribute("aria-label", `Remove ${domain} from never sleep sites`);
  remove.textContent = "×";
  remove.addEventListener("click", async () => {
    remove.disabled = true;
    const result = await send("setDomainAllowed", {
      domain,
      allowed: false,
    });
    if (!result?.ok) {
      remove.disabled = false;
      showToast(result?.error || `${domain} could not be removed`);
      return;
    }
    showToast(`${domain} may sleep`);
    await refresh();
  });

  item.append(label, remove);
  return item;
}

function renderDomains(domains) {
  domainList.replaceChildren(...domains.map(createDomainChip));
}

function matching(items) {
  const query = $("#library-search").value.trim().toLocaleLowerCase();
  if (!query) return items;
  return items.filter((item) =>
    `${item.title} ${item.url}`.toLocaleLowerCase().includes(query)
  );
}

function updateEmptyState(element, visibleCount, totalCount) {
  const title = element.querySelector("b");
  const note = element.querySelector("p");
  if (visibleCount > 0) {
    element.hidden = true;
    return;
  }

  element.hidden = false;
  if (totalCount > 0) {
    title.textContent = "No matches";
    note.textContent = "Try a different title or website.";
  } else if (element === emptyState) {
    title.textContent = "No sleeping tabs";
    note.textContent = "Park a tab and it will appear here.";
  } else {
    title.textContent = "Your Shelf is empty";
    note.textContent = "Move sleeping tabs here to clear the tab bar.";
  }
}

function renderLibrary() {
  if (!snapshot) return;
  const visibleSleeping = matching(snapshot.sleepingTabs);
  const visibleShelf = matching(snapshot.shelfTabs);

  sleepingList.replaceChildren(...visibleSleeping.map(createSleepingRow));
  shelfList.replaceChildren(...visibleShelf.map(createShelfRow));
  updateEmptyState(
    emptyState,
    visibleSleeping.length,
    snapshot.sleepingTabs.length
  );
  updateEmptyState(
    shelfEmptyState,
    visibleShelf.length,
    snapshot.shelfTabs.length
  );
}

function render(next) {
  snapshot = next;
  const { totals, settings, current, sleepingTabs, shelfTabs } = next;

  $("#sleeping-count").textContent = String(totals.sleeping);
  $("#sleeping-label").textContent = totals.sleeping === 1 ? "tab" : "tabs";
  $("#deep-count").textContent = String(totals.deep);
  $("#eligible-count").textContent = String(totals.eligible);
  $("#protected-count").textContent = String(totals.protected);

  if (totals.sleeping === 0) {
    $("#hero-note").textContent = "Nothing is parked yet";
  } else if (totals.deep === totals.sleeping) {
    $("#hero-note").textContent = "Every parked tab is deeply discarded";
  } else {
    $("#hero-note").textContent =
      `${totals.deep} deep · ${totals.sleeping - totals.deep} glass page${totals.sleeping - totals.deep === 1 ? "" : "s"} ready`;
  }

  setToggle(controls.auto, settings.autoSleep);
  setToggle(controls.deep, settings.deepSleep);
  setToggle(controls.pinned, settings.protectPinned);
  setToggle(controls.audio, settings.protectAudio);
  setToggle(controls.video, settings.protectVideo);
  $("#idle-minutes").value = String(settings.idleMinutes);
  $("#idle-minutes").disabled = !settings.autoSleep;

  const sleepCurrent = $("#sleep-current");
  sleepCurrent.disabled = !current?.canSleep;
  $("#current-action-note").textContent = current?.canSleep
    ? "Show the glass wake page"
    : current?.reason || "Unavailable on this page";

  const siteAvailable = Boolean(current?.host);
  controls.site.disabled = !siteAvailable;
  $("#site-row").classList.toggle("is-disabled", !siteAvailable);
  $("#site-host").textContent = siteAvailable
    ? current.host
    : "Unavailable on this page";
  setToggle(controls.site, Boolean(current?.allowlisted));

  $("#sleeping-view-count").textContent = String(sleepingTabs.length);
  $("#shelf-view-count").textContent = String(shelfTabs.length);
  $("#wake-all").disabled = sleepingTabs.length === 0;
  $("#stash-sleeping").disabled = sleepingTabs.length === 0;
  $("#open-all-shelf").disabled = shelfTabs.length === 0;
  renderDomains(settings.allowlist);
  renderLibrary();
}

async function refresh() {
  clearTimeout(refreshTimer);
  try {
    const result = await send("snapshot");
    if (!result?.ok) throw new Error(result?.error || "Could not read tab state");
    render(result);
  } catch (error) {
    showToast(error.message || "TabTuck could not connect");
  }
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 80);
}

function moveTabPill(tab, animate) {
  if (!animate) {
    const previous = tabPill.style.transition;
    tabPill.style.transition = "none";
    tabPill.style.transform = `translateX(${tab.offsetLeft}px)`;
    tabPill.style.width = `${tab.offsetWidth}px`;
    void tabPill.offsetWidth;
    tabPill.style.transition = previous;
    return;
  }
  tabPill.style.transform = `translateX(${tab.offsetLeft}px)`;
  tabPill.style.width = `${tab.offsetWidth}px`;
}

function selectView(tab, animate = true) {
  viewTabs.forEach((candidate) => {
    const selected = candidate === tab;
    candidate.setAttribute("aria-selected", String(selected));
    candidate.tabIndex = selected ? 0 : -1;
    const panel = document.getElementById(candidate.getAttribute("aria-controls"));
    panel.hidden = !selected;
  });
  moveTabPill(tab, animate);
  renderLibrary();
}

viewTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectView(tab));
  tab.addEventListener("keydown", (event) => {
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % viewTabs.length;
    else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + viewTabs.length) % viewTabs.length;
    } else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = viewTabs.length - 1;
    else return;

    event.preventDefault();
    selectView(viewTabs[nextIndex]);
    viewTabs[nextIndex].focus();
  });
});

requestAnimationFrame(() =>
  moveTabPill(
    viewTabs.find((tab) => tab.getAttribute("aria-selected") === "true") ||
      viewTabs[0],
    false
  )
);
window.addEventListener("resize", () => {
  const active = viewTabs.find(
    (tab) => tab.getAttribute("aria-selected") === "true"
  );
  if (active) moveTabPill(active, false);
});
$("#library-search").addEventListener("input", renderLibrary);

function wireSettingToggle(control, key, messages) {
  control.addEventListener("click", async () => {
    control.classList.add("is-init");
    const previous = control.dataset.on === "true";
    const next = !previous;
    setToggle(control, next);

    const result = await send("saveSettings", {
      settings: { [key]: next },
    });
    if (!result?.ok) {
      setToggle(control, previous);
      showToast(result?.error || "Setting was not saved");
      return;
    }

    showToast(next ? messages[0] : messages[1]);
    await refresh();
  });
}

wireSettingToggle(controls.auto, "autoSleep", [
  "Automatic sleeping is on",
  "Automatic sleeping is off",
]);
wireSettingToggle(controls.deep, "deepSleep", [
  "Deep sleep is on",
  "Parked tabs will keep their glass page ready",
]);
wireSettingToggle(controls.pinned, "protectPinned", [
  "Pinned tabs are protected",
  "Pinned tabs may now sleep",
]);
wireSettingToggle(controls.audio, "protectAudio", [
  "Audio tabs are protected",
  "Audio tabs may now sleep",
]);
wireSettingToggle(controls.video, "protectVideo", [
  "Started videos are protected",
  "Tabs with started videos may now sleep",
]);

controls.site.addEventListener("click", async () => {
  if (!snapshot?.current?.host) return;
  controls.site.classList.add("is-init");
  const previous = controls.site.dataset.on === "true";
  const next = !previous;
  setToggle(controls.site, next);

  const result = await send("setSiteAllowed", { allowed: next });
  if (!result?.ok || !result.host) {
    setToggle(controls.site, previous);
    showToast(result?.error || "This site could not be updated");
    return;
  }

  showToast(next ? `${result.host} will stay awake` : `${result.host} may sleep`);
  await refresh();
});

$("#domain-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#domain-input");
  const error = $("#domain-error");
  const domain = input.value.trim();
  error.textContent = "";
  input.removeAttribute("aria-invalid");

  const result = await send("setDomainAllowed", {
    domain,
    allowed: true,
  });
  if (!result?.ok || !result.domain) {
    input.setAttribute("aria-invalid", "true");
    error.textContent = result?.error || "Enter a valid website domain";
    input.focus();
    return;
  }

  input.value = "";
  showToast(`${result.domain} will stay awake`);
  await refresh();
});

$("#idle-minutes").addEventListener("change", async (event) => {
  const idleMinutes = Number(event.target.value);
  const result = await send("saveSettings", {
    settings: { idleMinutes },
  });
  if (!result?.ok) {
    showToast(result?.error || "Sleep time was not saved");
    await refresh();
    return;
  }
  showToast(`Tabs will sleep after ${event.target.selectedOptions[0].textContent}`);
});

$("#sleep-current").addEventListener("click", async () => {
  const button = $("#sleep-current");
  button.disabled = true;
  $("#current-action-note").textContent = "Parking…";
  const result = await send("sleepCurrent");
  if (!result?.slept) {
    button.disabled = false;
    showToast(result?.reason || result?.error || "This tab could not sleep");
    await refresh();
  }
});

$("#sleep-others").addEventListener("click", async () => {
  const button = $("#sleep-others");
  button.disabled = true;
  const result = await send("sleepOthers");
  button.disabled = false;
  if (!result?.ok) {
    showToast(result?.error || "Tabs could not be parked");
    return;
  }
  showToast(
    result.count
      ? `${result.count} other tab${result.count === 1 ? "" : "s"} parked`
      : "No other tabs were ready to sleep"
  );
  await refresh();
});

$("#wake-all").addEventListener("click", async () => {
  const result = await send("wakeAll");
  if (!result?.ok) {
    showToast(result?.error || "Sleeping tabs could not be restored");
    return;
  }
  showToast(
    result.count
      ? `${result.count} tab${result.count === 1 ? "" : "s"} waking`
      : "No tabs were sleeping"
  );
  await refresh();
});

$("#stash-sleeping").addEventListener("click", async () => {
  const count = snapshot?.sleepingTabs.length || 0;
  if (!count) return;
  const result = await send("stashSleeping");
  if (!result?.ok) {
    showToast(result?.error || "Sleeping tabs could not move to the Shelf");
    return;
  }
  showToast(
    result.count
      ? `${result.count} tab${result.count === 1 ? "" : "s"} moved to the Shelf`
      : "No tabs moved to the Shelf"
  );
  await refresh();
  selectView($("#shelf-view-tab"));
});

$("#open-all-shelf").addEventListener("click", async () => {
  const result = await send("openAllShelf");
  if (!result?.ok) {
    showToast(result?.error || "Shelf tabs could not be opened");
    return;
  }
  showToast(
    result.count
      ? `${result.count} saved tab${result.count === 1 ? "" : "s"} opened`
      : "The Shelf is empty"
  );
  await refresh();
});

chrome.tabs.onUpdated.addListener(scheduleRefresh);
chrome.tabs.onRemoved.addListener(scheduleRefresh);
chrome.tabs.onActivated.addListener(scheduleRefresh);
chrome.storage.onChanged.addListener(scheduleRefresh);

refresh();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
