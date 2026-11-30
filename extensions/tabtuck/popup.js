const $ = (selector) => document.querySelector(selector);

const controls = {
  auto: $("#auto-toggle"),
  deep: $("#deep-toggle"),
  pinned: $("#pinned-toggle"),
  audio: $("#audio-toggle"),
  video: $("#video-toggle"),
  site: $("#site-toggle"),
};

const windowList = $("#window-list");
const otherList = $("#other-list");
const otherHeading = $("#other-heading");
const shelfList = $("#shelf-list");
const domainList = $("#domain-list");
const shelfEmptyState = $("#shelf-empty-state");
const toast = $("#toast");
const tabStrip = $("#tab-strip");
const viewTabs = [...document.querySelectorAll('[role="tab"]')];
const MAX_TAB_CELLS = 40;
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

// Chrome's own favicon cache (the "favicon" permission): no network request
// from the panel, and it works for sleeping and shelved tabs alike.
function faviconFor(pageUrl) {
  if (!/^https?:/i.test(pageUrl || "")) return "icons/icon-32.png";
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl);
  url.searchParams.set("size", "32");
  return url.toString();
}

function favicon(pageUrl) {
  const image = document.createElement("img");
  image.className = "tab-favicon";
  image.alt = "";
  image.src = faviconFor(pageUrl);
  image.addEventListener(
    "error",
    () => {
      image.src = "icons/icon-32.png";
    },
    { once: true }
  );
  return image;
}

function mini(label, key, ariaLabel, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini";
  button.textContent = label;
  button.dataset.key = key;
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await onClick();
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

// A row's "···": one more action behind a small menu.
function rowMenu(key, label, items) {
  const wrap = document.createElement("span");
  wrap.className = "menu-wrap";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "more";
  trigger.textContent = "···";
  trigger.dataset.key = key;
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-label", label);
  trigger.title = label;
  const menu = document.createElement("span");
  menu.className = "menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  for (const [text, onClick] of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.textContent = text;
    button.addEventListener("click", onClick);
    menu.append(button);
  }
  wrap.append(trigger, menu);
  wireMenu(trigger, menu);
  return wrap;
}

// One tab: favicon, title, and at the right its one action or why it has none.
function createTabRow(tab) {
  const item = document.createElement("li");
  item.className = "tab-row";
  if (tab.sleeping) item.dataset.state = "sleeping";
  if (tab.active) item.dataset.active = "true";

  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = tab.title;
  title.title = tab.url ? `${tab.title}\n${readableHost(tab.url)}` : tab.title;

  const end = document.createElement("span");
  end.className = "tab-end";
  const words = tab.sleeping
    ? tab.deep
      ? "deep sleep"
      : "asleep"
    : tab.active
      ? !tab.canSleep && !tab.notChecked && tab.note
        ? `in view · ${tab.note}`
        : "in view"
      : tab.canSleep
        ? ""
        : tab.notChecked
          ? "not checked"
          : tab.note;
  if (words) {
    const note = document.createElement("span");
    note.className = "tab-note";
    note.textContent = words;
    end.append(note);
  }
  if (tab.sleeping) {
    // The title goes to the tab: wakes it, switches to it, focuses its window.
    title.tabIndex = 0;
    title.setAttribute("role", "button");
    title.setAttribute("aria-label", `Open ${tab.title} and wake it`);
    title.style.cursor = "pointer";
    const open = async () => {
      const result = await send("wakeTab", { tabId: tab.id, activate: true });
      if (!result?.woke) showToast(result?.error || "This tab could not be opened");
      await refresh();
    };
    title.addEventListener("click", open);
    title.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
    end.append(
      mini("Wake", `wake-${tab.id}`, `Wake ${tab.title}`, async () => {
        const result = await send("wakeTab", { tabId: tab.id, activate: false });
        if (!result?.woke) showToast(result?.error || "This tab could not be woken");
        await refresh();
      })
    );
  } else if (tab.notChecked) {
    // The form watcher never reported here: reloading fixes it; sleeping
    // anyway is a deliberate choice for this one tab.
    end.append(
      mini("Reload", `reload-${tab.id}`, `Reload ${tab.title}`, async () => {
        try {
          await chrome.tabs.reload(tab.id);
        } catch {
          showToast("Chrome could not reload this tab");
        }
        scheduleRefresh();
      }),
      rowMenu(`more-${tab.id}`, `More for ${tab.title}`, [
        [
          "Sleep anyway",
          async () => {
            const result = await send("sleepTab", { tabId: tab.id, force: true });
            if (!result?.slept) {
              showToast(result?.reason || result?.error || "This tab could not sleep");
            }
            await refresh();
          },
        ],
      ])
    );
  } else if (tab.canSleep) {
    end.append(
      mini("Sleep", `sleep-${tab.id}`, `Sleep ${tab.title}`, async () => {
        const result = await send("sleepTab", { tabId: tab.id });
        if (!result?.slept) {
          showToast(result?.reason || result?.error || "This tab could not sleep");
        }
        await refresh();
      })
    );
  }

  item.append(favicon(tab.url), title, end);
  return item;
}

