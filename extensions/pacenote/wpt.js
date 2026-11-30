// Reads a WebPageTest JSON export (Export → Download JSON on a result page)
// and slims it into a snapshot Pacenote can store next to a PSI run: real-
// browser timings, checks derived from the request data, axe violations and
// the request list for the waterfall. Loaded by the side panel, the report
// and Node tests.
(() => {
  const MAX_ITEMS = 4;
  const MAX_REQUESTS = 400;

  // [key, export field, title, unit, good-at-most, poor-above]. Thresholds are
  // the Core Web Vitals / Lighthouse ones; timings without one are unrated.
  const METRICS = [
    ["TTFB", "TTFB", "Time to First Byte", "ms", 800, 1800],
    ["SR", "render", "Start Render", "ms", null, null],
    ["FCP", "firstContentfulPaint", "First Contentful Paint", "ms", 1800, 3000],
    ["LCP", "LargestContentfulPaint", "Largest Contentful Paint", "ms", 2500, 4000],
    ["CLS", "CumulativeLayoutShift", "Cumulative Layout Shift", "unitless", 0.1, 0.25],
    ["TBT", "TotalBlockingTime", "Total Blocking Time", "ms", 200, 600],
    ["SI", "SpeedIndex", "Speed Index", "ms", 3400, 5800],
    ["DC", "docTime", "Document Complete", "ms", null, null],
    ["FL", "fullyLoaded", "Fully Loaded", "ms", null, null],
    ["BYTES", "bytesIn", "Page Weight", "bytes", null, null],
    ["REQ", null, "Requests", "count", null, null]
  ];

  function formatMs(ms) {
    return ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)} s` : `${Math.round(ms)} ms`;
  }

  function formatBytes(bytes) {
    if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
    if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
    return `${bytes} B`;
  }

  function display(unit, value) {
    if (unit === "ms") return formatMs(value);
    if (unit === "bytes") return formatBytes(value);
    if (unit === "unitless") return value.toFixed(3);
    return String(value);
  }

  // Same 0–1 scale as Lighthouse scores so PacenoteCompare.rating() applies.
  function score(value, good, poor) {
    if (good === null || !Number.isFinite(value)) return null;
    if (value <= good) return 1;
    return value <= poor ? 0.7 : 0.3;
  }

  function contentKind(request) {
    const type = `${request.req_type || ""} ${request.cnt_type || ""}`.toLowerCase();
    if (/document|html/.test(type)) return "html";
    if (/script|javascript/.test(type)) return "js";
    if (/stylesheet|css/.test(type)) return "css";
    if (/image/.test(type)) return "image";
    if (/font/.test(type)) return "font";
    if (/video|audio|media/.test(type)) return "media";
    return "other";
  }

  function span(start, end) {
    return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start ? [start, end] : null;
  }

  function blockingOf(request) {
    if (request.blk_type === "blocking" || request.blk_type === "in_body_parser_blocking") return "blocking";
    if (request.blk_type === "potentially_blocking") return "potential";
    return "";
  }

  function slimRequest(request) {
    return {
      n: request.num,
      url: String(request.full_url || "").slice(0, 240),
      host: request.host || "",
      kind: contentKind(request),
      code: request.code,
      blocking: blockingOf(request),
      start: request.all_start,
      end: request.all_end,
      dns: span(request.dns_start, request.dns_end),
      connect: span(request.c_start, request.c_end),
      ssl: span(request.ssl_start, request.ssl_end),
      wait: span(request.ttfb_start, request.ttfb_end),
      download: span(request.dwn_start, request.dwn_end),
      bytes: request.b_in || 0
    };
  }

  function shortUrl(url) {
    try {
      const parsed = new URL(url);
      return (parsed.host + parsed.pathname).slice(0, 140);
    } catch {
      return String(url).slice(0, 140);
    }
  }

  function check(id, props) {
    return {
      id,
      score: 0,
      weight: 0,
      savingsMs: 0,
      savingsBytes: 0,
      source: "wpt",
      ...props,
      items: (props.items || []).slice(0, MAX_ITEMS)
    };
  }

  // Only checks the export can prove on its own; each names the Lighthouse
  // audit that flags the same problem so a combined run shows it once.
  function deriveChecks(step, requests) {
    const checks = [];

    const blocking = requests.filter((request) => blockingOf(request) === "blocking");
    if (blocking.length) {
      checks.push(check("wpt:render-blocking", {
        title: "Render-blocking requests",
        category: "performance",
        lighthouse: "render-blocking-insight",
        description: "These requests block the first render in a real Chrome load. Defer, async or inline them.",
        display: `${blocking.length} request${blocking.length === 1 ? "" : "s"}`,
        count: blocking.length,
        items: blocking.map((request) => shortUrl(request.full_url))
      }));
    }

    const ttfb = step.TTFB;
    if (Number.isFinite(ttfb) && ttfb > 800) {
      checks.push(check("wpt:slow-ttfb", {
        title: "Slow server response",
        category: "performance",
        lighthouse: "document-latency-insight",
        description: "The HTML document took longer than 800 ms to start arriving.",
        display: formatMs(ttfb),
        count: 1,
        items: []
      }));
    }

    const uncached = requests.filter((request) => request.s_cache === 0);
    if (uncached.length) {
      checks.push(check("wpt:cache", {
        title: "Static files with a short cache lifetime",
        category: "performance",
        lighthouse: "cache-insight",
        description: "WebPageTest graded these files as not cacheable for long, so repeat visits download them again.",
        display: `${uncached.length} file${uncached.length === 1 ? "" : "s"}`,
        count: uncached.length,
        items: uncached.map((request) => shortUrl(request.full_url))
      }));
    }

    const oversized = (step.Images || []).filter((image) => image.width > 0 && image.naturalWidth > image.width * 2);
    if (oversized.length) {
      checks.push(check("wpt:oversized-images", {
        title: "Images much larger than displayed",
        category: "performance",
        lighthouse: "image-delivery-insight",
        description: "These images are more than twice as wide as the space they are shown in.",
        display: `${oversized.length} image${oversized.length === 1 ? "" : "s"}`,
        count: oversized.length,
        items: oversized.map((image) => `${shortUrl(image.url)} (${image.naturalWidth}px shown at ${image.width}px)`)
      }));
    }

    const redirects = requests.filter((request) => request.code >= 300 && request.code < 400 && request.code !== 304);
    if (redirects.length) {
      checks.push(check("wpt:redirects", {
        title: "Redirected requests",
        category: "performance",
        lighthouse: "redirects",
        description: "Each redirect costs an extra round trip before the file arrives.",
        display: `${redirects.length} redirect${redirects.length === 1 ? "" : "s"}`,
        count: redirects.length,
        items: redirects.map((request) => `${request.code} ${shortUrl(request.full_url)}`)
      }));
    }

    const failed = requests.filter((request) => request.code >= 400);
    if (failed.length) {
      checks.push(check("wpt:failed-requests", {
        title: "Failed requests",
        category: "best-practices",
        lighthouse: "",
        description: "Requests that returned an error status. They waste connections and may hide broken features.",
        display: `${failed.length} request${failed.length === 1 ? "" : "s"}`,
        count: failed.length,
        items: failed.map((request) => `${request.code} ${shortUrl(request.full_url)}`)
      }));
    }

    // Lighthouse runs the same axe rules and names its audits after them.
    for (const violation of step.axe?.violations || []) {
      const nodes = violation.nodes || [];
      checks.push(check(`wpt:axe:${violation.id}`, {
        title: violation.help || violation.id,
        category: "accessibility",
        lighthouse: violation.id,
        description: "",
        display: `${nodes.length} element${nodes.length === 1 ? "" : "s"} · ${violation.impact || "issue"}`,
        count: nodes.length,
        items: nodes.map((node) => String(node.html || "").replace(/\s+/g, " ").slice(0, 160))
      }));
    }

    return checks;
  }

  function medianStep(data) {
    const runs = data?.runs;
    if (!runs || typeof runs !== "object") return null;
    const preferred = [data.medians?.LCP, data.medians?.FL, ...Object.keys(runs)];
    for (const key of preferred) {
      const steps = runs[key]?.firstView?.steps;
      if (Array.isArray(steps) && steps.length) return { run: Number(key), step: steps[0] };
    }
    return null;
  }

  // The export has no device field, so the viewport decides; the import card
  // lets the user override it.
  function guessForm(step) {
    const width = step.viewport?.width;
    return Number.isFinite(width) && width < 800 ? "mobile" : "desktop";
  }

  function fromExport(json) {
    const data = json?.data;
    const found = medianStep(data);
    if (!found || !Array.isArray(found.step.requests)) {
      throw new Error("not a WebPageTest JSON export (use Export → Download JSON on the result page)");
    }
    const { step, run } = found;
    const requests = step.requests;

    const metrics = {};
    for (const [key, field, title, unit, good, poor] of METRICS) {
      const value = field ? step[field] : requests.length;
      if (!Number.isFinite(value)) continue;
      metrics[key] = { title, value, unit, display: display(unit, value), score: score(value, good, poor) };
    }

    const fetchTime = Number.isFinite(step.date) ? new Date(step.date * 1000).toISOString() : "";
    const browser = data.browser?.name
      ? `${data.browser.name} ${String(data.browser.version || "").split(".")[0]}`.trim()
      : "";

    return {
      source: "wpt",
      testId: String(data.id || ""),
      testedUrl: data.testUrl || step.document_URL || "",
      fetchTime,
      browser,
      viewport: step.viewport ? { width: step.viewport.width, height: step.viewport.height } : null,
      form: guessForm(step),
      runs: Number(data.testRuns) || 1,
      run,
      metrics,
      checks: deriveChecks(step, requests),
      events: {
        render: step.render,
        fcp: step.firstContentfulPaint,
        lcp: step.LargestContentfulPaint,
        dcl: step.domContentLoadedEventStart,
        load: step.docTime,
        fullyLoaded: step.fullyLoaded
      },
      requests: requests
        .slice(0, MAX_REQUESTS)
        .map(slimRequest)
        .sort((a, b) => a.start - b.start || a.n - b.n),
      requestCount: requests.length
    };
  }

  const api = { METRICS, fromExport, guessForm, formatBytes };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    globalThis.PacenoteWpt = api;
  }
})();
