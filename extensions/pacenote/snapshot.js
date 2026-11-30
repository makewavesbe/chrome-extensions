// Reads the Lighthouse results PageSpeed Insights embeds in its analysis page
// and slims them into a snapshot small enough to keep hundreds of in storage.
// Injected into pagespeed.web.dev; also loaded by Node for tests.
(() => {
  const METRICS = [
    ["first-contentful-paint", "FCP"],
    ["largest-contentful-paint", "LCP"],
    ["total-blocking-time", "TBT"],
    ["cumulative-layout-shift", "CLS"],
    ["speed-index", "SI"]
  ];
  const SCOREABLE = new Set(["binary", "numeric", "metricSavings"]);
  const SKIP_GROUPS = new Set(["metrics", "hidden"]);
  const MAX_ITEMS = 4;
  const MAX_REQUESTS = 400;
  const BLOCKING_AUDITS = ["render-blocking-insight", "render-blocking-resources"];

  function plainText(markdown) {
    return String(markdown || "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Keep the explanation, drop the trailing "Learn more…" sentence.
  function summary(description) {
    const text = String(description || "")
      .replace(/\s*\[Learn (more|how)[^\]]*\]\([^)]+\)\.?/gi, "");
    return plainText(text);
  }

  function itemLabel(item) {
    if (!item || typeof item !== "object") return "";
    const node = item.node || (item.type === "node" ? item : null);
    const candidates = [
      item.url,
      item.source?.url,
      node?.snippet,
      node?.nodeLabel,
      item.label,
      item.entity?.text || item.entity,
      item.name,
      item.description
    ];
    const label = candidates.find((value) => typeof value === "string" && value.trim());
    return label ? plainText(label).slice(0, 160) : "";
  }

  function detailItems(details) {
    if (!details) return [];
    let items = details.items || [];
    // Insight audits nest a table inside a list.
    if (details.type === "list") {
      items = items.flatMap((entry) => entry?.items || [entry]);
    }
    return items.map(itemLabel).filter(Boolean);
  }

  // One saving usually shows up in several metrics (FCP and LCP), so take the
  // largest rather than the sum; this matches PSI's "Est savings of …".
  function savingsMs(audit) {
    const values = Object.values(audit.metricSavings || {})
      .filter((value) => Number.isFinite(value));
    return Math.round(Math.max(0, ...values, audit.details?.overallSavingsMs || 0));
  }

  function requestKind(request) {
    const type = `${request.resourceType || ""} ${request.mimeType || ""}`.toLowerCase();
    if (/document|html/.test(type)) return "html";
    if (/script|javascript/.test(type)) return "js";
    if (/stylesheet|css/.test(type)) return "css";
    if (/image/.test(type)) return "image";
    if (/font/.test(type)) return "font";
    if (/media|video|audio/.test(type)) return "media";
    return "other";
  }

  // The requests of Lighthouse's observed (unthrottled) load, for a waterfall.
  // The scores come from a simulation of a slower device, so these times are
  // only comparable with the observed events stored next to them.
  function slimRequests(lhr) {
    const items = lhr.audits?.["network-requests"]?.details?.items;
    if (!Array.isArray(items) || !items.length) return null;
    const blocking = new Set();
    for (const id of BLOCKING_AUDITS) {
      const details = lhr.audits?.[id]?.details;
      const rows = details?.type === "list" ? (details.items || []).flatMap((entry) => entry?.items || []) : details?.items || [];
      for (const row of rows) if (typeof row?.url === "string") blocking.add(row.url);
    }
    const requests = items
      // Inline data: URLs are listed too but never touch the network.
      .filter((item) => Number.isFinite(item.networkRequestTime) && Number.isFinite(item.networkEndTime))
      .filter((item) => !String(item.url || "").startsWith("data:"))
      .map((item) => ({
        url: String(item.url || "").slice(0, 240),
        kind: requestKind(item),
        code: item.statusCode,
        blocking: blocking.has(item.url) ? "blocking" : "",
        queued: Number.isFinite(item.rendererStartTime) && item.rendererStartTime < item.networkRequestTime
          ? Math.round(item.rendererStartTime)
          : null,
        start: Math.round(item.networkRequestTime),
        end: Math.round(Math.max(item.networkEndTime, item.networkRequestTime)),
        bytes: Math.round(item.transferSize || 0),
        party: item.entity || ""
      }))
      .sort((a, b) => a.start - b.start);
    const observed = lhr.audits?.metrics?.details?.items?.[0] || {};
    const at = (key) => (Number.isFinite(observed[key]) ? Math.round(observed[key]) : null);
    return {
      count: requests.length,
      requests: requests.slice(0, MAX_REQUESTS).map((request, index) => ({ n: index + 1, ...request })),
      events: {
        render: at("observedFirstVisualChange"),
        fcp: at("observedFirstContentfulPaint"),
        lcp: at("observedLargestContentfulPaint"),
        dcl: at("observedDomContentLoaded"),
        load: at("observedLoad")
      }
    };
  }

  function slimForm(lhr) {
    const categories = {};
    const audits = {};
    const auditRefs = new Map();

    for (const [key, category] of Object.entries(lhr.categories || {})) {
      categories[key] = {
        title: category.title,
        score: Number.isFinite(category.score) ? Math.round(category.score * 100) : null
      };
      for (const ref of category.auditRefs || []) {
        if (SKIP_GROUPS.has(ref.group)) continue;
        if (!auditRefs.has(ref.id)) auditRefs.set(ref.id, { category: key, weight: ref.weight || 0 });
      }
    }

    for (const [id, ref] of auditRefs) {
      const audit = lhr.audits?.[id];
      if (!audit || !SCOREABLE.has(audit.scoreDisplayMode) || audit.score === null) continue;
      const failing = audit.score < 0.9;
      const entry = {
        title: plainText(audit.title),
        score: audit.score,
        category: ref.category,
        weight: ref.weight
      };
      if (failing) {
        const items = detailItems(audit.details);
        entry.description = summary(audit.description);
        entry.display = audit.displayValue || "";
        entry.savingsMs = savingsMs(audit);
        entry.savingsBytes = Math.round(audit.details?.overallSavingsBytes || 0);
        entry.count = items.length;
        entry.items = items.slice(0, MAX_ITEMS);
      }
      audits[id] = entry;
    }

    const metrics = {};
    for (const [id, acronym] of METRICS) {
      const audit = lhr.audits?.[id];
      if (!audit) continue;
      metrics[acronym] = {
        title: audit.title,
        value: audit.numericValue,
        display: audit.displayValue || "",
        score: audit.score
      };
    }

    const screenshot = lhr.audits?.["final-screenshot"]?.details?.data;
    return {
      fetchTime: lhr.fetchTime,
      finalUrl: lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl,
      categories,
      metrics,
      audits,
      screenshot: typeof screenshot === "string" && screenshot.startsWith("data:image/")
        ? screenshot
        : "",
      runWarnings: (lhr.runWarnings || []).map(plainText).slice(0, 4),
      network: slimRequests(lhr)
    };
  }

  function findReports(value, found = []) {
    if (typeof value === "string") {
      if (value.length > 1000 && value.includes("\"lighthouseVersion\"")) {
        try {
          const parsed = JSON.parse(value);
          if (parsed?.audits && parsed?.categories) found.push(parsed);
        } catch {
          // Not a report string.
        }
      }
    } else if (Array.isArray(value)) {
      for (const child of value) findReports(child, found);
    }
    return found;
  }

  function dataFromScript(text) {
    const match = /^AF_initDataCallback\(\{[\s\S]*?data:(\[[\s\S]*\]), sideChannel:/.exec(text);
    if (!match) return null;
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  }

  function snapshotFromData(data, analysisId) {
    if (!Array.isArray(data)) return null;
    if (analysisId && data[0] !== analysisId) return null;
    const forms = {};
    let lighthouseVersion = "";
    let testedUrl = typeof data[1] === "string" ? data[1] : "";
    for (const lhr of findReports(data)) {
      const formFactor = lhr.configSettings?.formFactor;
      if (formFactor !== "mobile" && formFactor !== "desktop") continue;
      forms[formFactor] = slimForm(lhr);
      lighthouseVersion = lhr.lighthouseVersion || lighthouseVersion;
      testedUrl = testedUrl || lhr.requestedUrl;
    }
    if (!Object.keys(forms).length) return null;
    return {
      analysisId: typeof data[0] === "string" ? data[0] : analysisId,
      testedUrl,
      lighthouseVersion,
      forms
    };
  }

  function snapshotFromScripts(texts, analysisId) {
    for (const text of texts) {
      if (!text.startsWith("AF_initDataCallback") || !text.includes("lighthouseVersion")) continue;
      const snapshot = snapshotFromData(dataFromScript(text), analysisId);
      if (snapshot) return snapshot;
    }
    return null;
  }

  // String-only on purpose: pagespeed.web.dev enforces Trusted Types, so
  // DOMParser/innerHTML on fetched HTML throws there.
  function scriptsFromHtml(html) {
    return [...String(html).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  }

  function analysisIdFromUrl(href) {
    const match = /\/analysis\/[^/]+\/([a-z0-9]+)/i.exec(new URL(href).pathname);
    return match ? match[1] : "";
  }

  // PSI renders fresh analyses client-side, so the inline data can belong to
  // an earlier analysis. Re-fetching the analysis URL always returns the
  // server-rendered data for the one on screen.
  async function capturePage() {
    const analysisId = analysisIdFromUrl(location.href);
    if (!analysisId) {
      return { ok: false, reason: "no-analysis" };
    }
    const inline = [...document.scripts]
      .filter((script) => !script.src)
      .map((script) => script.textContent || "");
    let snapshot = snapshotFromScripts(inline, analysisId);

    if (!snapshot) {
      try {
        const response = await fetch(location.href, { credentials: "include" });
        snapshot = snapshotFromScripts(scriptsFromHtml(await response.text()), analysisId);
      } catch {
        // Fall through to the not-ready result.
      }
    }

    if (!snapshot) return { ok: false, reason: "not-ready", analysisId };
    return {
      ok: true,
      snapshot: { ...snapshot, psiUrl: location.origin + location.pathname }
    };
  }

  const api = { slimForm, findReports, snapshotFromData, snapshotFromScripts, scriptsFromHtml, dataFromScript, analysisIdFromUrl, summary };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    globalThis.__pacenote = { ...api, capturePage };
  }
})();
