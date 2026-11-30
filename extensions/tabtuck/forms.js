(function () {
  const initialValues = new WeakMap();
  const changedFields = new Set();
  let reportedDirty = false;
  let reportedVideo = null;
  let videoScanScheduled = false;

  function editableFrom(target) {
    if (!(target instanceof Element)) return null;
    if (target.matches("input, textarea, select")) return target;
    return target.closest(
      "[contenteditable='true'], [contenteditable='plaintext-only']"
    );
  }

  function valueOf(field) {
    if (field instanceof HTMLInputElement) {
      if (field.type === "checkbox" || field.type === "radio") {
        return String(field.checked);
      }
      if (field.type === "file") {
        return Array.from(field.files || [], (file) => file.name).join("\n");
      }
      return field.value;
    }
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
      return field.value;
    }
    return field.textContent || "";
  }

  function remember(field) {
    if (!initialValues.has(field)) initialValues.set(field, valueOf(field));
  }

  // Chat boxes and SPA forms are often cleared by script after sending, which
  // fires no input event, so re-check fields before trusting the dirty flag.
  function revalidate() {
    for (const field of changedFields) {
      if (!field.isConnected || valueOf(field) === initialValues.get(field)) {
        changedFields.delete(field);
      }
    }
  }

  // force: send even when nothing changed. TabTuck only trusts a tab whose
  // watcher has reported, and a dirty flag is only cleared by a new report.
  // initial: this document's first report. In the top frame it tells the
  // background that a new page replaced every frame's old state.
  function report(force = false, initial = false) {
    revalidate();
    const dirty = changedFields.size > 0;
    if (dirty === reportedDirty && !force) return;
    reportedDirty = dirty;
    return chrome.runtime
      .sendMessage({ type: "formDirty", dirty, initial })
      .catch(() => {});
  }

  function compare(field) {
    remember(field);
    if (valueOf(field) === initialValues.get(field)) changedFields.delete(field);
    else changedFields.add(field);
    report();
  }

  function clearWithin(root) {
    const fields = root.querySelectorAll(
      "input, textarea, select, [contenteditable='true'], [contenteditable='plaintext-only']"
    );
    fields.forEach((field) => {
      changedFields.delete(field);
      initialValues.delete(field);
    });
    report();
  }

  // Muted autoplay and looping background videos are decoration; protect a
  // video the visitor started with sound, playing or paused part-way.
  function videoInUse(video) {
    return (
      !video.muted &&
      video.volume > 0 &&
      !video.ended &&
      (!video.paused || video.currentTime > 0)
    );
  }

  function reportVideoPresence() {
    videoScanScheduled = false;
    const hasVideo = Array.from(document.querySelectorAll("video")).some(
      videoInUse
    );
    if (hasVideo === reportedVideo) return;
    reportedVideo = hasVideo;
    chrome.runtime
      .sendMessage({ type: "videoState", hasVideo })
      .catch(() => {});
  }

  function nodeContainsVideo(node) {
    return (
      node instanceof Element &&
      (node.matches("video") || Boolean(node.querySelector("video")))
    );
  }

  function scheduleVideoScan() {
    if (videoScanScheduled) return;
    videoScanScheduled = true;
    queueMicrotask(reportVideoPresence);
  }

  function mutationsContainVideo(records) {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (nodeContainsVideo(node)) return true;
      }
      for (const node of record.removedNodes) {
        if (nodeContainsVideo(node)) return true;
      }
    }
    return false;
  }

  document.addEventListener(
    "focusin",
    (event) => {
      const field = editableFrom(event.target);
      if (field) remember(field);
    },
    true
  );

  document.addEventListener(
    "input",
    (event) => {
      const field = editableFrom(event.target);
      if (field) compare(field);
    },
    true
  );

  document.addEventListener(
    "change",
    (event) => {
      const field = editableFrom(event.target);
      if (field) compare(field);
    },
    true
  );

  document.addEventListener(
    "submit",
    (event) => {
      if (event.target instanceof HTMLFormElement) clearWithin(event.target);
    },
    true
  );

  document.addEventListener(
    "reset",
    (event) => {
      if (!(event.target instanceof HTMLFormElement)) return;
      setTimeout(() => clearWithin(event.target), 0);
    },
    true
  );

  new MutationObserver((records) => {
    if (mutationsContainVideo(records)) scheduleVideoScan();
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Media events do not bubble, so listen in the capture phase.
  for (const type of ["playing", "pause", "ended", "volumechange", "emptied"]) {
    document.addEventListener(
      type,
      (event) => {
        if (event.target instanceof HTMLVideoElement) scheduleVideoScan();
      },
      true
    );
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    // Re-send while dirty, so a lost message or a cleared flag is restored
    // the moment the tab goes into the background.
    report(reportedDirty);
    scheduleVideoScan();
  });

  // A page restored from the back/forward cache keeps its typed input but
  // the newer page may have reported clean in the meantime.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    report(true);
    reportedVideo = null;
    scheduleVideoScan();
  });

  // First report of this document: marks the tab as checked and replaces any
  // flag left by the previous document in this tab.
  // Video goes second: the first report clears the tab's old video flags.
  Promise.resolve(report(true, true)).finally(reportVideoPresence);
})();
