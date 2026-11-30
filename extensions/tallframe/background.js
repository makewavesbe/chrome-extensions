importScripts("sidepanel-controller.js");

setupExtensionSurface({
  appName: "Tallframe",
  panelPath: "popup.html?surface=panel",
  popupPath: "popup.html",
  defaultOpenInSidePanel: false
});

// Runs in the page; the same function as restoreInPage in popup.js.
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

// The popup closes on any click on the page. If that happens mid-capture,
// its port drops and the page is put back here instead of keeping the
// capture style and the hidden sticky elements until a reload.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "tallframe-capture") return;
  let job = null;
  port.onMessage.addListener((message) => {
    if (message?.type === "capture-start" && Number.isInteger(message.tabId)) {
      job = message;
    } else if (message?.type === "capture-end") {
      job = null;
    }
  });
  port.onDisconnect.addListener(() => {
    if (!job) return;
    const { tabId, scrollX, scrollY } = job;
    job = null;
    chrome.scripting
      .executeScript({
        target: { tabId },
        args: [Number.isFinite(scrollX) ? scrollX : null, Number.isFinite(scrollY) ? scrollY : null],
        func: restoreInPage
      })
      .catch(() => {});
  });
});
