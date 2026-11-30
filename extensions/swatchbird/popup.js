const HISTORY_KEY = "swatchbird-history";
const hero = document.getElementById("hero");
const statusText = document.getElementById("status");
const pageHost = document.getElementById("page-host");
const hexInput = document.getElementById("hex");
const whiteRatio = document.getElementById("white-ratio");
const blackRatio = document.getElementById("black-ratio");
const whiteUse = document.getElementById("white-use");
const blackUse = document.getElementById("black-use");
const sampleWhite = document.getElementById("sample-white");
const sampleBlack = document.getElementById("sample-black");
const historyWord = document.getElementById("history-word");
const matches = document.getElementById("matches");
const historyRoot = document.getElementById("history");
const toast = document.getElementById("toast");

let current = "#547AF7";
let history = [];
let activeTabId = null;
let toastTimer = null;
let matchRun = 0;

function setStatus(state, label) {
  hero.dataset.state = state;
  statusText.textContent = label;
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current tab";
  } catch {
    return "Current tab";
  }
}

function normalizeHex(value) {
  const input = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(input)) {
    return `#${input
      .split("")
      .map((character) => character + character)
      .join("")
      .toUpperCase()}`;
  }
  return /^[0-9a-f]{6}$/i.test(input) ? `#${input.toUpperCase()}` : null;
}

function rgb(hex) {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16)
  ];
}

function luminance(hex) {
  const channels = rgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first, second) {
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-open"), 1800);
}

function renderHistory() {
  historyRoot.replaceChildren();
  document.getElementById("clear-history").disabled = !history.length;
  // The swatches need no caption; the word only stands in for an empty row.
  historyWord.textContent = "Picked colours will appear here.";
  historyWord.hidden = history.length > 0;
  if (!history.length) return;
  history.forEach((hex) => {
    const button = document.createElement("button");
    button.className = "history-swatch";
    button.type = "button";
    button.style.backgroundColor = hex;
    button.dataset.hex = hex;
    button.setAttribute("aria-label", `Select ${hex}`);
    button.setAttribute("aria-pressed", String(hex === current));
    button.title = hex;
    historyRoot.appendChild(button);
  });
}

// Updates which swatch is pressed without rebuilding the buttons, so a
// focused swatch keeps its focus.
function markCurrentSwatch() {
  historyRoot.querySelectorAll("button[data-hex]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.hex === current));
  });
}

function hintLine(text) {
  const line = document.createElement("p");
  line.className = "hint";
  line.textContent = text;
  return line;
}

function renderMatches(variables, problem, more = 0) {
  matches.replaceChildren();
  if (problem) {
    matches.appendChild(hintLine(problem));
    return;
  }
  if (!variables.length) {
    matches.appendChild(hintLine("No root-level variable on this page has this colour."));
    return;
  }
  variables.forEach(({ name, value }) => {
    const row = document.createElement("div");
    row.className = "trow";
    const code = document.createElement("code");
    code.className = "mono";
    code.textContent = name;
    code.title = `${name}: ${value}`;
    const label = document.createElement("span");
    label.className = "match-label";
    const raw = document.createElement("span");
    raw.className = "match-value mono";
    raw.textContent = value;
    label.append(code, raw);
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "mini";
    copy.textContent = "Copy";
    copy.setAttribute("aria-label", `Copy var(${name})`);
    copy.addEventListener("click", () => copyText(`var(${name})`));
    row.append(label, copy);
    matches.appendChild(row);
  });
  if (more) matches.appendChild(hintLine(`And ${more} more with the same colour.`));
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(`${value} copied`);
  } catch {
    showToast("Chrome blocked the copy · click the panel and try again");
  }
}
// The tab can change while the side panel stays open, so the tab is read
// again before every lookup instead of once at open.
async function refreshActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab && Number.isInteger(tab.id) ? tab.id : null;
    pageHost.textContent = host((tab && tab.url) || "");
  } catch {
    activeTabId = null;
  }
}

// Runs in the page. Each root custom property is resolved by the browser
// itself: drawn on a 1×1 canvas and read back as sRGB, so oklch(), lab() and
// color() values compare correctly. Values that are not a colour, or that
// are not fully opaque, are skipped.
function readRootVariables(targetHex) {
  const rootStyle = getComputedStyle(document.documentElement);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  function asHex(value) {
    if (!value || /var\(|currentcolor|inherit|initial|unset/i.test(value)) return null;
    if (!CSS.supports("color", value)) return null;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#000";
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    if (alpha < 255) return null;
    return `#${[red, green, blue]
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`;
  }

  // The first 8 matches are listed; the rest are only counted.
  const found = [];
  let more = 0;
  for (let index = 0; index < rootStyle.length; index += 1) {
    const name = rootStyle[index];
    if (!name.startsWith("--")) continue;
    const value = rootStyle.getPropertyValue(name).trim();
    if (asHex(value) !== targetHex) continue;
    if (found.length < 8) found.push({ name, value });
    else more += 1;
  }
  return { found, more };
}

async function findVariables(hex) {
  const run = ++matchRun;
  await refreshActiveTab();
  if (run !== matchRun || hex !== current) return;
  if (activeTabId === null) {
    renderMatches([], "There is no page in this tab to read.");
    return;
  }
  let result = [];
  let more = 0;
  let note = "";
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: readRootVariables,
      args: [hex]
    });
    result = injection?.result?.found || [];
    more = injection?.result?.more || 0;
  } catch {
    note = "Swatchbird cannot read this page. Chrome blocks its own pages, and other tabs need a click on the toolbar icon first.";
  }
  // Ignore an answer that arrives after a newer pick.
  if (run !== matchRun || hex !== current) return;
  renderMatches(result, note, more);
}

