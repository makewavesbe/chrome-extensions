(async () => {
  try {
    const currentWindow = await chrome.windows.getCurrent();
    if (Number.isInteger(currentWindow.id)) {
      await chrome.sidePanel.close({ windowId: currentWindow.id });
      chrome.runtime.sendMessage({
        type: "adaptive-sidepanel-close-requested",
        windowId: currentWindow.id
      }).catch(() => {});
    }
  } catch {
    // The side panel may already be closed.
  } finally {
    window.close();
  }
})();
