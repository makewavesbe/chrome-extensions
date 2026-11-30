const hero = document.getElementById("hero");
const statusText = document.getElementById("status");
const pageHost = document.getElementById("page-host");
const pageHeight = document.getElementById("page-height");
const frameCount = document.getElementById("frame-count");
const framesGraphic = document.getElementById("frames");
const detailLabel = document.getElementById("detail");
const miniature = document.getElementById("miniature");
const miniFrames = document.getElementById("mini-frames");
const resultImage = document.getElementById("result-image");
const captureButton = document.getElementById("capture");
const downloadButton = document.getElementById("download");
const againButton = document.getElementById("again");

const MAX_OUTPUT_EDGE = 30_000;
const MAX_OUTPUT_PIXELS = 120_000_000;
const MAX_FRAMES = 200;
// captureVisibleTab is limited to two calls per second by Chrome.
const SETTLE_MS = 600;

let tab = null;
let metrics = null;
let outputUrl = "";
let capturing = false;
let readRun = 0;

// The sheet says one thing at a time: a status line and a grey line under it.
function setStatus(state, label, detail) {
  hero.dataset.state = state;
  statusText.textContent = label;
  if (detail !== undefined) detailLabel.textContent = detail;
}

class CaptureError extends Error {
  constructor(title, hint) {
    super(title);
    this.hint = hint;
  }
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current tab";
  } catch {
    return "Current tab";
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function showError(title, hint = "") {
  setStatus("issue", title, hint);
  captureButton.disabled = !metrics || Boolean(metrics.innerScroller);
}

// ---------- Page miniature ----------
// A box with the page's real aspect ratio, one segment per frame. Each
// segment shows its captured frame as it arrives; afterwards the stitched
// image replaces them.
const MINI_WIDTH = 96;
const MINI_MAX_HEIGHT = 280;

function sizeMiniature(width, height) {
  const ratio = height / Math.max(1, width);
  const full = Math.round(MINI_WIDTH * ratio);
  miniature.style.setProperty("--mini-h", `${Math.max(40, Math.min(full, MINI_MAX_HEIGHT))}px`);
  miniFrames.style.height = `${Math.max(40, full)}px`;
  miniature.classList.toggle("is-capped", full > MINI_MAX_HEIGHT);
}

// captured: [{ url, scrollY }], viewport and total heights in page px.
function renderMiniature(totalHeight, viewportHeight, captured, total) {
  const segments = [];
  const scale = (value) => `${(value / Math.max(1, totalHeight)) * 100}%`;
  let nextY = 0;
  for (let index = 0; index < total; index += 1) {
    const frame = captured[index];
    const top = frame ? frame.scrollY : Math.min(nextY, Math.max(0, totalHeight - viewportHeight));
    nextY = top + viewportHeight;
    const segment = document.createElement("span");
    segment.className = "mini-frame";
    segment.style.top = scale(top);
    segment.style.height = scale(Math.min(viewportHeight, totalHeight));
    if (frame) {
      segment.dataset.state = "done";
      segment.style.backgroundImage = `url("${frame.url}")`;
    }
    segments.push(segment);
  }
  miniFrames.replaceChildren(...segments);
}

function resetMiniature() {
  miniFrames.replaceChildren();
  resultImage.hidden = true;
  miniFrames.hidden = false;
  miniature.disabled = true;
  miniature.setAttribute("aria-label", "Page miniature");
}

function safeFilename(text) {
  const cleaned = text
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return `${cleaned || "full-page"}-${new Date().toISOString().slice(0, 10)}.png`;
}

function frameTotal(height, viewportHeight) {
  return Math.max(1, Math.ceil(height / Math.max(1, viewportHeight)));
}

// The hero graphic: one segment per frame, `done` of them filled.
function renderFrames(total, done) {
  const count = Math.min(total, 60);
  if (framesGraphic.children.length !== count) {
    framesGraphic.replaceChildren(
      ...Array.from({ length: count }, () => {
        const segment = document.createElement("span");
        segment.className = "frame";
        return segment;
      })
    );
  }
  framesGraphic.classList.toggle("is-dense", count > 24);
  const filled = Math.round((done / Math.max(1, total)) * count);
  [...framesGraphic.children].forEach((segment, index) => {
    segment.dataset.state = index < filled ? "done" : "";
  });
  const percent = Math.round((done / Math.max(1, total)) * 100);
  framesGraphic.setAttribute("aria-valuenow", String(percent));
  framesGraphic.setAttribute("aria-valuetext", `${done} of ${total} frames captured`);
  frameCount.textContent = `${total} ${total === 1 ? "frame" : "frames"}`;
}

function clearFrames() {
  framesGraphic.replaceChildren();
  frameCount.textContent = "";
}

function releaseOutput() {
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = "";
  resultImage.removeAttribute("src");
  resetMiniature();
}

// Runs in the page. Removes what a capture added. Without arguments it uses
// the scroll position the capture stored, so a capture interrupted by a
// closed popup can be cleaned up later. Background.js holds a copy.
function restoreInPage(x, y) {
  const style = document.getElementById("tallframe-capture-style");
  const marked = document.querySelectorAll("[data-tallframe-fixed]");
  if (!style && !marked.length) return false;
  const scrollX = Number.isFinite(x) ? x : Number(style?.dataset.scrollX);
  const scrollY = Number.isFinite(y) ? y : Number(style?.dataset.scrollY);
  style?.remove();
  for (const element of marked) delete element.dataset.tallframeFixed;
  if (Number.isFinite(scrollX) && Number.isFinite(scrollY)) window.scrollTo(scrollX, scrollY);
  return true;
}

// Runs in the page: size of the document and whether it scrolls at all.
function measurePage() {
  const root = document.documentElement;
  const body = document.body;
  const scroller = document.scrollingElement || root;
  const viewportHeight = window.innerHeight;
  const documentScrolls = scroller.scrollHeight > viewportHeight + 1;

  // A page whose window does not scroll but whose content scrolls inside
  // body or a full-height div cannot be captured by scrolling the window.
  let innerScroller = null;
  if (!documentScrolls) {
    for (const element of [body, ...document.querySelectorAll("body *")]) {
      if (!element) continue;
      if (element.clientHeight < viewportHeight * 0.5) continue;
      if (element.scrollHeight <= element.clientHeight + 40) continue;
      const overflow = getComputedStyle(element).overflowY;
      if (!/(auto|scroll|overlay)/.test(overflow)) continue;
      innerScroller = {
        tag: element.tagName.toLowerCase(),
        height: element.scrollHeight
      };
      break;
    }
  }

  return {
    width: Math.max(root.scrollWidth, root.clientWidth),
    height: Math.max(scroller.scrollHeight, root.clientHeight),
    viewportWidth: window.innerWidth,
    viewportHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    innerScroller
  };
}

async function readPage() {
  if (capturing) return;
  const run = ++readRun;
  let activeTab = null;
  try {
    [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    activeTab = null;
  }
  if (run !== readRun) return;
  tab = activeTab || null;
  metrics = null;
  captureButton.disabled = true;
  pageHeight.textContent = "—";
  clearFrames();
  pageHost.textContent = host((tab && tab.url) || "");

  if (!tab || !Number.isInteger(tab.id) || !/^https?:|^file:/.test(tab.url || "")) {
    resetMiniature();
    setStatus("empty", "Chrome does not allow captures of this page.", "Open a regular website and capture it there.");
    return;
  }

  setStatus("busy", "Reading page", "");
  try {
    // A capture that was cut off (the popup closed mid-way) can leave its
    // style behind; put the page back before measuring it.
    const [{ result: restored }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: restoreInPage,
      args: [null, null]
    });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: measurePage
    });
    if (run !== readRun) return;
    metrics = result;
    resetMiniature();

    if (metrics.innerScroller) {
      pageHeight.textContent = "—";
      setStatus(
        "issue",
        "This page scrolls inside a box, not the window.",
        "Tallframe can only capture pages whose window scrolls; here it would save just what is on screen."
      );
      return;
    }

    pageHeight.textContent = `${metrics.height.toLocaleString()} px`;
    const frames = frameTotal(metrics.height, metrics.viewportHeight);
    renderFrames(frames, 0);
    sizeMiniature(metrics.viewportWidth, metrics.height);
    renderMiniature(metrics.height, metrics.viewportHeight, [], frames);
    captureButton.disabled = false;
    if (restored) {
      setStatus("ok", "An interrupted capture had left this page changed. It is put back.", "Ready to capture again; nothing leaves this browser.");
    } else {
      setStatus("ok", `Ready to capture ${frames} ${frames === 1 ? "frame" : "frames"}.`, "Leave the tab alone while it scrolls. Nothing leaves this browser.");
    }
  } catch {
    if (run !== readRun) return;
    showError("Chrome would not let Tallframe read this page.", "Click the toolbar icon on the page and try again.");
  }
}

