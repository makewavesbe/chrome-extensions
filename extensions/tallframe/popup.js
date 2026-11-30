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
let stopRequested = false;
let readRun = 0;

// The sheet says one thing at a time: a status line and a grey line under it.
function setStatus(state, label, detail) {
  hero.dataset.state = state;
  statusText.textContent = label;
  if (detail !== undefined) detailLabel.textContent = detail;
}

class CaptureError extends Error {
  // reread: the tab in view is no longer the captured page; read it again.
  constructor(title, hint, reread = false) {
    super(title);
    this.hint = hint;
    this.reread = reread;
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
  captureButton.disabled = !metrics;
}

// ---------- Page miniature ----------
// A box with the page's real aspect ratio, one segment per frame. Each
// segment shows its captured frame as it arrives; afterwards the stitched
// image replaces them.
// The miniature always shows the whole page at its real aspect ratio,
// scaled to the room under the hero (never wider than 40% of the sheet).
// Only a page so tall that it would be narrower than 44px keeps 44px and
// scrolls inside its box.
const MINI_MIN_WIDTH = 44;
const POPUP_MAX_HEIGHT = 600;
const miniBox = document.getElementById("mini-box");
const tallHint = document.getElementById("tall-hint");

function miniatureRoom() {
  const panel = document.documentElement.dataset.surface === "panel";
  const shell = document.querySelector(".shell");
  const sheet = document.querySelector(".capture");
  const bar = document.querySelector(".bar");
  // A popup grows to fit its content up to 600px, so plan for 600 and fall
  // back to the height Chrome really gave it when that is less.
  const pageHeight = panel ? window.innerHeight : popupCap || POPUP_MAX_HEIGHT;
  const sheetTop = sheet.getBoundingClientRect().top + shell.scrollTop;
  const sheetPadding = 26;
  const below = 8 + bar.offsetHeight + 12;
  const height = Math.max(120, Math.floor(pageHeight - sheetTop - sheetPadding - below));
  const width = Math.floor((sheet.clientWidth || 356) * 0.4);
  return { width, height };
}

let popupCap = 0;
let capTimer = 0;

function sizeMiniature(width, height) {
  lastSize = [width, height];
  applyMiniatureSize(width, height);
  if (document.documentElement.dataset.surface === "panel") return;
  clearTimeout(capTimer);
  capTimer = setTimeout(() => {
    const overflowing = document.documentElement.scrollHeight > window.innerHeight + 2;
    if (overflowing && window.innerHeight < POPUP_MAX_HEIGHT && popupCap !== window.innerHeight) {
      popupCap = window.innerHeight;
      applyMiniatureSize(width, height);
    }
  }, 300);
}

function applyMiniatureSize(width, height) {
  const ratio = height / Math.max(1, width);
  const room = miniatureRoom();
  let miniWidth = Math.min(room.width, room.height / ratio);
  const scrolls = miniWidth < MINI_MIN_WIDTH;
  if (scrolls) miniWidth = MINI_MIN_WIDTH;
  const miniHeight = Math.round(miniWidth * ratio);
  miniature.style.width = `${Math.round(miniWidth)}px`;
  miniature.style.height = `${miniHeight}px`;
  miniFrames.style.height = `${miniHeight}px`;
  miniBox.style.width = `${Math.round(miniWidth) + (scrolls ? 10 : 0)}px`;
  miniBox.style.height = `${scrolls ? room.height : miniHeight}px`;
  miniBox.classList.toggle("is-scrolling", scrolls);
  tallHint.hidden = !scrolls;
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

// Before a capture the miniature shows the part of the page now on screen,
// where it sits on the page. Chrome only allows this right after the icon
// was clicked; without that the miniature stays an empty outline.
async function showCurrentView(run) {
  const at = metrics;
  let url = "";
  try {
    url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 70 });
  } catch {
    return;
  }
  if (run !== readRun || capturing || metrics !== at || !url) return;
  const scale = (value) => `${(value / Math.max(1, at.height)) * 100}%`;
  const view = document.createElement("span");
  view.className = "mini-frame mini-view";
  view.dataset.state = "done";
  view.style.top = scale(Math.min(at.scrollY || 0, Math.max(0, at.height - at.viewportHeight)));
  view.style.height = scale(Math.min(at.viewportHeight, at.height));
  view.style.backgroundImage = `url("${url}")`;
  miniFrames.append(view);
}

