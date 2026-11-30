(function () {
  const params = new URLSearchParams(location.search);
  const fallback = {
    url: params.get("uri") || "",
    title: params.get("title") || "",
    favicon: params.get("favicon") || "",
  };
  let details = fallback;
  let waking = false;
  let faviconRenderId = 0;

  const card = document.querySelector(".t-modal");
  const wakeButton = document.getElementById("wake");
  const keepButton = document.getElementById("wake-keep");
  const wakeLabel = document.getElementById("wake-label");
  const error = document.getElementById("error");
  const faviconLink = document.getElementById("favicon");
  const faviconImage = document.getElementById("site-favicon");
  const fallbackIcon = chrome.runtime.getURL("icons/icon-128.png");
  const faviconSize = 32;
  // Hidden tabs get throttled, so a background-parked page can need well over
  // a second to fetch and decode; the discard waits for this to settle.
  const faviconPrepareTimeoutMs = 4000;

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url;
    }
  }

  // Chrome's own favicon cache: no network, no cookies, so it still works for
  // icons the site only serves to logged-in or non-extension requests.
  function cachedFaviconFor(pageUrl) {
    if (!/^https?:/i.test(pageUrl || "")) return "";
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", String(faviconSize));
    return url.toString();
  }

  // Image.decode() waits for a rendered frame, which a hidden tab may not
  // produce before the discard, so decode off the rendering pipeline instead.
  async function drawableFrom(blob) {
    try {
      return { source: await createImageBitmap(blob), release() {} };
    } catch {
      // createImageBitmap rejects SVG blobs; an <img> load event handles them.
      const objectUrl = URL.createObjectURL(blob);
      const image = new Image();
      try {
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new Error("The site favicon could not be decoded"));
          image.src = objectUrl;
        });
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        throw error;
      }
      return { source: image, release: () => URL.revokeObjectURL(objectUrl) };
    }
  }

  async function composeSleepingFavicon(iconUrl) {
    const response = await fetch(iconUrl);
    if (!response.ok) throw new Error("The site favicon could not be loaded");

    const drawable = await drawableFrom(await response.blob());
    try {
      const canvas = document.createElement("canvas");
      canvas.width = faviconSize;
      canvas.height = faviconSize;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");

      // The site's icon sits in an indigo ring that opens at the top right,
      // and a crescent sits in the opening. Drawn for a 32px canvas.
      const ringColour = "#5b5bd6";
      const centreX = 15;
      const centreY = 17;
      context.save();
      context.beginPath();
      context.arc(centreX, centreY, 9.5, 0, Math.PI * 2);
      context.clip();
      context.globalAlpha = 0.85;
      context.drawImage(drawable.source, centreX - 9.5, centreY - 9.5, 19, 19);
      context.restore();

      context.strokeStyle = ringColour;
      context.lineWidth = 2.6;
      context.beginPath();
      context.arc(centreX, centreY, 12.8, 0, Math.PI * 2);
      context.stroke();

      context.globalCompositeOperation = "destination-out";
      context.beginPath();
      context.arc(25, 7, 9, 0, Math.PI * 2);
      context.fill();
      context.globalCompositeOperation = "source-over";

      const moonSize = 15;
      const moonLayer = document.createElement("canvas");
      moonLayer.width = moonSize;
      moonLayer.height = moonSize;
      const pen = moonLayer.getContext("2d");
      pen.fillStyle = ringColour;
      pen.beginPath();
      pen.arc(moonSize * 0.46, moonSize * 0.54, moonSize * 0.42, 0, Math.PI * 2);
      pen.fill();
      pen.globalCompositeOperation = "destination-out";
      pen.beginPath();
      pen.arc(moonSize * 0.68, moonSize * 0.34, moonSize * 0.36, 0, Math.PI * 2);
      pen.fill();
      context.drawImage(moonLayer, 17.5, -0.5);

      return canvas.toDataURL("image/png");
    } finally {
      drawable.release();
    }
  }

  async function composeWithTimeout(icon) {
    let timeoutId;
    try {
      return await Promise.race([
        composeSleepingFavicon(icon),
        new Promise((resolve) => {
          timeoutId = setTimeout(() => resolve(""), faviconPrepareTimeoutMs);
        }),
      ]);
    } catch {
      return "";
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function prepareTabFavicon(icon, pageUrl, renderId) {
    // The tab favicon only ever shows a moon-tagged icon: Chrome stores the
    // last icon a page installs and shows it for the discarded tab, so an
    // untagged site icon installed even briefly can stick. The static
    // icons/sleeping-32.png in the HTML covers every failure here.
    const sources = [...new Set([icon, cachedFaviconFor(pageUrl)].filter(Boolean))];
    for (const source of sources) {
      if (renderId !== faviconRenderId) return;
      const taggedIcon = await composeWithTimeout(source);
      if (taggedIcon) {
        if (renderId === faviconRenderId) faviconLink.href = taggedIcon;
        return;
      }
    }
  }

  function render(next) {
    details = { ...fallback, ...next };
    const host = hostOf(details.url);
    const title = details.title || host || "This tab is asleep";
    const icon = details.favicon || "";
    const renderId = ++faviconRenderId;

    document.title = title;
    faviconImage.src = icon || cachedFaviconFor(details.url) || fallbackIcon;
    document.getElementById("site-title").textContent = title;
    document.getElementById("site-host").textContent = host;
    keepButton.disabled = !host;
    return prepareTabFavicon(icon, details.url, renderId);
  }

  faviconImage.addEventListener(
    "error",
    () => {
      // Only the card image — prepareTabFavicon owns the tab favicon, and
      // overwriting the link here could clobber a tagged icon that already
      // landed (or lands a moment later).
      faviconImage.src = fallbackIcon;
    },
    { once: true }
  );

  function syncVisibility() {
    document.body.classList.toggle(
      "is-visible",
      document.visibilityState === "visible"
    );
  }

  async function wake(type) {
    if (waking || !details.url) return;
    waking = true;
    wakeButton.disabled = true;
    keepButton.disabled = true;
    wakeLabel.textContent = "Waking…";
    error.textContent = "";
    card.classList.remove("is-open");
    card.classList.add("is-closing");

    const closeMs =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--modal-close-dur"
        )
      ) || 150;
    await new Promise((resolve) => setTimeout(resolve, closeMs));

    try {
      const result = await chrome.runtime.sendMessage({ type });
      if (!result?.woke) throw new Error(result?.error || "The page could not be restored");
    } catch (wakeError) {
      waking = false;
      wakeButton.disabled = false;
      keepButton.disabled = !hostOf(details.url);
      wakeLabel.textContent = "Wake this tab";
      card.classList.remove("is-closing");
      card.classList.add("is-open");
      error.textContent = wakeError.message || "The page could not be restored";
    }
  }

  void render(fallback);
  syncVisibility();
  requestAnimationFrame(() => card.classList.add("is-open"));

  chrome.runtime
    .sendMessage({ type: "getSleepDetails" })
    .then(async (result) => {
      await render(result?.details || fallback);
      if (!details.url) {
        wakeButton.disabled = true;
        keepButton.disabled = true;
        error.textContent = "The original address is missing. You can close this tab.";
        return;
      }
      // Grace period so Chrome registers the tagged favicon before the
      // background discards this tab — 75ms was sometimes too short and the
      // discard snapshot kept the untagged icon.
      await new Promise((resolve) => setTimeout(resolve, 250));
      await chrome.runtime.sendMessage({ type: "sleepSurfaceReady" });
    })
    .catch(() => {
      if (!details.url) {
        wakeButton.disabled = true;
        keepButton.disabled = true;
        error.textContent = "TabTuck could not find the original page.";
      }
    });

  document.addEventListener("visibilitychange", syncVisibility);
  wakeButton.addEventListener("click", () => wake("wakeMe"));
  keepButton.addEventListener("click", () => wake("wakeAndKeep"));
})();