async function preparePage(scrollX, scrollY) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [scrollX, scrollY],
    func: (originalX, originalY) => {
      const style = document.createElement("style");
      style.id = "tallframe-capture-style";
      // Kept on the element so a later open can put the page back.
      style.dataset.scrollX = String(originalX);
      style.dataset.scrollY = String(originalY);
      style.textContent = `
        html { scroll-behavior: auto !important; }
        [data-tallframe-fixed="hidden"] { visibility: hidden !important; }
      `;
      document.documentElement.append(style);

      window.scrollTo(0, 0);
      const fixedElements = [];
      for (const element of document.querySelectorAll("body *")) {
        const computed = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        // A sticky element that starts in the first viewport (a site header)
        // is stuck to the top of every later frame, so it would repeat down
        // the stitched image. It is fully shown in the first frame.
        const stickyHeader =
          computed.position === "sticky" && rect.top < window.innerHeight;
        if (computed.position !== "fixed" && !stickyHeader) continue;
        element.dataset.tallframeFixed = "visible";
        fixedElements.push(element);
      }

      window.scrollTo(0, 0);
      return fixedElements.length;
    }
  });
  return result;
}

async function positionPage(y, hideFixed) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [y, hideFixed],
    func: (targetY, shouldHideFixed) => {
      for (const element of document.querySelectorAll("[data-tallframe-fixed]")) {
        element.dataset.tallframeFixed = shouldHideFixed ? "hidden" : "visible";
      }
      window.scrollTo(0, targetY);
      const scroller = document.scrollingElement || document.documentElement;
      return {
        scrollY: window.scrollY,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        totalHeight: Math.max(
          scroller.scrollHeight,
          document.documentElement.clientHeight
        )
      };
    }
  });
  return result;
}

