const statusChip = document.querySelector(".status-chip");
const statusText = document.getElementById("status");
const titleLabel = document.getElementById("page-title");
const dimensionsLabel = document.getElementById("dimensions");
const detailLabel = document.getElementById("detail");
const progressTrack = document.getElementById("progress-track");
const progressBar = document.getElementById("progress");
const preview = document.getElementById("preview");
const resultImage = document.getElementById("result-image");
const message = document.getElementById("message");
const captureButton = document.getElementById("capture");
const downloadButton = document.getElementById("download");
const againButton = document.getElementById("again");

const MAX_OUTPUT_EDGE = 30_000;
const MAX_OUTPUT_PIXELS = 120_000_000;
// captureVisibleTab is limited to two calls per second by Chrome.
const SETTLE_MS = 600;

let tab = null;
let metrics = null;
let outputUrl = "";

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function showError(text) {
  message.textContent = text;
  message.hidden = false;
  progressTrack.hidden = true;
  setStatus("issue", "Couldn’t capture");
  captureButton.disabled = false;
}

function safeFilename(text) {
  const cleaned = text
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return `${cleaned || "full-page"}-${new Date().toISOString().slice(0, 10)}.png`;
}

async function readPage() {
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });
  tab = activeTab;

  if (!tab || !Number.isInteger(tab.id) || !/^https?:|^file:/.test(tab.url || "")) {
    titleLabel.textContent = "Unavailable on this Chrome page";
    dimensionsLabel.textContent = "Protected by Chrome";
    detailLabel.textContent = "Open a regular website to capture it";
    setStatus("empty", "Protected");
    return;
  }

  titleLabel.textContent = tab.title || new URL(tab.url).hostname;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const root = document.documentElement;
        const body = document.body;
        return {
          width: Math.max(
            root.scrollWidth,
            root.clientWidth,
            body ? body.scrollWidth : 0
          ),
          height: Math.max(
            root.scrollHeight,
            root.clientHeight,
            body ? body.scrollHeight : 0
          ),
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          devicePixelRatio: window.devicePixelRatio || 1,
          scrollX: window.scrollX,
          scrollY: window.scrollY
        };
      }
    });
    metrics = result;
    dimensionsLabel.textContent =
      `${metrics.width.toLocaleString()} × ${metrics.height.toLocaleString()} px`;
    const frames = Math.max(1, Math.ceil(metrics.height / metrics.viewportHeight));
    detailLabel.textContent =
      `${frames} ${frames === 1 ? "frame" : "frames"} · fixed overlays appear once`;
    captureButton.disabled = false;
    setStatus("ok", "Ready");
  } catch {
    showError("Chrome would not let Tallframe read this page.");
  }
}

async function preparePage() {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const style = document.createElement("style");
      style.id = "tallframe-capture-style";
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
      return {
        scrollY: window.scrollY,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        totalHeight: Math.max(
          document.documentElement.scrollHeight,
          document.body ? document.body.scrollHeight : 0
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
      func: (x, y) => {
        document.getElementById("tallframe-capture-style")?.remove();
        for (const element of document.querySelectorAll("[data-tallframe-fixed]")) {
          delete element.dataset.tallframeFixed;
        }
        window.scrollTo(x, y);
      }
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

  return canvas.toDataURL("image/png");
}

async function capturePage() {
  if (!tab || !metrics) return;

  message.hidden = true;
  preview.hidden = true;
  captureButton.disabled = true;
  progressTrack.hidden = false;
  progressBar.style.width = "2%";
  progressTrack.setAttribute("aria-valuenow", "2");
  setStatus("busy", "Capturing");

  const frames = [];
  let latestMetrics = metrics;

  try {
    await preparePage();
    await delay(SETTLE_MS);

    const bottom = Math.max(0, metrics.height - metrics.viewportHeight);
    const positions = [];
    for (let y = 0; y < bottom; y += metrics.viewportHeight) {
      positions.push(y);
    }
    positions.push(bottom);
    const uniquePositions = [...new Set(positions)];

    for (let index = 0; index < uniquePositions.length; index += 1) {
      latestMetrics = await positionPage(uniquePositions[index], index > 0);
      await delay(SETTLE_MS);
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png"
      });
      frames.push({ url, scrollY: latestMetrics.scrollY });
      if (index === 0) {
        // The first frame reveals the real pixel scale; fail now rather than
        // after capturing every frame of a page that cannot be stitched.
        const firstImage = await loadImage(url);
        assertOutputFits(
          firstImage.width,
          Math.round(
            metrics.height * (firstImage.height / latestMetrics.viewportHeight)
          )
        );
      }
      const progress = Math.round(
        ((index + 1) / uniquePositions.length) * 82
      );
      progressBar.style.width = `${progress}%`;
      progressTrack.setAttribute("aria-valuenow", String(progress));
    }

    setStatus("busy", "Stitching");
    outputUrl = await stitchFrames(
      frames,
      latestMetrics.totalHeight,
      latestMetrics.viewportWidth,
      latestMetrics.viewportHeight
    );
    progressBar.style.width = "100%";
    progressTrack.setAttribute("aria-valuenow", "100");
    resultImage.src = outputUrl;
    preview.hidden = false;
    captureButton.hidden = true;
    downloadButton.hidden = false;
    againButton.hidden = false;
    dimensionsLabel.textContent =
      `${latestMetrics.viewportWidth.toLocaleString()} × ` +
      `${latestMetrics.totalHeight.toLocaleString()} px page`;
    detailLabel.textContent = "PNG ready · kept only in this side panel";
    setStatus("ok", "Ready to save");
  } catch (error) {
    showError(
      error instanceof Error
        ? error.message
        : "The page changed while Tallframe was capturing it."
    );
  } finally {
    await restorePage();
  }
}

captureButton.addEventListener("click", capturePage);

againButton.addEventListener("click", () => {
  outputUrl = "";
  resultImage.removeAttribute("src");
  preview.hidden = true;
  downloadButton.hidden = true;
  againButton.hidden = true;
  captureButton.hidden = false;
  captureButton.disabled = false;
  progressTrack.hidden = true;
  progressBar.style.width = "0";
  progressTrack.setAttribute("aria-valuenow", "0");
  message.hidden = true;
  setStatus("ok", "Ready");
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

readPage();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") location.reload();
});