function createShelfRow(tab) {
  const item = document.createElement("li");
  item.className = "tab-row";
  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = tab.title;
  const end = document.createElement("span");
  end.className = "tab-end";
  const host = document.createElement("span");
  host.className = "tab-note";
  host.textContent = readableHost(tab.url);
  end.append(
    host,
    mini("Open", `shelf-${tab.id}`, `Open ${tab.title} from the Shelf`, async () => {
      const result = await send("openShelfItem", { itemId: tab.id });
      if (!result?.opened) {
        showToast(result?.error || "This saved tab could not be opened");
      }
    }),
    rowMenu(`shelf-more-${tab.id}`, `More for ${tab.title}`, [
      [
        "Remove from shelf",
        async () => {
          await send("removeShelfItem", { itemId: tab.id });
          showToast(`${tab.title} removed from the Shelf`);
          await refresh();
        },
      ],
    ])
  );
  item.append(favicon(tab.url), title, end);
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
  remove.dataset.key = `domain-${domain}`;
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

// Lists are rebuilt on every refresh (any tab or storage change), so put
// keyboard focus back on the same item instead of dropping it to <body>.
function rebuildKeepingFocus(list, children) {
  const focusedKey = list.contains(document.activeElement)
    ? document.activeElement.dataset.key
    : "";
  list.replaceChildren(...children);
  if (!focusedKey) return;
  const match = [...list.querySelectorAll("[data-key]")].find(
    (element) => element.dataset.key === focusedKey
  );
  if (match && !match.disabled) match.focus();
}

function renderDomains(domains) {
  rebuildKeepingFocus(domainList, domains.map(createDomainChip));
}

function renderShelf() {
  if (!snapshot) return;
  const query = $("#library-search").value.trim().toLocaleLowerCase();
  const all = snapshot.shelfTabs;
  const visible = query
    ? all.filter((item) =>
        `${item.title} ${item.url}`.toLocaleLowerCase().includes(query)
      )
    : all;
  rebuildKeepingFocus(shelfList, visible.map(createShelfRow));
  shelfEmptyState.hidden = visible.length > 0;
  shelfEmptyState.textContent = all.length
    ? "No tab on the Shelf matches that search."
    : "Nothing on the Shelf yet. Move sleeping tabs here to clear the tab bar.";
}

function idleLabel(minutes) {
  return minutes < 60 ? `${minutes} min` : `${minutes / 60} h`;
}

function renderTabStrip(windowTabs = []) {
  const shown = windowTabs.slice(0, MAX_TAB_CELLS);
  const cells = shown.map((tab) => {
    const cell = document.createElement("span");
    cell.className = "tab-cell";
    cell.dataset.state = tab.sleeping ? "sleeping" : "awake";
    if (tab.active) cell.dataset.active = "true";
    return cell;
  });
  if (windowTabs.length > shown.length) {
    const more = document.createElement("span");
    more.className = "tab-more";
    more.textContent = `+${windowTabs.length - shown.length}`;
    cells.push(more);
  }
  tabStrip.replaceChildren(...cells);
}

function render(next) {
  snapshot = next;
  const { settings, current, shelfTabs } = next;
  const rows = next.windowRows || [];
  const asleepHere = rows.filter((row) => row.sleeping).length;

  $("#sleeping-count").textContent = String(asleepHere);
  $("#hero-note").textContent = `of ${rows.length} tab${rows.length === 1 ? "" : "s"} here · ${next.totals.eligible} ready to sleep`;
  $("#hero-note").title = "Ready to sleep counts the tabs of all your windows.";
  // The host of the page in view; empty on a browser page.
  $("#hero-host").textContent = current?.host || "";
  renderTabStrip(next.windowTabs);

  rebuildKeepingFocus(windowList, rows.map(createTabRow));
  const others = next.otherSleeping || [];
  otherHeading.hidden = others.length === 0;
  $("#other-count").textContent = String(others.length);
  otherList.hidden = others.length === 0;
  rebuildKeepingFocus(otherList, others.map(createTabRow));

  setToggle(controls.auto, settings.autoSleep);
  setToggle(controls.deep, settings.deepSleep);
  setToggle(controls.pinned, settings.protectPinned);
  setToggle(controls.audio, settings.protectAudio);
  setToggle(controls.video, settings.protectVideo);
  $("#idle-minutes").value = String(settings.idleMinutes);
  $("#idle-minutes").disabled = !settings.autoSleep;

  const siteAvailable = Boolean(current?.host);
  controls.site.disabled = !siteAvailable;
  $("#site-host").textContent = !siteAvailable
    ? "Unavailable on this page"
    : current.allowRule
      ? `Kept awake by the rule ${current.allowRule}. Remove it in Settings.`
      : current.host;
  setToggle(controls.site, Boolean(current?.allowlisted));

  const waiting = rows.filter((row) => row.notChecked).length;
  $("#window-hint").hidden = waiting === 0;
  $("#window-hint").textContent = `${waiting} tab${waiting === 1 ? " is" : "s are"} waiting for a reload before ${waiting === 1 ? "it" : "they"} can sleep.`;

  $("#shelf-view-count").textContent = String(shelfTabs.length);
  $("#shelf-count").textContent = String(shelfTabs.length);
  $("#wake-all").disabled = next.sleepingTabs.length === 0;
  $("#stash-sleeping").disabled = next.sleepingTabs.length === 0;
  $("#open-all-shelf").disabled = shelfTabs.length === 0;
  $("#export-shelf").disabled = shelfTabs.length === 0;
  // A menu with nothing to do does not open.
  $("#shelf-more").disabled = [
    "#open-all-shelf",
    "#export-shelf",
    "#stash-sleeping",
  ].every((selector) => $(selector).disabled);
  renderDomains(settings.allowlist);
  renderShelf();
}

async function refresh() {
  clearTimeout(refreshTimer);
  try {
    const result = await send("snapshot");
    if (!result?.ok) throw new Error(result?.error || "Could not read tab state");
    render(result);
  } catch (error) {
    windowList.replaceChildren();
    const line = document.createElement("li");
    line.className = "sheet-line";
    line.textContent = "TabTuck could not read your tabs. Close and reopen it.";
    windowList.append(line);
    showToast(error.message || "TabTuck could not connect");
  }
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 80);
}

