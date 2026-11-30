// Sessions live one per key so saving a new run never rewrites the history.
(() => {
  const PREFIX = "session:";

  async function listSessions() {
    const everything = await chrome.storage.local.get(null);
    return Object.entries(everything)
      .filter(([key]) => key.startsWith(PREFIX))
      .map(([, session]) => session)
      .sort((a, b) => PacenoteCompare.sessionTime(b) - PacenoteCompare.sessionTime(a));
  }

  async function getSessions(ids) {
    const stored = await chrome.storage.local.get(ids.map((id) => PREFIX + id));
    return ids.map((id) => stored[PREFIX + id]).filter(Boolean);
  }

  function saveSession(session) {
    return chrome.storage.local.set({ [PREFIX + session.id]: session });
  }

  function deleteSession(id) {
    return chrome.storage.local.remove(PREFIX + id);
  }

  function siteOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url || "";
    }
  }

  globalThis.PacenoteStore = { PREFIX, listSessions, getSessions, saveSession, deleteSession, siteOf };
})();