function paintHero() {
  const onWhite = contrast(current, "#FFFFFF");
  const onBlack = contrast(current, "#000000");
  hero.style.setProperty("--ac-ink", current);
  hero.style.setProperty("--on-ac", onBlack >= onWhite ? "#000" : "#fff");
  // The verdict is decided from the same rounded figure that is shown, so
  // "4.50" never reads "Large text only".
  const shownWhite = Number(onWhite.toFixed(2));
  const shownBlack = Number(onBlack.toFixed(2));
  whiteRatio.textContent = shownWhite.toFixed(2);
  blackRatio.textContent = shownBlack.toFixed(2);
  goodFor(whiteUse, shownWhite);
  goodFor(blackUse, shownBlack);
  sampleWhite.style.color = current;
  sampleBlack.style.color = current;
  setStatus("ok", "");
}

// WCAG 2: 4.5 for body text, 3 for large text, 7 for AAA.
function goodFor(cell, ratio) {
  cell.replaceChildren(ratio >= 4.5 ? "All text" : ratio >= 3 ? "Large text only" : "Not for text");
  if (ratio >= 7) {
    const aaa = document.createElement("span");
    aaa.className = "aaa";
    aaa.textContent = "AAA";
    cell.append(aaa);
  }
}

async function selectColor(value, save = true) {
  const normalized = normalizeHex(value);
  if (!normalized) {
    setStatus("issue", "Invalid hex");
    hexInput.setAttribute("aria-invalid", "true");
    return false;
  }

  current = normalized;
  hexInput.value = current;
  hexInput.removeAttribute("aria-invalid");
  paintHero();

  if (save) {
    history = [current, ...history.filter((item) => item !== current)].slice(0, 7);
    await chrome.storage.local.set({ [HISTORY_KEY]: history });
    renderHistory();
  } else {
    markCurrentSwatch();
  }
  findVariables(current);
  return true;
}

document.getElementById("pick").addEventListener("click", async () => {
  if (!("EyeDropper" in window)) {
    setStatus("issue", "Unsupported");
    showToast("This Chrome version has no eyedropper");
    return;
  }
  setStatus("busy", "Pick a pixel");
  try {
    const result = await new EyeDropper().open();
    await selectColor(result.sRGBHex);
  } catch (error) {
    // Escape rejects with AbortError; anything else is a real failure.
    if (error?.name === "AbortError") {
      setStatus("ok", "Cancelled");
    } else {
      setStatus("issue", "Pick failed");
      showToast("The colour could not be picked");
    }
  }
});

document.getElementById("copy").addEventListener("click", () => copyText(current));

hexInput.addEventListener("change", () => selectColor(hexInput.value));
hexInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    selectColor(hexInput.value);
  }
});

// Choosing a recent colour selects it; the history keeps its order.
historyRoot.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-hex]");
  if (!button) return;
  const hex = button.dataset.hex;
  // Selecting a recent colour does not reorder the history.
  await selectColor(hex, false);
  historyRoot.querySelector(`button[data-hex="${hex}"]`)?.focus();
});

document.getElementById("clear-history").addEventListener("click", async () => {
  history = [];
  await chrome.storage.local.remove(HISTORY_KEY);
  renderHistory();
  // Clear disappears with the history; keep focus on a real control.
  document.getElementById("pick").focus();
  showToast("Colour history cleared");
});

// Follow the tab in view while the side panel stays open.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});
chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId === null || activeInfo.windowId === panelWindowId) {
    findVariables(current);
  }
});
// A new page loading in the tab in view has its own variables.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab.active) return;
  if (panelWindowId !== null && tab.windowId !== panelWindowId) return;
  findVariables(current);
});

async function init() {
  await refreshActiveTab();
  const stored = await chrome.storage.local.get(HISTORY_KEY);
  history = Array.isArray(stored[HISTORY_KEY])
    ? stored[HISTORY_KEY].filter((item) => normalizeHex(String(item)))
    : [];
  current = normalizeHex(history[0] || current) || current;
  renderHistory();
  await selectColor(current, false);
}

init();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
