// Shared by every MakeWaves extension page; each folder carries its own copy.
// These extensions are loaded unpacked, so Chrome never updates them. This
// reads the version of the same extension on GitHub and, only when it is
// newer, shows a short note under the hero with the download link.
// The folder name comes from <meta name="mw-update" content="<folder>">.
(() => {
  const REPO = "https://raw.githubusercontent.com/makewavesbe/chrome-extensions/main";
  const DOWNLOAD = "https://github.com/makewavesbe/chrome-extensions/raw/main/dist";
  const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
  const TIMEOUT_MS = 5000;
  const CACHE_KEY = "mw-update";
  const HIDDEN_KEY = "mw-update-hidden";

  const slug = document.querySelector('meta[name="mw-update"]')?.content;
  if (!slug || typeof chrome === "undefined" || !chrome.runtime?.getManifest) return;
  const installed = chrome.runtime.getManifest().version;

  // "0.10.0" > "0.9.2": compare each number, missing parts count as 0.
  function newer(a, b) {
    const x = String(a).split(".").map(Number);
    const y = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (Number.isNaN(d)) return false;
      if (d) return d > 0;
    }
    return false;
  }

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Without storage it simply checks again next time.
    }
  }

  async function latestVersion() {
    const cached = read(CACHE_KEY);
    if (cached && Date.now() - cached.at < CHECK_EVERY_MS) return cached.version;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${REPO}/extensions/${slug}/manifest.json`, {
        cache: "no-cache",
        credentials: "omit",
        signal: controller.signal
      });
      if (!response.ok) return cached?.version || null;
      const version = (await response.json()).version;
      if (typeof version !== "string") return null;
      write(CACHE_KEY, { at: Date.now(), version });
      return version;
    } catch {
      // Offline or GitHub unreachable: say nothing.
      return cached?.version || null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Chrome reads an unpacked extension's manifest only when it loads it, but
  // its pages come fresh from disk. A newer version on disk means the files
  // are already updated and only Chrome has to load them.
  async function versionOnDisk() {
    try {
      const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
      return (await response.json()).version || null;
    } catch {
      return null;
    }
  }

  function show(version, onDisk) {
    const hero = document.querySelector(".hero");
    if (!hero || document.querySelector(".update-note")) return;
    const note = document.createElement("div");
    note.className = onDisk ? "update-note is-quiet" : "update-note";
    note.setAttribute("role", "status");

    const text = document.createElement("p");
    const title = document.createElement("strong");
    // Only Reload on the extension's card loads new code: a Chrome restart
    // rereads the manifest but keeps running the stored background worker.
    // Reloading closes the extension's own open pages, which for TabTuck are
    // the sleeping tabs, so TabTuck asks to wake them first.
    const how = slug === "tabtuck"
      ? "press Wake all, then Reload TabTuck at chrome://extensions"
      : "press Reload on its card at chrome://extensions";
    if (onDisk) {
      // The files are already new; Chrome only has to load them. One line.
      title.textContent = `${version} is ready`;
      const line = document.createElement("span");
      line.textContent = ` · ${how}`;
      text.append(title, line);
    } else {
      title.textContent = `Version ${version} is out`;
      const line = document.createElement("span");
      line.textContent = `You have ${installed}. Unzip it over this folder, then ${how}.`;
      text.append(title, line);
    }

    const download = document.createElement("a");
    download.className = "update-get";
    download.href = `${DOWNLOAD}/${slug}.zip`;
    download.target = "_blank";
    download.rel = "noopener";
    download.textContent = "Download";

    const close = document.createElement("button");
    close.type = "button";
    close.className = "update-x";
    close.setAttribute("aria-label", `Hide the note about version ${version}`);
    close.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
    close.addEventListener("click", () => {
      write(HIDDEN_KEY, version);
      note.remove();
    });

    note.append(text);
    if (!onDisk) note.append(download);
    note.append(close);
    hero.after(note);
  }

  Promise.all([versionOnDisk(), latestVersion()]).then(([disk, latest]) => {
    let version = null;
    let onDisk = false;
    if (disk && newer(disk, installed)) {
      version = disk;
      onDisk = true;
    }
    if (latest && newer(latest, version || installed) && !(disk && !newer(latest, disk))) {
      version = latest;
      onDisk = false;
    }
    if (!version) return;
    // Hiding the note hides it for that version only, not for the next one.
    if (read(HIDDEN_KEY) === version) return;
    const render = () => show(version, onDisk);
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", render, { once: true });
    } else {
      render();
    }
  });
})();
