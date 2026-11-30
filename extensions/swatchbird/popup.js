const HISTORY_KEY = "swatchbird-history";
const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const swatch = document.getElementById("swatch");
const hexInput = document.getElementById("hex");
const whiteRatio = document.getElementById("white-ratio");
const blackRatio = document.getElementById("black-ratio");
const matches = document.getElementById("matches");
const matchNote = document.getElementById("match-note");
const historyRoot = document.getElementById("history");
const toast = document.getElementById("toast");

let current = "#547AF7";
let history = [];
let activeTabId = null;
let toastTimer = null;

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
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
  if (!history.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = "Picked colours will appear here.";
    historyRoot.appendChild(empty);
    return;
  }
  history.forEach((hex) => {
    const button = document.createElement("button");
    button.className = "history-swatch";
    button.type = "button";
    button.style.backgroundColor = hex;
    button.dataset.hex = hex;
    button.setAttribute("aria-label", `Select ${hex}`);
    button.title = hex;
    historyRoot.appendChild(button);
  });
}

function renderMatches(variables) {
  matches.replaceChildren();
  if (!variables.length) {
    const empty = document.createElement("span");
    empty.className = "no-match";
    empty.textContent = "No matching root CSS variable";
    matches.appendChild(empty);
    matchNote.textContent = "No design token matched";
    return;
  }
  variables.forEach(({ name, value }) => {
    const row = document.createElement("div");
    row.className = "match-item";
    const code = document.createElement("code");
    code.textContent = name;
    const raw = document.createElement("span");
    raw.textContent = value;
    row.append(code, raw);
    matches.appendChild(row);
  });
  matchNote.textContent = `${variables.length} matching token${variables.length === 1 ? "" : "s"}`;
}

async function findVariables(hex) {
  if (activeTabId === null) {
    renderMatches([]);
    return;
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: (targetHex) => {
        const rootStyle = getComputedStyle(document.documentElement);
        const probe = document.createElement("span");
        probe.style.position = "fixed";
        probe.style.pointerEvents = "none";
        probe.style.opacity = "0";
        (document.body || document.documentElement).appendChild(probe);

        function asHex(value) {
          probe.style.color = "";
          probe.style.color = value;
          if (!probe.style.color) return null;
          const computed = getComputedStyle(probe).color;
          const numbers = computed.match(/\d+(?:\.\d+)?/g);
          if (!numbers || numbers.length < 3) return null;
          return `#${numbers
            .slice(0, 3)
            .map((number) =>
              Math.round(Number(number)).toString(16).padStart(2, "0")
            )
            .join("")
            .toUpperCase()}`;
        }

        const found = [];
        for (let index = 0; index < rootStyle.length; index += 1) {
          const name = rootStyle[index];
          if (!name.startsWith("--")) continue;
          const value = rootStyle.getPropertyValue(name).trim();
          if (asHex(value) === targetHex) found.push({ name, value });
          if (found.length === 8) break;
        }
        probe.remove();
        return found;
      },
      args: [hex]
    });
    renderMatches(result || []);
  } catch {
    renderMatches([]);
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
  swatch.style.backgroundColor = current;
  swatch.style.transform = "scale(0.92)";
  requestAnimationFrame(() => {
    swatch.style.transform = "scale(1)";
  });

  const onWhite = contrast(current, "#FFFFFF");
  const onBlack = contrast(current, "#000000");
  whiteRatio.textContent = `${onWhite.toFixed(2)}:1`;
  blackRatio.textContent = `${onBlack.toFixed(2)}:1`;
  document.querySelector(".light-card .sample-text").style.color = current;
  document.querySelector(".dark-card .sample-text").style.color = current;
  setStatus(
    onWhite >= 4.5 || onBlack >= 4.5 ? "ok" : "issue",
    onWhite >= 4.5 || onBlack >= 4.5 ? "AA option" : "Low contrast"
  );

  if (save) {
    history = [current, ...history.filter((item) => item !== current)].slice(0, 7);
    await chrome.storage.local.set({ [HISTORY_KEY]: history });
    renderHistory();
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

document.getElementById("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(current);
    showToast(`${current} copied`);
  } catch {
    showToast("Chrome blocked the copy · click the panel and try again");
  }
});

hexInput.addEventListener("change", () => selectColor(hexInput.value));
hexInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    selectColor(hexInput.value);
  }
});

historyRoot.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-hex]");
  if (button) selectColor(button.dataset.hex, false);
});

document.getElementById("clear-history").addEventListener("click", async () => {
  history = [];
  await chrome.storage.local.remove(HISTORY_KEY);
  renderHistory();
  showToast("Colour history cleared");
});

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab && Number.isInteger(tab.id) ? tab.id : null;
  const stored = await chrome.storage.local.get(HISTORY_KEY);
  history = Array.isArray(stored[HISTORY_KEY]) ? stored[HISTORY_KEY] : [];
  renderHistory();
  await selectColor(history[0] || current, false);
}

init();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