async function restorePage() {
  if (!tab || !Number.isInteger(tab.id) || !metrics) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [metrics.scrollX, metrics.scrollY],
      func: restoreInPage
    });
  } catch {
    // The page may have navigated during capture; there is nothing left to restore.
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Captured frame could not be decoded."));
    image.src = url;
  });
}

function assertOutputFits(outputWidth, outputHeight) {
  if (
    outputWidth > MAX_OUTPUT_EDGE ||
    outputHeight > MAX_OUTPUT_EDGE ||
    outputWidth * outputHeight > MAX_OUTPUT_PIXELS
  ) {
    throw new Error(
      "This page is too large for one reliable PNG. Zoom out or capture it in sections."
    );
  }
}

async function stitchFrames(frames, totalHeight, viewportWidth, viewportHeight) {
  const firstImage = await loadImage(frames[0].url);
  const scaleX = firstImage.width / viewportWidth;
  const scaleY = firstImage.height / viewportHeight;
  const outputWidth = Math.round(viewportWidth * scaleX);
  const outputHeight = Math.round(totalHeight * scaleY);
  assertOutputFits(outputWidth, outputHeight);

  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, outputWidth, outputHeight);

  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    const image = index === 0 ? firstImage : await loadImage(frame.url);
    const destinationY = Math.round(frame.scrollY * scaleY);
    const availableHeight = outputHeight - destinationY;
    const sourceHeight = Math.min(
      image.height,
      Math.max(0, Math.round(availableHeight))
    );
    if (sourceHeight > 0) {
      context.drawImage(
        image,
        0,
        0,
        image.width,
        sourceHeight,
        0,
        destinationY,
        outputWidth,
        sourceHeight
      );
    }
  }

  // A Blob, not a data: URL: a data: URL of a long page is too large for
  // chrome.downloads.
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("The PNG could not be encoded."))),
      "image/png"
    )
  );
  return URL.createObjectURL(blob);
}

// The side panel stays open across tab switches. Capturing the visible tab
// of a window that now shows another tab would stitch the wrong page.
async function assertStillOnTab() {
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!active || active.id !== tab.id) {
    throw new CaptureError("You switched tabs, so the capture stopped.", "Go back to the page and capture again.");
  }
}

