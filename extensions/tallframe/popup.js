const hero = document.getElementById("hero");
const statusText = document.getElementById("status");
const pageHost = document.getElementById("page-host");
const pageHeight = document.getElementById("page-height");
const frameCount = document.getElementById("frame-count");
const framesGraphic = document.getElementById("frames");
const titleLabel = document.getElementById("page-title");
const dimensionsLabel = document.getElementById("dimensions");
const detailLabel = document.getElementById("detail");
const preview = document.getElementById("preview");
const previewHeading = document.getElementById("preview-heading");
const resultImage = document.getElementById("result-image");
const message = document.getElementById("message");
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

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function showMessage(text, state = "error") {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

function showError(text) {
  showMessage(text, "error");
  setStatus("issue", "Couldn’t capture");
  captureButton.disabled = !metrics || Boolean(metrics.innerScroller);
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
  frameCount.textContent = `${total} ${total === 1 ? "frame" : "frames"} · `;
}

function clearFrames() {
  framesGraphic.replaceChildren();
  frameCount.textContent = "";
}

function releaseOutput() {
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = "";
  resultImage.removeAttribute("src");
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
  message.hidden = true;
  captureButton.disabled = true;
  pageHeight.textContent = "—";
  clearFrames();
  pageHost.textContent = host((tab && tab.url) || "");

  if (!tab || !Number.isInteger(tab.id) || !/^https?:|^file:/.test(tab.url || "")) {
    titleLabel.textContent = "Unavailable on this Chrome page";
    dimensionsLabel.textContent = "Protected by Chrome";
    detailLabel.textContent = "Open a regular website to capture it";
    setStatus("empty", "Protected");
    return;
  }

  titleLabel.textContent = tab.title || new URL(tab.url).hostname;
  titleLabel.title = titleLabel.textContent;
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
    dimensionsLabel.textContent =
      `${metrics.width.toLocaleString()} × ${metrics.height.toLocaleString()} px`;

    if (metrics.innerScroller) {
      pageHeight.textContent = "—";
      detailLabel.textContent = "Nothing leaves this browser";
      showMessage(
        "This page scrolls inside a box on the page, not the window itself. " +
          "Tallframe can only capture pages whose window scrolls, so it would save just what is on screen.",
        "warn"
      );
      setStatus("issue", "Can’t capture this layout");
      return;
    }

    pageHeight.textContent = `${metrics.height.toLocaleString()} px`;
    const frames = frameTotal(metrics.height, metrics.viewportHeight);
    renderFrames(frames, 0);
    detailLabel.textContent = "Fixed overlays appear once · nothing leaves this browser";
    if (restored) showMessage("A capture that was cut off had left the page changed; it has been put back.", "warn");
    captureButton.disabled = false;
    setStatus("ok", "Ready");
  } catch {
    if (run !== readRun) return;
    showError("Chrome would not let Tallframe read this page.");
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
    throw new Error("You switched tabs, so the capture stopped. Go back to the page and capture again.");
  }
}

async function capturePage() {
  if (!tab || !metrics || metrics.innerScroller || capturing) return;
  capturing = true;
  releaseOutput();
  message.hidden = true;
  preview.hidden = true;
  previewHeading.hidden = true;
  captureButton.disabled = true;
  setStatus("busy", "Capturing");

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
      pageHeight.textContent = `${latestMetrics.totalHeight.toLocaleString()} px`;
      setStatus("busy", `Capturing ${frames.length} of ${total}`);
      if (done) break;

      const nextY = Math.min(latestMetrics.scrollY + latestMetrics.viewportHeight, bottom);
      if (nextY <= latestMetrics.scrollY) break;
      targetY = nextY;
    }

    setStatus("busy", "Stitching");
    outputUrl = await stitchFrames(
      frames,
      latestMetrics.totalHeight,
      latestMetrics.viewportWidth,
      latestMetrics.viewportHeight
    );
    resultImage.src = outputUrl;
    preview.hidden = false;
    previewHeading.hidden = false;
    captureButton.hidden = true;
    downloadButton.hidden = false;
    againButton.hidden = false;
    dimensionsLabel.textContent =
      `${latestMetrics.viewportWidth.toLocaleString()} × ` +
      `${latestMetrics.totalHeight.toLocaleString()} px page`;
    detailLabel.textContent = "PNG ready · kept only in this panel";
    setStatus("ok", "Ready to save");
  } catch (error) {
    showError(
      error instanceof Error
        ? error.message
        : "The page changed while Tallframe was capturing it."
    );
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

againButton.addEventListener("click", () => {
  releaseOutput();
  preview.hidden = true;
  previewHeading.hidden = true;
  downloadButton.hidden = true;
  againButton.hidden = true;
  captureButton.hidden = false;
  readPage();
});

downloadButton.addEventListener("click", async () => {
  if (!outputUrl) return;
  downloadButton.disabled = true;
  setStatus("busy", "Saving");
  try {
    await chrome.downloads.download({
      url: outputUrl,
      filename: safeFilename(tab.title || "full-page"),
      saveAs: true
    });
    setStatus("ok", "Saved");
  } catch {
    showError("Chrome could not save this PNG.");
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