function resetMiniature() {
  miniFrames.replaceChildren();
  resultImage.hidden = true;
  miniFrames.hidden = false;
  miniature.disabled = true;
  tallHint.hidden = true;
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
  frameCount.textContent = `${total} ${total === 1 ? "frame" : "frames"}` +
    (metrics ? ` · ${metrics.viewportWidth.toLocaleString()} px wide` : "");
}

function clearFrames() {
  framesGraphic.replaceChildren();
  frameCount.textContent = "";
}

function releaseOutput() {
  // Never revoke an image Chrome is still saving.
  if (outputUrl && downloadInFlight?.url !== outputUrl) URL.revokeObjectURL(outputUrl);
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
  // Scroll back while the capture style still forces instant scrolling, then
  // remove it, so a site with smooth scrolling does not animate back.
  if (Number.isFinite(scrollX) && Number.isFinite(scrollY)) {
    window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
  }
  style?.remove();
  for (const element of marked) delete element.dataset.tallframeFixed;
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
  pageHost.title = (tab && tab.title) || "";

  if (!tab || !Number.isInteger(tab.id) || !/^https?:|^file:/.test(tab.url || "")) {
    resetMiniature();
    setStatus("empty", "Chrome does not allow captures of this page.", "Open a regular website and capture it there.");
    return;
  }

  if (/^file:/.test(tab.url) && !(await chrome.extension.isAllowedFileSchemeAccess())) {
    resetMiniature();
    setStatus("issue", "Tallframe cannot read files on your computer yet.",
      "On chrome://extensions, open Tallframe's Details and switch on “Allow access to file URLs”.");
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
      // The window does not scroll: capture what is on screen as one frame.
      pageHeight.textContent = `${metrics.height.toLocaleString()} px`;
      renderFrames(1, 0);
      sizeMiniature(metrics.viewportWidth, metrics.height);
      renderMiniature(metrics.height, metrics.viewportHeight, [], 1);
      captureButton.disabled = false;
      showCurrentView(run);
      setStatus(
        "issue",
        "This page scrolls inside a box, not the window.",
        "Tallframe can only capture pages whose window scrolls; here it would save just what is on screen."
      );
      return;
    }

    pageHeight.textContent = `${metrics.height.toLocaleString()} px`;
    const frames = frameTotal(metrics.height, metrics.viewportHeight);
    // Refuse a page that cannot fit one PNG now, not after a long warm-up.
    try {
      assertOutputFits(
        Math.round(metrics.viewportWidth * metrics.devicePixelRatio),
        Math.round(metrics.height * metrics.devicePixelRatio)
      );
    } catch (error) {
      renderFrames(frames, 0);
      sizeMiniature(metrics.viewportWidth, metrics.height);
      renderMiniature(metrics.height, metrics.viewportHeight, [], frames);
      metrics.tooLarge = true;
      setStatus("issue", "This page is too large for one PNG.", "Zoom out or capture it in sections.");
      return;
    }
    renderFrames(frames, 0);
    sizeMiniature(metrics.viewportWidth, metrics.height);
    renderMiniature(metrics.height, metrics.viewportHeight, [], frames);
    captureButton.disabled = false;
    showCurrentView(run);
    if (restored) {
      setStatus("ok", "An interrupted capture had left this page changed. It is put back.", "Ready to capture again; nothing leaves this browser.");
    } else {
      // A popup closes when the page is clicked, which cancels the capture.
      setStatus("ok", "Capture scrolls the page one screen at a time.",
        document.documentElement.dataset.surface === "panel"
          ? "Leave the tab alone while it scrolls. Nothing leaves this browser."
          : "Keep this open until it finishes, or pin it first.");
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
      // Transitions and animations end at once while capturing, so a
      // scroll-reveal or fade is never caught half-way in a frame.
      style.textContent = `
        html { scroll-behavior: auto !important; }
        *, *::before, *::after {
          transition-duration: 0s !important;
          transition-delay: 0s !important;
          animation-duration: 0.001s !important;
          animation-delay: 0s !important;
          animation-iteration-count: 1 !important;
          scroll-behavior: auto !important;
        }
        [data-tallframe-fixed="hidden"] { visibility: hidden !important; }
      `;
      document.documentElement.append(style);
      return true;
    }
  });
  await collectFixed();
  return result;
}

