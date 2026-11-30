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

  // The page a run measured: origin + path, without query, hash or a
  // trailing slash. Runs are only compared and charted per page; "/" and
  // "/pricing" of one site are different pages.
  function pageOf(url) {
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.replace(/\/+$/, "");
      return `${parsed.protocol}//${parsed.hostname.replace(/^www\./, "")}${parsed.port ? `:${parsed.port}` : ""}${path}`;
    } catch {
      return url || "";
    }
  }

  // "/pricing" or "/" — the path part shown next to a site name.
  function pathOf(url) {
    try {
      return new URL(url).pathname.replace(/\/+$/, "") || "/";
    } catch {
      return "";
    }
  }

  globalThis.PacenoteStore = { PREFIX, listSessions, getSessions, saveSession, deleteSession, siteOf, pageOf, pathOf };
})();