async function capturePage() {
  if (!tab || !metrics || metrics.innerScroller || capturing) return;
  capturing = true;
  releaseOutput();
  captureButton.disabled = true;
  sizeMiniature(metrics.viewportWidth, metrics.height);
  setStatus("busy", "Capturing", "Leave the tab alone while it scrolls.");

  // The background puts the page back if this popup closes mid-capture.
  let port = null;
  try {
    port = chrome.runtime.connect({ name: "tallframe-capture" });
    port.postMessage({
      type: "capture-start",
      tabId: tab.id,
      scrollX: metrics.scrollX,
      scrollY: metrics.scrollY
    });
  } catch {
    port = null;
  }

  const frames = [];
  let latestMetrics = null;
  let scale = 1;
  let total = frameTotal(metrics.height, metrics.viewportHeight);
  renderFrames(total, 0);

  try {
    await assertStillOnTab();
    await preparePage(metrics.scrollX, metrics.scrollY);
    await delay(SETTLE_MS);

    // Positions are worked out per frame from the current scroll height, so
    // a page that grows or shrinks while it scrolls is still covered.
    let targetY = 0;
    for (let index = 0; index < MAX_FRAMES; index += 1) {
      latestMetrics = await positionPage(targetY, index > 0);
      await delay(SETTLE_MS);
      await assertStillOnTab();
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png"
      });
      frames.push({ url, scrollY: latestMetrics.scrollY });
      port?.postMessage({ type: "capture-progress" });

      if (index === 0) scale = (await loadImage(url)).height / latestMetrics.viewportHeight;
      // Fail as soon as the page is too large rather than after every frame.
      assertOutputFits(
        Math.round(latestMetrics.viewportWidth * scale),
        Math.round(latestMetrics.totalHeight * scale)
      );

      const bottom = Math.max(0, latestMetrics.totalHeight - latestMetrics.viewportHeight);
      const done = latestMetrics.scrollY >= bottom - 1;
      total = done
        ? frames.length
        : frames.length + frameTotal(bottom - latestMetrics.scrollY, latestMetrics.viewportHeight);
      renderFrames(total, frames.length);
      sizeMiniature(latestMetrics.viewportWidth, latestMetrics.totalHeight);
      renderMiniature(latestMetrics.totalHeight, latestMetrics.viewportHeight, frames, total);
      pageHeight.textContent = `${latestMetrics.totalHeight.toLocaleString()} px`;
      setStatus("busy", `Capturing ${frames.length} of ${total}`);
      if (done) break;

      const nextY = Math.min(latestMetrics.scrollY + latestMetrics.viewportHeight, bottom);
      if (nextY <= latestMetrics.scrollY) break;
      targetY = nextY;
    }

    setStatus("busy", "Stitching the frames");
    outputUrl = await stitchFrames(
      frames,
      latestMetrics.totalHeight,
      latestMetrics.viewportWidth,
      latestMetrics.viewportHeight
    );
    resultImage.src = outputUrl;
    resultImage.hidden = false;
    miniFrames.hidden = true;
    miniature.disabled = false;
    miniature.setAttribute("aria-label", "Open the full image in a new tab");
    captureButton.hidden = true;
    downloadButton.hidden = false;
    againButton.hidden = false;
    setStatus(
      "ok",
      `Captured ${frames.length} ${frames.length === 1 ? "frame" : "frames"}.`,
      `A ${latestMetrics.viewportWidth.toLocaleString()} × ${latestMetrics.totalHeight.toLocaleString()} px PNG, kept only here until you save it. Click the image to see it full size.`
    );
  } catch (error) {
    if (error instanceof CaptureError) showError(error.message, error.hint);
    else showError("Couldn’t capture this page.", error instanceof Error ? error.message : "The page changed while Tallframe was capturing it.");
  } finally {
    await restorePage();
    try {
      port?.postMessage({ type: "capture-end" });
      port?.disconnect();
    } catch {
      // The background was already gone; restorePage above did the work.
    }
    capturing = false;
  }
}

captureButton.addEventListener("click", capturePage);

// The full image opens in a background tab first and is brought forward once
// it has loaded: bringing it forward closes a popup, and the blob URL dies
// with the popup.
miniature.addEventListener("click", async () => {
  if (!outputUrl) return;
  const opened = await chrome.tabs.create({ url: outputUrl, active: false });
  const show = () => chrome.tabs.update(opened.id, { active: true }).catch(() => {});
  const listener = (tabId, change) => {
    if (tabId !== opened.id || change.status !== "complete") return;
    chrome.tabs.onUpdated.removeListener(listener);
    show();
  };
  chrome.tabs.onUpdated.addListener(listener);
  setTimeout(() => {
    chrome.tabs.onUpdated.removeListener(listener);
    show();
  }, 3000);
});

againButton.addEventListener("click", () => {
  releaseOutput();
  downloadButton.hidden = true;
  againButton.hidden = true;
  captureButton.hidden = false;
  readPage();
});

downloadButton.addEventListener("click", async () => {
  if (!outputUrl) return;
  downloadButton.disabled = true;
  setStatus("busy", "Saving", "Chrome asks where to save the PNG.");
  try {
    await chrome.downloads.download({
      url: outputUrl,
      filename: safeFilename(tab.title || "full-page"),
      saveAs: true
    });
    setStatus("ok", "Saved.", "Capture again for a fresh image, or download another copy.");
  } catch {
    showError("Chrome could not save this PNG.", "Try Download PNG again.");
  } finally {
    downloadButton.disabled = false;
  }
});

// Follow the tab in view while the side panel stays open. A finished capture
// stays until "Capture again"; a capture in progress stops itself.
let panelWindowId = null;
chrome.windows
  .getCurrent()
  .then((currentWindow) => {
    panelWindowId = currentWindow.id;
  })
  .catch(() => {});
chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId !== null && activeInfo.windowId !== panelWindowId) return;
  if (capturing || outputUrl) return;
  readPage();
});

window.addEventListener("pagehide", releaseOutput);

readPage();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