// Runs in the page at the top: marks fixed elements and sticky ones that
// start in the first screen (a site header). They show in the first frame
// and are hidden in later ones, so they do not repeat down the image.
function collectFixedInPage() {
  window.scrollTo({ left: 0, top: 0, behavior: "instant" });
  let count = 0;
  for (const element of document.querySelectorAll("body *")) {
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const stickyHeader = computed.position === "sticky" && rect.top < window.innerHeight;
    if (computed.position !== "fixed" && !stickyHeader) continue;
    if (!element.dataset.tallframeFixed) element.dataset.tallframeFixed = "visible";
    count += 1;
  }
  return count;
}

// Runs in the page before a later frame: an element that became fixed on
// scroll (a shrinking header, a back-to-top button) is hidden there too.
function hideLateFixedInPage() {
  let count = 0;
  for (const element of document.querySelectorAll("body *")) {
    if (element.dataset.tallframeFixed) continue;
    if (getComputedStyle(element).position !== "fixed") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    element.dataset.tallframeFixed = "hidden";
    count += 1;
  }
  return count;
}

async function collectFixed() {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectFixedInPage });
}

async function hideLateFixed() {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: hideLateFixedInPage });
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

// Runs in the page after a scroll: two animation frames, then the images in
// view that are still loading (at most about 1.5 s).
function settleInPage(capMs) {
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  return frame().then(frame).then(() => {
    const pending = [...document.images].filter((image) => {
      if (image.complete) return false;
      const rect = image.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight && rect.width > 0;
    });
    if (!pending.length) return 0;
    const loads = pending.map((image) => new Promise((resolve) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    }));
    return Promise.race([
      Promise.all(loads),
      new Promise((resolve) => setTimeout(resolve, capMs))
    ]).then(() => pending.length);
  });
}

async function settlePage() {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: settleInPage, args: [1500] });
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
function withoutHash(url) {
  return String(url || "").split("#")[0];
}

async function assertStillOnTab() {
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!active || active.id !== tab.id) {
    throw new CaptureError("You switched tabs, so the capture stopped.", "Go back to the page and capture again.", true);
  }
  if (withoutHash(active.url) !== withoutHash(tab.url)) {
    throw new CaptureError("The tab went to another page, so the capture stopped.", "Nothing was saved. Capture the new page if you want it.", true);
  }
}

function assertNotStopped() {
  if (stopRequested) throw new CaptureError("Capture stopped.", "Nothing was saved; the page is put back as it was.");
}