function selectView(tab) {
  viewTabs.forEach((candidate) => {
    const selected = candidate === tab;
    candidate.setAttribute("aria-selected", String(selected));
    candidate.tabIndex = selected ? 0 : -1;
    document.getElementById(candidate.getAttribute("aria-controls")).hidden = !selected;
  });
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

$("#library-search").addEventListener("input", renderShelf);


// "···" menus: real buttons, arrow keys move, Escape (on the menu or on its
// button) or a click outside closes it, and focus goes back to the button.
let openMenu = null;

function closeMenu(returnFocus = true) {
  if (!openMenu) return;
  const { trigger, menu } = openMenu;
  openMenu = null;
  menu.hidden = true;
  trigger.setAttribute("aria-expanded", "false");
  if (returnFocus && trigger.isConnected) trigger.focus();
}

function wireMenu(trigger, menu) {
  const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
  const open = () => {
    closeMenu(false);
    if (!items().some((item) => !item.disabled)) return;
    openMenu = { trigger, menu };
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    items().find((item) => !item.disabled)?.focus();
  };
  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    if (openMenu?.menu === menu) closeMenu();
    else open();
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openMenu?.menu === menu) {
      event.preventDefault();
      closeMenu();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const enabled = items().filter((item) => !item.disabled);
    const index = enabled.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      enabled[(index + step + enabled.length) % enabled.length]?.focus();
    } else if (event.key === "Tab") {
      closeMenu(false);
    }
  });
  menu.addEventListener("click", (event) => {
    if (event.target.closest('[role="menuitem"]')) closeMenu();
  });
}

document.addEventListener("click", (event) => {
  if (openMenu && !openMenu.menu.contains(event.target)) closeMenu(false);
});

wireMenu($("#shelf-more"), $("#shelf-menu"));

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
  if (snapshot.current.allowRule) {
    // A broader never-sleep entry keeps this site awake; this switch cannot
    // change that, so it stays on and says where to change it.
    showToast(`Kept awake by the rule ${snapshot.current.allowRule}. Remove it in Settings.`);
    return;
  }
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
  selectView(document.getElementById("shelf-view-tab"));
});

// The Shelf closes tabs, so this list is the only copy of those addresses.
$("#export-shelf").addEventListener("click", async () => {
  const items = snapshot?.shelfTabs || [];
  if (!items.length) return;
  const text = items.map((item) => `${item.title} — ${item.url}`).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast(
      `${items.length} Shelf tab${items.length === 1 ? "" : "s"} copied`
    );
  } catch {
    showToast("Chrome blocked the copy · click the panel and try again");
  }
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