async function capturePage() {
  if (!tab || !metrics || metrics.tooLarge || capturing) return;
  capturing = true;
  stopRequested = false;
  releaseOutput();
  captureButton.textContent = "Stop";
  captureButton.disabled = false;
  sizeMiniature(metrics.viewportWidth, metrics.height);
  setStatus("busy", "Preparing the page", "Scrolling through once so lazy images and reveal effects load.");

  // Put the page back where it is now, not where it was when Tallframe
  // opened (in the side panel the user may have scrolled since).
  try {
    const [{ result: now }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ x: window.scrollX, y: window.scrollY })
    });
    metrics.scrollX = now.x;
    metrics.scrollY = now.y;
  } catch {
    // Keep the position read when Tallframe opened.
  }

  // The background puts the page back if this popup closes mid-capture.
  // Chrome stops an idle background after about 30 seconds, which drops this
  // connection; a dropped connection must never stop a capture, so every
  // message goes through tell(), which reconnects first.
  const job = { type: "capture-start", tabId: tab.id, scrollX: metrics.scrollX, scrollY: metrics.scrollY };
  let port = null;
  const openPort = () => {
    try {
      const opened = chrome.runtime.connect({ name: "tallframe-capture" });
      opened.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (port === opened) port = null;
      });
      opened.postMessage(job);
      port = opened;
    } catch {
      port = null;
    }
  };
  const tell = (message) => {
    try {
      if (!port) openPort();
      port?.postMessage(message);
    } catch {
      port = null;
    }
  };
  openPort();

  const frames = [];
  let rereadAfter = null;
  let latestMetrics = null;
  let scale = 1;
  let total = frameTotal(metrics.height, metrics.viewportHeight);
  renderFrames(total, 0);

  try {
    await assertStillOnTab();
    await preparePage(metrics.scrollX, metrics.scrollY);

    // Warm-up: scroll top to bottom once without capturing, so lazy images
    // load and scroll-triggered reveals have fired, then back to the top.
    let warm = await positionPage(0, false);
    for (let step = 0; step < MAX_FRAMES; step += 1) {
      assertNotStopped();
      const bottom = Math.max(0, warm.totalHeight - warm.viewportHeight);
      if (warm.scrollY >= bottom - 1) break;
      warm = await positionPage(Math.min(warm.scrollY + warm.viewportHeight, bottom), false);
      await delay(250);
      await assertStillOnTab();
      tell({ type: "capture-progress" });
      setStatus("busy", "Preparing the page", `Step ${step + 2} of ${frameTotal(warm.totalHeight, warm.viewportHeight)}. Scrolling through once so lazy images and reveal effects load.`);
    }
    warm = await positionPage(0, false);
    // Collect again: the warm-up can have made headers sticky or fixed.
    await collectFixed();
    await delay(SETTLE_MS);
    await settlePage();
    // Lazy content can change the height: show the new frame count first.
    total = frameTotal(warm.totalHeight, warm.viewportHeight);
    pageHeight.textContent = `${warm.totalHeight.toLocaleString()} px`;
    renderFrames(total, 0);
    sizeMiniature(warm.viewportWidth, warm.totalHeight);
    renderMiniature(warm.totalHeight, warm.viewportHeight, [], total);
    setStatus("busy", "Capturing", "Leave the tab alone while it scrolls.");

    // Positions are worked out per frame from the current scroll height, so
    // a page that grows or shrinks while it scrolls is still covered.
    let targetY = 0;
    for (let index = 0; index < MAX_FRAMES; index += 1) {
      assertNotStopped();
      latestMetrics = await positionPage(targetY, index > 0);
      await delay(SETTLE_MS);
      await settlePage();
      if (index > 0) await hideLateFixed();
      assertNotStopped();
      await assertStillOnTab();
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png"
      });
      frames.push({ url, scrollY: latestMetrics.scrollY });
      tell({ type: "capture-progress" });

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
    await resultImage.decode().catch(() => {});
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
    if (error instanceof CaptureError && error.reread) rereadAfter = error;
    if (error instanceof CaptureError) showError(error.message, error.hint);
    else showError("Couldn’t capture this page.", error instanceof Error ? error.message : "The page changed while Tallframe was capturing it.");
  } finally {
    await restorePage();
    tell({ type: "capture-end" });
    try {
      port?.disconnect();
    } catch {
      // The background was already gone; restorePage above did the work.
    }
    port = null;
    capturing = false;
    captureButton.textContent = "Capture full page";
    if (rereadAfter) {
      // Follow the tab now in view, keeping the reason on screen.
      const reason = rereadAfter;
      await readPage();
      if (metrics && !metrics.innerScroller && !metrics.tooLarge) setStatus("issue", reason.message, `${reason.hint} The panel now shows the page in view.`);
    }
  }
}

captureButton.addEventListener("click", () => {
  if (capturing) {
    stopRequested = true;
    captureButton.disabled = true;
    setStatus("busy", "Stopping");
    return;
  }
  capturePage();
});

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

// The Save-as dialog is used in the side panel only: in a popup it would close
// the popup and the blob with it, so there Chrome's own setting ("Ask where to
// save each file") decides. The blob is kept until Chrome reports the download
// complete or interrupted.
let downloadInFlight = null;

function downloadFinished(id) {
  return new Promise((resolve) => {
    const listen = (delta) => {
      if (delta.id !== id || !delta.state) return;
      if (delta.state.current === "in_progress") return;
      chrome.downloads.onChanged.removeListener(listen);
      resolve({ state: delta.state.current, error: delta.error?.current || "" });
    };
    chrome.downloads.onChanged.addListener(listen);
    chrome.downloads.search({ id }).then(([item]) => {
      if (item && item.state !== "in_progress") {
        chrome.downloads.onChanged.removeListener(listen);
        resolve({ state: item.state, error: item.error || "" });
      }
    }).catch(() => {});
  });
}

downloadButton.addEventListener("click", async () => {
  if (!outputUrl || downloadInFlight) return;
  downloadButton.disabled = true;
  setStatus("busy", "Saving", "Chrome saves the PNG with your usual download settings.");
  const url = outputUrl;
  try {
    const id = await chrome.downloads.download({
      url,
      filename: safeFilename(tab.title || "full-page"),
      saveAs: document.documentElement.dataset.surface === "panel"
    });
    downloadInFlight = { id, url };
    const result = await downloadFinished(id);
    if (result.state === "complete") {
      setStatus("ok", "Saved.", "Capture again for a fresh image, or download another copy.");
    } else {
      showError("Chrome could not save this PNG.", result.error ? `Chrome reported: ${result.error}. Try Download PNG again.` : "Try Download PNG again.");
    }
  } catch (error) {
    if (/cancel/i.test(error?.message || "")) {
      setStatus("ok", "Save cancelled.", "Press Download PNG when you want to save it.");
    } else {
      showError("Chrome could not save this PNG.", error?.message || "Try Download PNG again.");
    }
  } finally {
    downloadInFlight = null;
    downloadButton.disabled = false;
    // An image replaced while saving is released only now.
    if (url !== outputUrl) URL.revokeObjectURL(url);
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
// A finished capture stays until "Capture again" or until the page in view
// is a different one.
async function followTab() {
  if (capturing) return;
  if (outputUrl && tab) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (active && active.id === tab.id && withoutHash(active.url) === withoutHash(tab.url)) return;
    releaseOutput();
    downloadButton.hidden = true;
    againButton.hidden = true;
    captureButton.hidden = false;
  }
  readPage();
}

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (panelWindowId !== null && activeInfo.windowId !== panelWindowId) return;
  followTab();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, changed) => {
  if (!changed.active || !changeInfo.url) return;
  if (panelWindowId !== null && changed.windowId !== panelWindowId) return;
  followTab();
});

window.addEventListener("pagehide", () => {
  if (!downloadInFlight) releaseOutput();
});

// The popup or side panel can change height; refit the miniature.
let lastSize = null;
window.addEventListener("resize", () => {
  if (!lastSize) return;
  if (window.innerHeight > popupCap) popupCap = 0;
  sizeMiniature(...lastSize);
});

readPage();

chrome.runtime.onMessage.addListener((message) => {
  // A toolbar click while the panel is open: follow the tab, keep a
  // finished capture of the same page.
  if (message?.type === "sidepanel-action-invoked") followTab();
});
