const groupsRoot = document.getElementById("signal-groups");
const statusChip = document.querySelector(".hero");
const statusText = document.getElementById("status");
const signalCount = document.getElementById("signal-count");
const issueCount = document.getElementById("issue-count");
const pageHost = document.getElementById("page-host");
const copyReportButton = document.getElementById("copy-report");
const toast = document.getElementById("toast");
const signalStrip = document.getElementById("signal-strip");
const MAX_STRIP_CELLS = 120;
const scoreDetails = document.getElementById("score-details");
const scoreSummary = document.getElementById("score-summary");
const pageScore = document.getElementById("page-score");
const scoreLabel = document.getElementById("score-label");
const scoreBreakdown = document.getElementById("score-breakdown");
const scoreMethod = document.getElementById("score-method");
const technicalBar = document.getElementById("technical-bar");
const technicalSummaryButton =
  document.getElementById("technical-summary");
const technicalVerdict = document.getElementById("technical-verdict");
const technicalStatus = document.getElementById("technical-status");
const runTechnicalButton = document.getElementById("run-technical");
const externalBar = document.getElementById("external-bar");
const externalSummaryButton =
  document.getElementById("external-summary");
const externalVerdict = document.getElementById("external-verdict");
const externalStatus = document.getElementById("external-status");
const runExternalButton = document.getElementById("run-external");

let activeTabId = null;
let scanResult = null;
let technicalResult = null;
let externalResult = null;
let signalGroups = [];
let scoreResult = null;
let currentFilter = "all";
let toastTimer = 0;
let scanTimer = 0;
let technicalRunToken = 0;
let scanRun = 0;
let externalRunToken = 0;
const actionItems = new Map();

function setStatus(state, label) {
  statusChip.dataset.state = state;
  statusText.textContent = label;
}

function hostFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || "Current page";
  } catch {
    return "Current page";
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("is-open");
  void toast.offsetWidth;
  toast.classList.add("is-open");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => toast.classList.remove("is-open"),
    1800
  );
}

function emptyState(title, note) {
  const container = document.createElement("div");
  container.className = "card empty";

  const heading = document.createElement("strong");
  heading.textContent = title;
  const copy = document.createElement("span");
  copy.textContent = note;
  container.append(heading, copy);
  return container;
}

function normalizeUrl(value) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

function scanRenderedPage() {
  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
  // An empty or missing value is missing, not the page's own URL (which is
  // what resolving "" against the base would give).
  const absoluteUrl = (value) => {
    if (value === null || value === undefined || !String(value).trim()) {
      return "";
    }
    try {
      return new URL(String(value).trim(), document.baseURI).href;
    } catch {
      return "";
    }
  };
  const relTokens = (element) =>
    clean(element.getAttribute("rel")).toLowerCase().split(/\s+/);
  const metaByName = (name) =>
    [...document.querySelectorAll("meta[name]")]
      .filter(
        (element) =>
          clean(element.getAttribute("name")).toLowerCase() === name
      )
      .map((element) => clean(element.getAttribute("content")));
  const metaByProperty = (property) =>
    [...document.querySelectorAll("meta[property], meta[name]")]
      .filter((element) => {
        const key = clean(
          element.getAttribute("property") || element.getAttribute("name")
        ).toLowerCase();
        return key === property;
      })
      .map((element) => clean(element.getAttribute("content")));

  // Only the document's own title in <head> counts: an SVG <title> in the
  // body labels a graphic, not the page.
  const titleElements = document.head
    ? [...document.head.children].filter(
        (element) => element.localName === "title" && !element.closest("svg")
      )
    : [];
  const descriptions = metaByName("description");
  const canonicalElements = [...document.querySelectorAll("link")].filter(
    (element) => relTokens(element).includes("canonical")
  );
  const canonicals = canonicalElements.map((element) =>
    absoluteUrl(element.getAttribute("href"))
  );

  const robotEntries = [...document.querySelectorAll("meta[name]")]
    .map((element) => ({
      name: clean(element.getAttribute("name")).toLowerCase(),
      content: clean(element.getAttribute("content"))
    }))
    .filter(({ name }) => name === "robots" || name === "googlebot");
  const robotRules = robotEntries.flatMap(({ content }) =>
    content
      .toLowerCase()
      .split(",")
      .map(clean)
      .filter(Boolean)
  );
  const hasNone = robotRules.includes("none");

  const hreflangEntries = [...document.querySelectorAll("link")]
    .filter(
      (element) =>
        relTokens(element).includes("alternate") &&
        element.hasAttribute("hreflang")
    )
    .map((element) => ({
      code: clean(element.getAttribute("hreflang")).toLowerCase(),
      url: absoluteUrl(element.getAttribute("href"))
    }));
  const hreflangCounts = {};
  hreflangEntries.forEach(({ code }) => {
    hreflangCounts[code] = (hreflangCounts[code] || 0) + 1;
  });
  const duplicateHreflangs = Object.entries(hreflangCounts)
    .filter(([, count]) => count > 1)
    .map(([code]) => code);
  const validHreflangPattern =
    /^(x-default|[a-z]{2,3}(?:-[a-z0-9]{2,8})*)$/i;
  const invalidHreflangs = hreflangEntries.filter(
    ({ code, url }) => !validHreflangPattern.test(code) || !url
  );

  const currentUrl = absoluteUrl(location.href);
  const currentComparable = (() => {
    try {
      const url = new URL(currentUrl);
      url.hash = "";
      return url.href;
    } catch {
      return currentUrl;
    }
  })();
  const hasHreflangSelfReference = hreflangEntries.some(({ url }) => {
    try {
      const alternate = new URL(url);
      alternate.hash = "";
      return alternate.href === currentComparable;
    } catch {
      return false;
    }
  });

  const images = [...document.images].map((image, index) => ({
    index,
    src: absoluteUrl(image.currentSrc || image.getAttribute("src")),
    alt: image.hasAttribute("alt")
      ? clean(image.getAttribute("alt"))
      : null,
    hasDimensions:
      Number(image.getAttribute("width")) > 0 &&
      Number(image.getAttribute("height")) > 0
  }));

  let internalLinks = 0;
  let externalLinks = 0;
  let nofollowLinks = 0;
  const linkProblems = [];
  const internalUrls = new Set();
  const externalUrls = new Set();
  const pageOrigin = location.origin;

  [...document.querySelectorAll("a")].forEach((link, index) => {
    const rawHref = clean(link.getAttribute("href"));
    const text = clean(
      link.innerText ||
        link.getAttribute("aria-label") ||
        link.getAttribute("title") ||
        [...link.querySelectorAll("img")]
          .map((image) => image.getAttribute("alt"))
          .join(" ")
    );
    const rel = relTokens(link);
    if (rel.includes("nofollow")) nofollowLinks += 1;

    if (!text) {
      linkProblems.push({
        index,
        type: "label",
        value: rawHref || "Anchor without an href"
      });
    }

    if (
      !rawHref ||
      /^javascript:/i.test(rawHref) ||
      rawHref === "#"
    ) {
      linkProblems.push({
        index,
        type: "crawl",
        value: rawHref || "Anchor without an href"
      });
      return;
    }

    const url = absoluteUrl(rawHref);
    if (!/^https?:/i.test(url)) return;
    try {
      const parsed = new URL(url);
      parsed.hash = "";
      if (parsed.origin === pageOrigin) {
        internalLinks += 1;
        internalUrls.add(parsed.href);
      } else {
        externalLinks += 1;
        externalUrls.add(parsed.href);
      }
    } catch {
      // Invalid URLs are already excluded from the crawlable totals.
    }
  });

  const mixedContent = [];
  if (location.protocol === "https:") {
    const resourceSelectors = [
      ["img", "src", "image"],
      ["script", "src", "script"],
      ["iframe", "src", "iframe"],
      ["link[rel~='stylesheet']", "href", "stylesheet"],
      ["video", "src", "video"],
      ["audio", "src", "audio"],
      ["source", "src", "media"],
      ["form", "action", "form"]
    ];
    resourceSelectors.forEach(([selector, attribute, type]) => {
      document.querySelectorAll(selector).forEach((element) => {
        const rawValue =
          selector === "img"
            ? element.currentSrc || element.getAttribute(attribute)
            : element.getAttribute(attribute);
        const url = absoluteUrl(rawValue);
        if (!/^http:\/\//i.test(url)) return;
        mixedContent.push({ type, url });
      });
    });
  }

  return {
    document: {
      url: currentUrl,
      host: location.hostname.replace(/^www\./, ""),
      title: clean(document.title),
      titleCount: titleElements.length,
      lang: clean(document.documentElement.getAttribute("lang"))
    },
    description: {
      values: descriptions
    },
    canonical: {
      values: canonicals
    },
    robots: {
      entries: robotEntries,
      noindex: hasNone || robotRules.includes("noindex"),
      nofollow: hasNone || robotRules.includes("nofollow")
    },
    social: {
      ogTitle: metaByProperty("og:title"),
      ogDescription: metaByProperty("og:description"),
      ogImage: metaByProperty("og:image").map(absoluteUrl),
      ogUrl: metaByProperty("og:url").map(absoluteUrl),
      twitterCard: metaByProperty("twitter:card"),
      twitterTitle: metaByProperty("twitter:title"),
      twitterDescription: metaByProperty("twitter:description")
    },
    hreflang: {
      entries: hreflangEntries,
      duplicateCodes: duplicateHreflangs,
      invalidEntries: invalidHreflangs,
      hasSelfReference: hasHreflangSelfReference
    },
    images: {
      total: images.length,
      missingAlt: images.filter(({ alt }) => alt === null),
      missingDimensions: images.filter(({ hasDimensions }) => !hasDimensions)
    },
    links: {
      total: document.querySelectorAll("a").length,
      internal: internalLinks,
      external: externalLinks,
      nofollow: nofollowLinks,
      problems: linkProblems,
      internalUrls: [...internalUrls],
      externalUrls: [...externalUrls]
    },
    technical: {
      mixedContent
    }
  };
}

function signal({
  label,
  value,
  note = "",
  state = "info",
  badge = "",
  action = null
}) {
  return { label, value, note, state, badge, action };
}

function first(values) {
  return values.find(Boolean) || "";
}

function cappedProblemSignals(problems, makeItem, limit = 10) {
  const items = problems.slice(0, limit).map(makeItem);
  if (problems.length > limit) {
    items.push(
      signal({
        label: `${problems.length - limit} more affected elements`,
        value: "The report is capped to keep this panel responsive.",
        state: "info"
      })
    );
  }
  return items;
}

const INTERNAL_LINK_LIMIT = 60;
const EXTERNAL_LINK_LIMIT = 24;
const EXTERNAL_ORIGIN_LIMIT = 10;
const REQUEST_TIMEOUT_MS = 9000;

function originPattern(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return `${url.protocol}//${url.host}/*`;
  } catch {
    return "";
  }
}

function cleanComparableUrl(value) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

function externalCandidates(urls) {
  const origins = new Set();
  const candidates = [];
  for (const value of urls) {
    if (candidates.length >= EXTERNAL_LINK_LIMIT) break;
    try {
      const url = new URL(value);
      const pattern = originPattern(url.href);
      if (!pattern) continue;
      if (!origins.has(pattern) && origins.size >= EXTERNAL_ORIGIN_LIMIT) {
        continue;
      }
      origins.add(pattern);
      candidates.push(url.href);
    } catch {
      // Invalid URLs are excluded from remote checking.
    }
  }
  return { urls: candidates, origins: [...origins] };
}

// A probe never reports a redirect as a failure. In Chrome, redirect: "manual"
// yields an opaque response (type "opaqueredirect", status 0, no headers), so
// the status and Location of the redirect itself cannot be read. A redirect is
// therefore detected with a manual request and then followed with a second
// one, which tells where it ends (response.url) and how that answers.
async function fetchProbe(url, { method = "HEAD", readText = false } = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );
  const request = (redirect) =>
    fetch(url, {
      method,
      cache: "no-store",
      credentials: "omit",
      redirect,
      signal: controller.signal
    });
  const discard = (response) =>
    response.body ? response.body.cancel().catch(() => {}) : null;
  try {
    let response = await request("manual");
    const isRedirect =
      response.type === "opaqueredirect" ||
      (response.status >= 300 && response.status < 400);
    if (isRedirect) {
      await discard(response);
      try {
        response = await request("follow");
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        // The chain leaves for a site this pass has no access to (a consent
        // wall, a sign-in page): Chrome blocks reading it. That is still a
        // redirect, not a failed request.
        return {
          url,
          finalUrl: url,
          status: 0,
          statusText: "",
          ok: false,
          redirected: true,
          redirectUnresolved: true,
          xRobotsTag: "",
          text: "",
          error: ""
        };
      }
    }
    let text = "";
    if (readText) {
      text = (await response.text()).slice(0, 200_000);
    } else {
      await discard(response);
    }
    const finalUrl = response.url || url;
    return {
      url,
      finalUrl,
      status: response.status,
      statusText: response.statusText,
      ok: response.ok,
      redirected:
        isRedirect || response.redirected || cleanComparableUrl(finalUrl) !== cleanComparableUrl(url),
      redirectUnresolved: false,
      xRobotsTag: response.headers.get("x-robots-tag") || "",
      text,
      error: ""
    };
  } catch (error) {
    return {
      url,
      finalUrl: url,
      status: 0,
      statusText: "",
      ok: false,
      redirected: false,
      redirectUnresolved: false,
      xRobotsTag: "",
      text: "",
      error:
        error?.name === "AbortError"
          ? "Timed out"
          : "Request failed"
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

// A link that answers HEAD with 403/405/501 is retried with GET, except when
// its address has parameters: such a GET can act (unsubscribe, confirm, add to
// cart with a token), so that link is reported as not checked instead.
async function probeLink(url) {
  const head = await fetchProbe(url);
  if (![403, 405, 501].includes(head.status)) return head;
  let hasQuery = false;
  try {
    hasQuery = new URL(url).search.length > 1;
  } catch {
    hasQuery = true;
  }
  if (hasQuery) {
    return {
      ...head,
      status: 0,
      ok: false,
      redirected: false,
      redirectUnresolved: false,
      skipped: true,
      error: "Not checked (address has parameters)"
    };
  }
  return fetchProbe(url, { method: "GET" });
}

// The page, robots.txt and the sitemap are followed to where they end; fetch
// follows same-site hops itself and fetchProbe reports a hop to another site
// as an unresolved redirect.
async function followProbe(url, options = {}) {
  return fetchProbe(url, options);
}

async function mapConcurrent(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index], index);
      }
    }
  );
  await Promise.all(runners);
  return results;
}

function sitemapUrlsFromRobots(text, pageOrigin) {
  const sameOrigin = [];
  const external = [];
  text.split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*sitemap\s*:\s*(\S+)/i);
    if (!match) return;
    try {
      const url = new URL(match[1], pageOrigin);
      url.hash = "";
      if (url.origin === pageOrigin) sameOrigin.push(url.href);
      else external.push(url.href);
    } catch {
      // Invalid sitemap declarations are ignored.
    }
  });
  return {
    sameOrigin: [...new Set(sameOrigin)].slice(0, 5),
    external: [...new Set(external)]
  };
}

async function runSiteTechnicalScan(result) {
  const pageUrl = new URL(result.document.url);
  const pageOrigin = pageUrl.origin;
  const currentUrl = cleanComparableUrl(pageUrl.href);
  const allInternalUrls = result.links.internalUrls.filter(
    (url) => cleanComparableUrl(url) !== currentUrl
  );
  const internalUrls = allInternalUrls.slice(0, INTERNAL_LINK_LIMIT);
  const robotsUrl = new URL("/robots.txt", pageOrigin).href;

  const [page, robots, internalResults] = await Promise.all([
    followProbe(pageUrl.href, { method: "GET" }),
    followProbe(robotsUrl, { method: "GET", readText: true }),
    mapConcurrent(internalUrls, 6, probeLink)
  ]);

  const declaredSitemaps = sitemapUrlsFromRobots(
    robots.text || "",
    pageOrigin
  );
  const sitemapUrls = declaredSitemaps.sameOrigin.length
    ? declaredSitemaps.sameOrigin
    : [new URL("/sitemap.xml", pageOrigin).href];
  const sitemaps = await mapConcurrent(sitemapUrls, 3, probeLink);

  return {
    page,
    robots: {
      ...robots,
      declaredSitemaps: declaredSitemaps.sameOrigin,
      externalSitemaps: declaredSitemaps.external
    },
    sitemaps,
    mixedContent: result.technical.mixedContent,
    internal: {
      total: allInternalUrls.length,
      checked: internalResults.filter((item) => !item.skipped).length,
      skipped: internalResults.filter((item) => item.skipped).length,
      truncated: allInternalUrls.length > internalResults.length,
      results: internalResults
    },
    external: null
  };
}

async function runExternalTechnicalScan(urls) {
  const candidates = externalCandidates(urls);
  const results = await mapConcurrent(candidates.urls, 6, probeLink);
  return {
    total: urls.length,
    checked: results.filter((item) => !item.skipped).length,
    skipped: results.filter((item) => item.skipped).length,
    truncated: urls.length > results.length,
    originCount: candidates.origins.length,
    results
  };
}

function remoteResultState(result) {
  if (result?.skipped) return "info";
  if (result?.redirectUnresolved && !result.error) return "warning";
  if (!result || result.error || !result.status) return "error";
  if (result.status >= 400) return "error";
  if (result.redirected || result.status >= 300) return "warning";
  return "pass";
}

function remoteResultValue(result) {
  if (result?.redirectUnresolved && !result.error) {
    return "Redirects to another site · not followed";
  }
  if (!result || result.error || !result.status) {
    return result?.error || "Request failed";
  }
  const status = `${result.status}${
    result.statusText ? ` ${result.statusText}` : ""
  }`;
  if (!result.redirected || result.finalUrl === result.url) return status;
  // The status is the one the redirect ends on.
  return `Redirects to ${result.finalUrl} · ${status}`;
}

function scoreBand(value) {
  if (value >= 90) return { key: "strong", label: "Strong" };
  if (value >= 70) return { key: "good", label: "Good" };
  if (value >= 50) return { key: "warning", label: "Needs work" };
  return { key: "risk", label: "At risk" };
}

function calculateScore(result, technical = null) {
  const audits = [];
  const addAudit = (category, label, weight, ratio, applicable = true) => {
    if (!applicable) return;
    const safeRatio = Number.isFinite(ratio)
      ? Math.min(1, Math.max(0, ratio))
      : 0;
    audits.push({
      category,
      label,
      weight,
      ratio: safeRatio,
      earned: weight * safeRatio
    });
  };
  const hasValue = (values) => values.some(Boolean);
  const problemCount = (type) =>
    new Set(
      result.links.problems
        .filter((problem) => problem.type === type)
        .map((problem) => problem.index)
    ).size;

  const titleRatio =
    result.document.title && result.document.titleCount === 1
      ? 1
      : result.document.title
        ? 0.35
        : 0;
  const descriptionRatio =
    result.description.values.length === 1 &&
    hasValue(result.description.values)
      ? 1
      : hasValue(result.description.values)
        ? 0.25
        : 0.35;
  const canonicalRatio =
    result.canonical.values.length === 1 && result.canonical.values[0]
      ? 1
      : !result.canonical.values.some(Boolean)
        ? 0.55
        : 0;
  const robotsRatio = result.robots.noindex
    ? 0
    : result.robots.nofollow
      ? 0.35
      : 1;

  addAudit("search", "Page title", 12, titleRatio);
  addAudit("search", "Meta description", 7, descriptionRatio);
  addAudit("search", "Canonical URL", 12, canonicalRatio);
  addAudit("search", "Robots directives", 19, robotsRatio);

  addAudit("content", "Document language", 5, result.document.lang ? 1 : 0);
  addAudit(
    "content",
    "Image alt coverage",
    13,
    result.images.total
      ? 1 - result.images.missingAlt.length / result.images.total
      : 1,
    result.images.total > 0
  );
  addAudit(
    "content",
    "Image dimension coverage",
    4,
    result.images.total
      ? 1 - result.images.missingDimensions.length / result.images.total
      : 1,
    result.images.total > 0
  );
  addAudit(
    "content",
    "Link names",
    6,
    result.links.total
      ? 1 - problemCount("label") / result.links.total
      : 1,
    result.links.total > 0
  );

  addAudit(
    "sharing",
    "Open Graph title",
    1.5,
    hasValue(result.social.ogTitle) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Open Graph description",
    1.5,
    hasValue(result.social.ogDescription) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Open Graph image",
    3,
    hasValue(result.social.ogImage) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Open Graph URL",
    1,
    hasValue(result.social.ogUrl) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Twitter card",
    1,
    hasValue(result.social.twitterCard) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Twitter title",
    1,
    hasValue(result.social.twitterTitle) ? 1 : 0
  );
  addAudit(
    "sharing",
    "Twitter description",
    1,
    hasValue(result.social.twitterDescription) ? 1 : 0
  );

  addAudit(
    "links",
    "Crawlable anchors",
    7,
    result.links.total
      ? 1 - problemCount("crawl") / result.links.total
      : 1,
    result.links.total > 0
  );

  const hreflangCount = result.hreflang.entries.length;
  addAudit(
    "international",
    "Valid language alternates",
    2.5,
    hreflangCount
      ? 1 - result.hreflang.invalidEntries.length / hreflangCount
      : 1,
    hreflangCount > 0
  );
  addAudit(
    "international",
    "Unique language codes",
    1,
    result.hreflang.duplicateCodes.length ? 0 : 1,
    hreflangCount > 0
  );
  addAudit(
    "international",
    "Self-reference",
    1.5,
    result.hreflang.hasSelfReference ? 1 : 0,
    hreflangCount > 0
  );

  if (technical) {
    const technicalNoindex =
      /\b(?:none|noindex)\b/i.test(technical.page.xRobotsTag);
    const goodInternalLinks = technical.internal.results.filter(
      (item) => remoteResultState(item) === "pass"
    ).length;
    const redirectedInternalLinks = technical.internal.results.filter(
      (item) => remoteResultState(item) === "warning"
    ).length;
    const internalRatio = technical.internal.checked
      ? (goodInternalLinks + redirectedInternalLinks * 0.7) /
        technical.internal.checked
      : 1;

    addAudit(
      "technical",
      "Page response",
      6,
      remoteResultState(technical.page) === "pass"
        ? 1
        : remoteResultState(technical.page) === "warning"
          ? 0.7
          : 0
    );
    addAudit(
      "technical",
      "HTTP robots directives",
      6,
      technicalNoindex ? 0 : 1
    );
    addAudit(
      "technical",
      "Secure page resources",
      4,
      technical.mixedContent.length ? 0 : 1
    );
    addAudit(
      "technical",
      "Internal link responses",
      4,
      internalRatio
    );
  }

  const categoryDefinitions = [
    { key: "search", label: "Search readiness" },
    { key: "content", label: "Content quality" },
    { key: "sharing", label: "Sharing previews" },
    { key: "links", label: "Link quality" },
    { key: "international", label: "International" },
    { key: "technical", label: "Technical health" }
  ];
  const categories = categoryDefinitions
    .map(({ key, label }) => {
      const entries = audits.filter((audit) => audit.category === key);
      const possible = entries.reduce(
        (total, audit) => total + audit.weight,
        0
      );
      const earned = entries.reduce(
        (total, audit) => total + audit.earned,
        0
      );
      return {
        key,
        label,
        possible,
        earned,
        score: possible ? Math.round((earned / possible) * 100) : null
      };
    })
    .filter(({ possible }) => possible > 0);
  const possible = categories.reduce(
    (total, category) => total + category.possible,
    0
  );
  const earned = categories.reduce(
    (total, category) => total + category.earned,
    0
  );
  let overall = possible ? Math.round((earned / possible) * 100) : 0;
  let limiter = "";
  if (result.robots.noindex) {
    overall = Math.min(overall, 49);
    limiter = "Capped below 50 by a noindex directive.";
  } else if (
    technical?.page.xRobotsTag &&
    /\b(?:none|noindex)\b/i.test(technical.page.xRobotsTag)
  ) {
    overall = Math.min(overall, 49);
    limiter = "Capped below 50 by an X-Robots-Tag noindex directive.";
  } else if (!result.document.title || result.document.titleCount === 0) {
    overall = Math.min(overall, 69);
    limiter = "Capped below 70 by a missing page title.";
  }
  const band = scoreBand(overall);

  return {
    overall,
    band,
    categories,
    auditCount: audits.length,
    possible,
    limiter
  };
}

// One cell per signal read, in panel order; issues (warnings and errors) solid.
function renderSignalStrip(items) {
  signalStrip.replaceChildren();
  items.slice(0, MAX_STRIP_CELLS).forEach(({ state }) => {
    const cell = document.createElement("span");
    cell.className = "sig-cell";
    if (state === "error" || state === "warning") cell.dataset.issue = "";
    signalStrip.appendChild(cell);
  });
}

function resetScore(label = "Scanning") {
  renderSignalStrip([]);
  scoreResult = null;
  scoreDetails.open = false;
  scoreDetails.dataset.state = "unavailable";
  delete scoreDetails.dataset.band;
  pageScore.textContent = "—";
  scoreLabel.textContent = label;
  scoreSummary.setAttribute("aria-disabled", "true");
  scoreSummary.setAttribute(
    "aria-label",
    `Page score unavailable. ${label}`
  );
  scoreSummary.tabIndex = -1;
  scoreMethod.textContent =
    "Weighted page audit—not a Google ranking score.";
  scoreDetails
    .querySelector(".score-ring")
    .style.setProperty("--score", "0");
  scoreBreakdown.replaceChildren();
}

function updateScore(score) {
  scoreResult = score;
  scoreDetails.dataset.state = "ready";
  scoreDetails.dataset.band = score.band.key;
  pageScore.textContent = String(score.overall);
  scoreLabel.textContent = score.band.label;
  scoreSummary.removeAttribute("aria-disabled");
  scoreSummary.setAttribute(
    "aria-label",
    `Page score ${score.overall} out of 100, ${score.band.label}. Open weighted score details`
  );
  scoreSummary.title = `${score.auditCount} applicable checks${
    score.limiter ? `. ${score.limiter}` : ""
  }`;
  scoreSummary.tabIndex = 0;
  scoreMethod.textContent = `${score.auditCount} applicable checks. ${
    score.limiter ||
    "Weighted page audit—not a Google ranking score."
  }`;
  scoreDetails
    .querySelector(".score-ring")
    .style.setProperty("--score", String(score.overall));

  scoreBreakdown.replaceChildren();
  score.categories.forEach((category) => {
    const row = document.createElement("div");
    row.className = "score-category";
    const label = document.createElement("span");
    label.textContent = `${category.label} · ${category.possible} pts`;
    const value = document.createElement("b");
    value.textContent = String(category.score);
    const scale = document.createElement("small");
    scale.textContent = "/100";
    value.appendChild(scale);
    row.append(label, value);
    scoreBreakdown.appendChild(row);
  });
}

function buildSignalGroups(
  result,
  technical = null,
  external = null
) {
  const currentUrl = normalizeUrl(result.document.url);
  const title = result.document.title;
  const descriptions = result.description.values;
  const canonicals = result.canonical.values;
  const robotText = result.robots.entries
    .map(({ name, content }) => `${name}: ${content}`)
    .join(" · ");

  const essentials = [];
  if (!title || result.document.titleCount === 0) {
    essentials.push(
      signal({
        label: "Page title",
        value: "Missing",
        note: "Every indexable page should provide a descriptive title.",
        state: "error"
      })
    );
  } else if (result.document.titleCount > 1) {
    essentials.push(
      signal({
        label: "Page title",
        value: title,
        note: `${result.document.titleCount} title elements found.`,
        state: "error",
        badge: `${title.length} chars`,
        action: { type: "copy", value: title }
      })
    );
  } else {
    essentials.push(
      signal({
        label: "Page title",
        value: title,
        note: "Google may truncate title links to fit the device.",
        state: "pass",
        badge: `${title.length} chars`,
        action: { type: "copy", value: title }
      })
    );
  }

  if (!descriptions.length || !first(descriptions)) {
    essentials.push(
      signal({
        label: "Meta description",
        value: "Not provided",
        note: "Google may create a snippet from the page content.",
        state: "warning"
      })
    );
  } else if (descriptions.length > 1) {
    const description = first(descriptions);
    essentials.push(
      signal({
        label: "Meta description",
        value: description,
        note: `${descriptions.length} description tags found.`,
        state: "error",
        badge: `${description.length} chars`,
        action: { type: "copy", value: description }
      })
    );
  } else {
    const description = descriptions[0];
    essentials.push(
      signal({
        label: "Meta description",
        value: description,
        note: "Google may use page content instead for some searches.",
        state: "pass",
        badge: `${description.length} chars`,
        action: { type: "copy", value: description }
      })
    );
  }

  if (!canonicals.length) {
    essentials.push(
      signal({
        label: "Canonical URL",
        value: "Not declared",
        note: "Add one when duplicate URL variants are possible.",
        state: "warning"
      })
    );
  } else if (canonicals.length > 1) {
    essentials.push(
      signal({
        label: "Canonical URL",
        value: canonicals.filter(Boolean).join(" · ") || "Invalid values",
        note: `${canonicals.length} canonical declarations found.`,
        state: "error"
      })
    );
  } else if (!canonicals[0]) {
    // An empty or unusable href declares nothing: treated as missing.
    essentials.push(
      signal({
        label: "Canonical URL",
        value: "Not declared (empty href)",
        note: "The canonical link has no usable URL, so it counts as missing.",
        state: "warning"
      })
    );
  } else {
    const canonical = normalizeUrl(canonicals[0]);
    essentials.push(
      signal({
        label: "Canonical URL",
        value: canonicals[0],
        note:
          canonical === currentUrl
            ? "Self-referencing canonical."
            : "Points to a different URL; confirm this is intentional.",
        state: canonical === currentUrl ? "pass" : "info",
        action: { type: "copy", value: canonicals[0] }
      })
    );
  }

  essentials.push(
    signal({
      label: "Robots directives",
      value: robotText || "index, follow",
      note: robotText ? "Rendered meta directives." : "Default behavior.",
      state: result.robots.noindex
        ? "error"
        : result.robots.nofollow
          ? "warning"
          : "pass",
      badge: result.robots.noindex
        ? "noindex"
        : result.robots.nofollow
          ? "nofollow"
          : ""
    })
  );

  essentials.push(
    signal({
      label: "Document language",
      value: result.document.lang || "Not declared",
      note: result.document.lang
        ? "Language declared on the html element."
        : "Add a lang attribute for users and assistive technology.",
      state: result.document.lang ? "pass" : "warning",
      badge: result.document.lang || ""
    })
  );

  const social = [
    signal({
      label: "Open Graph title",
      value: first(result.social.ogTitle) || "Not provided",
      state: first(result.social.ogTitle) ? "pass" : "info",
      note: first(result.social.ogTitle)
        ? "Used by many link previews."
        : "Optional unless rich social sharing matters.",
      action: first(result.social.ogTitle)
        ? { type: "copy", value: first(result.social.ogTitle) }
        : null
    }),
    signal({
      label: "Open Graph description",
      value: first(result.social.ogDescription) || "Not provided",
      state: first(result.social.ogDescription) ? "pass" : "info",
      note: first(result.social.ogDescription)
        ? "Available to link previews."
        : "Optional social metadata.",
      action: first(result.social.ogDescription)
        ? { type: "copy", value: first(result.social.ogDescription) }
        : null
    }),
    signal({
      label: "Open Graph image",
      value: first(result.social.ogImage) || "Not provided",
      state: first(result.social.ogImage) ? "pass" : "info",
      note: first(result.social.ogImage)
        ? "Preview image resolves to an absolute URL."
        : "Add one when shared links need a visual preview.",
      action: first(result.social.ogImage)
        ? { type: "copy", value: first(result.social.ogImage) }
        : null
    }),
    signal({
      label: "Open Graph URL",
      value: first(result.social.ogUrl) || "Not provided",
      state: first(result.social.ogUrl) ? "pass" : "info",
      note: first(result.social.ogUrl)
        ? "Share URL resolves to an absolute URL."
        : "Optional when the canonical URL already represents this page.",
      action: first(result.social.ogUrl)
        ? { type: "copy", value: first(result.social.ogUrl) }
        : null
    }),
    signal({
      label: "Twitter metadata",
      value: [
        first(result.social.twitterCard) || "No card",
        first(result.social.twitterTitle) ? "title" : "no title",
        first(result.social.twitterDescription)
          ? "description"
          : "no description"
      ].join(" · "),
      state:
        first(result.social.twitterCard) &&
        first(result.social.twitterTitle) &&
        first(result.social.twitterDescription)
          ? "pass"
          : first(result.social.twitterCard) ||
              first(result.social.twitterTitle) ||
              first(result.social.twitterDescription)
            ? "warning"
            : "info",
      note:
        first(result.social.twitterCard) ||
        first(result.social.twitterTitle) ||
        first(result.social.twitterDescription)
          ? "The score considers all three fields."
          : "Open Graph may still be used as a fallback."
    })
  ];

  const international = [];
  const hreflang = result.hreflang;
  if (!hreflang.entries.length) {
    international.push(
      signal({
        label: "Language alternates",
        value: "No hreflang declarations",
        note: "Only needed for localized versions of equivalent content.",
        state: "info"
      })
    );
  } else {
    const invalidCount = hreflang.invalidEntries.length;
    const duplicateCount = hreflang.duplicateCodes.length;
    international.push(
      signal({
        label: "Language alternates",
        value: `${hreflang.entries.length} declarations`,
        note:
          invalidCount || duplicateCount
            ? `${invalidCount} malformed · ${duplicateCount} duplicated`
            : "Codes and URLs are structurally valid.",
        state: invalidCount ? "error" : duplicateCount ? "warning" : "pass",
        badge: `${hreflang.entries.length}`
      })
    );
    international.push(
      signal({
        label: "Self-reference",
        value: hreflang.hasSelfReference
          ? "Current URL is included"
          : "Current URL is missing",
        note: "Localized sets should include the current page.",
        state: hreflang.hasSelfReference ? "pass" : "warning"
      })
    );
    hreflang.entries.slice(0, 8).forEach(({ code, url }) => {
      international.push(
        signal({
          label: code || "Empty hreflang",
          value: url || "Missing or unusable URL",
          state: code && url ? "info" : "error",
          action: url ? { type: "copy", value: url } : null
        })
      );
    });
    if (hreflang.entries.length > 8) {
      international.push(
        signal({
          label: `${hreflang.entries.length - 8} more alternates`,
          value: "Additional declarations are included in the copied report.",
          state: "info"
        })
      );
    }
  }

  const imageSignals = [
    signal({
      label: "Images",
      value: `${result.images.total} rendered image${
        result.images.total === 1 ? "" : "s"
      }`,
      note: `${result.images.missingAlt.length} missing alt · ${
        result.images.missingDimensions.length
      } without dimensions`,
      state: result.images.missingAlt.length
        ? "error"
        : result.images.missingDimensions.length
          ? "warning"
          : result.images.total
            ? "pass"
            : "info",
      badge: `${result.images.total}`
    })
  ];
  // An inline image's address is its whole file as text: name it instead.
  const imageName = (src, index) => {
    if (!src) return `Image ${index + 1}`;
    const inline = /^data:([^;,]*)[^,]*,/.exec(src);
    if (!inline) return src;
    const type = (inline[1].split("/")[1] || "image").replace("+xml", "").toUpperCase();
    const kb = Math.max(1, Math.round((src.length - inline[0].length) * 0.75 / 1024));
    return `Image ${index + 1}: inline ${type}, about ${kb} KB`;
  };
  imageSignals.push(
    ...cappedProblemSignals(result.images.missingAlt, ({ index, src }) =>
      signal({
        label: "Missing alt attribute",
        value: imageName(src, index),
        note: "Reveal this image on the page.",
        state: "error",
        action: { type: "reveal", locator: { type: "image", index } }
      })
    )
  );
  imageSignals.push(
    ...cappedProblemSignals(
      result.images.missingDimensions,
      ({ index, src }) =>
        signal({
          label: "No explicit dimensions",
          value: imageName(src, index),
          note: "Width and height attributes help reserve layout space.",
          state: "warning",
          action: { type: "reveal", locator: { type: "image", index } }
        }),
      6
    )
  );

  const linkSignals = [
    signal({
      label: "Links",
      value: `${result.links.internal} internal · ${result.links.external} external`,
      note: `${result.links.nofollow} nofollow · ${result.links.total} anchors total`,
      state: result.links.problems.length ? "warning" : "pass",
      badge: `${result.links.total}`
    })
  ];
  linkSignals.push(
    ...cappedProblemSignals(result.links.problems, ({ index, type, value }) =>
      signal({
        label:
          type === "label"
            ? "Link has no useful text"
            : "Non-crawlable anchor",
        value,
        note: "Reveal this link on the page.",
        state: type === "label" ? "error" : "warning",
        action: { type: "reveal", locator: { type: "link", index } }
      })
    )
  );

  const groups = [
    { key: "essentials", label: "Search essentials", items: essentials },
    { key: "social", label: "Sharing previews", items: social },
    {
      key: "international",
      label: "International",
      items: international
    },
    { key: "images", label: "Images", items: imageSignals },
    { key: "links", label: "Links", items: linkSignals }
  ];
  if (technical) groups.push(buildTechnicalGroup(technical, result));
  if (result.links.externalUrls.length) {
    groups.push(buildExternalGroup(external, result));
  }
  return groups;
}

function remoteIssueSignals(results, scope) {
  const issues = results.filter(
    (result) => remoteResultState(result) !== "pass"
  );
  return cappedProblemSignals(
    issues,
    (result) =>
      signal({
        label:
          result.skipped
            ? `${scope} not checked`
            : remoteResultState(result) === "warning"
              ? `${scope} redirect`
              : `${scope} response issue`,
        value: result.url,
        note: remoteResultValue(result),
        state: remoteResultState(result),
        action: { type: "copy", value: result.url }
      }),
    12
  );
}

function remoteSummaryState(results) {
  if (results.some((result) => remoteResultState(result) === "error")) {
    return "error";
  }
  if (results.some((result) => remoteResultState(result) === "warning")) {
    return "warning";
  }
  return results.length ? "pass" : "info";
}

function buildTechnicalGroup(technical, result) {
  const xRobots = technical.page.xRobotsTag.trim();
  const xRobotsNoindex = /\b(?:none|noindex)\b/i.test(xRobots);
  const xRobotsNofollow = /\bnofollow\b/i.test(xRobots);
  const internalIssues = technical.internal.results.filter((item) =>
    ["error", "warning"].includes(remoteResultState(item))
  ).length;
  const items = [
    signal({
      label: "Page response",
      value: remoteResultValue(technical.page),
      note: "Anonymous request to the current URL.",
      state: remoteResultState(technical.page),
      action: { type: "copy", value: technical.page.finalUrl }
    }),
    signal({
      label: "X-Robots-Tag",
      value: xRobots || "Not present",
      note: xRobots
        ? "HTTP response indexing directives."
        : "No HTTP-level indexing restriction was returned.",
      state: xRobotsNoindex
        ? "error"
        : xRobotsNofollow
          ? "warning"
          : xRobots
            ? "info"
            : "pass"
    }),
    signal({
      label: "Mixed content",
      value: technical.mixedContent.length
        ? `${technical.mixedContent.length} insecure resource${
            technical.mixedContent.length === 1 ? "" : "s"
          }`
        : result.document.url.startsWith("https:")
          ? "No HTTP resources found"
          : "Not applicable on an HTTP page",
      note: technical.mixedContent.length
        ? "HTTP resources were referenced by this HTTPS page."
        : "Checked rendered resource and form URLs.",
      state: technical.mixedContent.length ? "error" : "pass",
      badge: technical.mixedContent.length
        ? String(technical.mixedContent.length)
        : ""
    }),
    signal({
      label: "Internal link responses",
      value: `${technical.internal.checked} checked · ${internalIssues} issue${
        internalIssues === 1 ? "" : "s"
      }${technical.internal.skipped ? ` · ${technical.internal.skipped} not checked` : ""}`,
      note: technical.internal.truncated
        ? `Limited to ${INTERNAL_LINK_LIMIT} unique URLs for this pass.`
        : "Unique rendered URLs; fragment variants are combined.",
      state: remoteSummaryState(technical.internal.results),
      badge: String(technical.internal.checked)
    })
  ];

  items.push(
    ...cappedProblemSignals(
      technical.mixedContent,
      ({ type, url }) =>
        signal({
          label: `Insecure ${type}`,
          value: url,
          note: "Copy this resource URL.",
          state: "error",
          action: { type: "copy", value: url }
        }),
      8
    )
  );
  items.push(
    ...remoteIssueSignals(technical.internal.results, "Internal link")
  );

  const robotsState =
    technical.robots.status === 404
      ? "info"
      : remoteResultState(technical.robots);
  items.push(
    signal({
      label: "robots.txt",
      value: remoteResultValue(technical.robots),
      note:
        technical.robots.status === 404
          ? "No robots.txt file was published."
          : `${technical.robots.declaredSitemaps.length} same-site sitemap declaration${
              technical.robots.declaredSitemaps.length === 1 ? "" : "s"
            }.`,
      state: robotsState,
      action: { type: "copy", value: technical.robots.url }
    })
  );

  const availableSitemaps = technical.sitemaps.filter(
    (sitemap) => sitemap.status >= 200 && sitemap.status < 400
  );
  items.push(
    signal({
      label: "Sitemap availability",
      value: availableSitemaps.length
        ? `${availableSitemaps.length} available`
        : "No available same-site sitemap found",
      note: technical.robots.externalSitemaps.length
        ? `${technical.robots.externalSitemaps.length} cross-domain declaration${
            technical.robots.externalSitemaps.length === 1 ? "" : "s"
          } not fetched without separate access.`
        : "Checks robots.txt declarations or the conventional /sitemap.xml URL.",
      state: availableSitemaps.length
        ? "pass"
        : technical.sitemaps.some(
              (item) =>
                (item.status && item.status !== 404) || item.redirectUnresolved
            )
          ? "warning"
          : "info"
    })
  );
  technical.sitemaps.forEach((sitemap) => {
    items.push(
      signal({
        label: "Sitemap",
        value: sitemap.url,
        note: remoteResultValue(sitemap),
        state:
          sitemap.status === 404 ? "info" : remoteResultState(sitemap),
        action: { type: "copy", value: sitemap.url }
      })
    );
  });

  return {
    key: "technical",
    label: "Technical pass",
    items
  };
}

function buildExternalGroup(external, result) {
  if (!external) {
    return {
      key: "external",
      label: "External pass",
      items: [
        signal({
          label: "External link responses",
          value: `${result.links.externalUrls.length} unique URL${
            result.links.externalUrls.length === 1 ? "" : "s"
          } not checked`,
          note: "Run the external pass above to check exact origins temporarily.",
          state: "info"
        })
      ]
    };
  }

  const externalIssues = external.results.filter((item) =>
    ["error", "warning"].includes(remoteResultState(item))
  ).length;
  return {
    key: "external",
    label: "External pass",
    items: [
      signal({
        label: "External link responses",
        value: `${external.checked} checked · ${externalIssues} issue${
          externalIssues === 1 ? "" : "s"
        }${external.skipped ? ` · ${external.skipped} not checked` : ""}`,
        note: external.truncated
          ? `Limited to ${EXTERNAL_LINK_LIMIT} URLs across ${EXTERNAL_ORIGIN_LIMIT} origins.`
          : `${external.originCount} exact origin permission${
              external.originCount === 1 ? "" : "s"
            } used temporarily.`,
        state: remoteSummaryState(external.results),
        badge: String(external.checked)
      }),
      ...remoteIssueSignals(external.results, "External link")
    ]
  };
}

function updateTechnicalVerdict(technical) {
  if (!technical || !scanResult) {
    technicalBar.dataset.state = "idle";
    technicalVerdict.textContent = "Ready";
    technicalSummaryButton.disabled = true;
    technicalSummaryButton.setAttribute(
      "aria-label",
      "Technical pass has not run"
    );
    return;
  }

  let errors = technical.mixedContent.length;
  let warnings = 0;
  const countRemoteState = (remote) => {
    const state = remoteResultState(remote);
    if (state === "error") errors += 1;
    if (state === "warning") warnings += 1;
  };
  countRemoteState(technical.page);
  if (/\b(?:none|noindex)\b/i.test(technical.page.xRobotsTag)) {
    errors += 1;
  } else if (/\bnofollow\b/i.test(technical.page.xRobotsTag)) {
    warnings += 1;
  }
  technical.internal.results.forEach(countRemoteState);
  if (technical.robots.status !== 404) {
    countRemoteState(technical.robots);
  }
  technical.sitemaps
    .filter(({ status }) => status !== 404)
    .forEach(countRemoteState);
  const issues = errors + warnings;
  technicalBar.dataset.state = issues ? "issue" : "ok";
  technicalVerdict.textContent = issues
    ? `${issues} issue${issues === 1 ? "" : "s"}`
    : "All clear";
  technicalStatus.textContent = issues
    ? `${errors} error${errors === 1 ? "" : "s"} · ${warnings} warning${
        warnings === 1 ? "" : "s"
      }`
    : "Every technical check passed";
  technicalSummaryButton.disabled = false;
  technicalSummaryButton.setAttribute(
    "aria-label",
    issues
      ? `Technical pass found ${errors} errors and ${warnings} warnings. Jump to results`
      : "Every technical check passed. Jump to results"
  );
}

function updateExternalVerdict(external) {
  if (!scanResult) {
    externalBar.dataset.state = "idle";
    externalVerdict.textContent = "Ready";
    externalStatus.textContent = "Outbound links only";
    externalSummaryButton.disabled = true;
    externalSummaryButton.setAttribute(
      "aria-label",
      "External pass is unavailable"
    );
    return;
  }

  const available = scanResult.links.externalUrls.length;
  if (!available) {
    externalBar.dataset.state = "ok";
    externalVerdict.textContent = "None found";
    externalStatus.textContent = "No external links to check";
    externalSummaryButton.disabled = true;
    externalSummaryButton.setAttribute(
      "aria-label",
      "No external links were found"
    );
    return;
  }

  if (!external) {
    externalBar.dataset.state = "idle";
    externalVerdict.textContent = "Not run";
    externalStatus.textContent = `${available} link${
      available === 1 ? "" : "s"
    } ready`;
    externalSummaryButton.disabled = false;
    externalSummaryButton.setAttribute(
      "aria-label",
      `${available} external link${
        available === 1 ? "" : "s"
      } not checked. Jump to results`
    );
    return;
  }

  let errors = 0;
  let warnings = 0;
  external.results.forEach((result) => {
    const state = remoteResultState(result);
    if (state === "error") errors += 1;
    if (state === "warning") warnings += 1;
  });
  const issues = errors + warnings;
  externalBar.dataset.state = issues ? "issue" : "ok";
  externalVerdict.textContent = issues
    ? `${issues} issue${issues === 1 ? "" : "s"}`
    : "All clear";
  externalStatus.textContent = issues
    ? `${errors} error${errors === 1 ? "" : "s"} · ${warnings} warning${
        warnings === 1 ? "" : "s"
      }`
    : `${external.checked} link${
        external.checked === 1 ? "" : "s"
      } passed`;
  externalSummaryButton.disabled = false;
  externalSummaryButton.setAttribute(
    "aria-label",
    issues
      ? `External pass found ${errors} errors and ${warnings} warnings. Jump to results`
      : `Every checked external link passed. Jump to results`
  );
}

function stateLabel(state) {
  return {
    pass: "Pass",
    warning: "Warning",
    error: "Error",
    info: "Information"
  }[state] || "Information";
}

function stateMark(state) {
  return {
    pass: "✓",
    warning: "!",
    error: "×",
    info: "i"
  }[state] || "i";
}

function actionIcon(type) {
  const wrapper = document.createElement("span");
  wrapper.className = "row-action";
  wrapper.setAttribute("aria-hidden", "true");
  const icons = {
    copy:
      '<svg viewBox="0 0 20 20"><rect x="6.5" y="6.5" width="9" height="9" rx="2"></rect><path d="M13.5 6V4.8A1.8 1.8 0 0 0 11.7 3H4.8A1.8 1.8 0 0 0 3 4.8v6.9a1.8 1.8 0 0 0 1.8 1.8H6"></path></svg>',
    reveal:
      '<svg viewBox="0 0 20 20"><path d="M6 4H4.8A1.8 1.8 0 0 0 3 5.8v9.4A1.8 1.8 0 0 0 4.8 17h9.4a1.8 1.8 0 0 0 1.8-1.8V14"></path><path d="M10 3h7v7"></path><path d="m17 3-8 8"></path></svg>'
  };
  wrapper.innerHTML = icons[type] || icons.reveal;
  return wrapper;
}

const DOT_STATE = { pass: "ok", warning: "warn", error: "error", info: "idle" };

function signalRow(item, id) {
  const row = document.createElement(item.action ? "button" : "div");
  row.className = "row signal-row";
  row.dataset.state = item.state;

  if (item.action) {
    row.type = "button";
    row.dataset.signalId = id;
    const actionLabel = {
      copy: "Copy value",
      reveal: "Reveal element on the page"
    }[item.action.type];
    row.setAttribute(
      "aria-label",
      `${stateLabel(item.state)}: ${item.label}. ${item.value}. ${
        actionLabel || "Open action"
      }`
    );
  }

  // The state is a coloured dot plus a mark, never colour alone.
  const mark = document.createElement("span");
  mark.className = "dot signal-mark";
  mark.dataset.state = DOT_STATE[item.state] || "idle";
  mark.textContent = stateMark(item.state);
  mark.setAttribute("aria-hidden", "true");

  const srState = document.createElement("span");
  srState.className = "sr-only";
  srState.textContent = `${stateLabel(item.state)}: `;

  const copy = document.createElement("span");
  copy.className = "row-main";

  const label = document.createElement("span");
  label.className = "row-title";
  label.textContent = item.label;

  const value = document.createElement("span");
  value.className = "signal-value";
  value.textContent = item.value;
  copy.append(label, value);

  if (item.note) {
    const note = document.createElement("span");
    note.className = "row-sub";
    note.textContent = item.note;
    copy.appendChild(note);
  }

  const tail = document.createElement("span");
  tail.className = "row-end signal-tail";
  if (item.badge) {
    const badge = document.createElement("span");
    badge.className = "chip";
    badge.textContent = item.badge;
    tail.appendChild(badge);
  }
  if (item.action) tail.appendChild(actionIcon(item.action.type));

  row.append(mark, srState, copy, tail);
  return row;
}

function render() {
  groupsRoot.replaceChildren();
  actionItems.clear();

  let renderedGroups = 0;
  signalGroups.forEach((group, groupIndex) => {
    const items = group.items.filter(
      (item) =>
        currentFilter === "all" ||
        item.state === "error" ||
        item.state === "warning"
    );
    if (!items.length) return;

    const section = document.createElement("section");
    section.className = "signal-group";
    section.id = `group-${group.key}`;
    section.setAttribute("aria-labelledby", `group-${group.key}-heading`);
    if (group.key === "technical" || group.key === "external") {
      section.tabIndex = -1;
    }

    const title = document.createElement("h3");
    title.className = "label";
    title.id = `group-${group.key}-heading`;
    title.textContent = group.label;
    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = ` · ${items.length}`;
    title.appendChild(count);

    const list = document.createElement("div");
    list.className = "card signal-list";
    items.forEach((item, itemIndex) => {
      const id = `${group.key}-${groupIndex}-${itemIndex}`;
      if (item.action) actionItems.set(id, item);
      list.appendChild(signalRow(item, id));
    });

    section.append(title, list);
    groupsRoot.appendChild(section);
    renderedGroups += 1;
  });

  if (!renderedGroups) {
    groupsRoot.appendChild(
      emptyState(
        "No issues in this view",
        "Switch back to All to see every detected page signal."
      )
    );
  }
}

function updateSummary() {
  const items = signalGroups.flatMap((group) => group.items);
  const issues = items.filter(
    ({ state }) => state === "error" || state === "warning"
  );
  signalCount.textContent = String(items.length);
  issueCount.textContent = String(issues.length);
  renderSignalStrip(items);
  updateScore(calculateScore(scanResult, technicalResult));
  setStatus(
    issues.length ? "issue" : "ok",
    issues.length
      ? `${issues.length} issue${issues.length === 1 ? "" : "s"}`
      : "All clear"
  );
}

async function copyText(value, successMessage) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(successMessage);
  } catch {
    showToast("Could not copy to the clipboard");
  }
}

function reportText() {
  const lines = [
    "Page Signals report",
    scanResult?.document.url || "",
    "",
    scoreResult
      ? `Page score: ${scoreResult.overall}/100 — ${scoreResult.band.label}`
      : "Page score: unavailable",
    "Weighted page audit, not a Google ranking score."
  ];
  if (scoreResult) {
    scoreResult.categories.forEach((category) => {
      lines.push(`${category.label}: ${category.score}/100`);
    });
    if (scoreResult.limiter) lines.push(scoreResult.limiter);
  }
  lines.push("");
  signalGroups.forEach((group) => {
    lines.push(group.label);
    group.items.forEach((item) => {
      const detail = [item.value, item.note].filter(Boolean).join(" — ");
      lines.push(`[${stateLabel(item.state).toUpperCase()}] ${item.label}: ${detail}`);
    });
    lines.push("");
  });
  // The panel lists the first 8 alternates; the report carries all of them.
  const alternates = scanResult?.hreflang?.entries || [];
  if (alternates.length > 8) {
    lines.push(`All ${alternates.length} hreflang declarations`);
    alternates.forEach(({ code, url }) => {
      lines.push(`${code || "(empty hreflang)"}: ${url || "(missing URL)"}`);
    });
    lines.push("");
  }
  lines.push(
    technicalResult
      ? "Technical pass: anonymous remote requests with temporary exact-origin access."
      : "Rendered DOM only: run the technical pass to check headers and remote availability."
  );
  if (scanResult?.links.externalUrls.length) {
    lines.push(
      externalResult
        ? "External pass: outbound links checked with temporary exact-origin access."
        : "External pass: not run."
    );
  }
  return lines.join("\n");
}

async function revealElement(locator) {
  if (!Number.isInteger(activeTabId)) return;
  try {
    const [{ result: found }] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: ({ type, index }) => {
        const collection =
          type === "image"
            ? [...document.images]
            : [...document.querySelectorAll("a")];
        const element = collection[index];
        if (!element) return false;

        const reduceMotion = matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        element.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "center"
        });

        const storageKey = "pageSignalsHighlightOriginal";
        if (!element.dataset[storageKey]) {
          element.dataset[storageKey] = JSON.stringify({
            outline: element.style.outline,
            outlineOffset: element.style.outlineOffset,
            borderRadius: element.style.borderRadius,
            transition: element.style.transition
          });
        }
        const token = `${Date.now()}-${Math.random()}`;
        element.dataset.pageSignalsHighlightToken = token;
        element.style.transition =
          "outline-color 250ms ease, outline-offset 250ms ease";
        element.style.outline = "3px solid #5d7ff5";
        element.style.outlineOffset = "7px";
        element.style.borderRadius = "4px";
        window.setTimeout(() => {
          if (element.dataset.pageSignalsHighlightToken !== token) return;
          const previous = JSON.parse(element.dataset[storageKey]);
          Object.assign(element.style, previous);
          delete element.dataset[storageKey];
          delete element.dataset.pageSignalsHighlightToken;
        }, 1400);
        return true;
      },
      args: [locator]
    });
    showToast(
      found
        ? "Element highlighted on the page"
        : "That element is no longer on the page"
    );
  } catch {
    showToast("Could not reveal that element");
  }
}

function setAuditButtonsDisabled(disabled) {
  runTechnicalButton.disabled = disabled || !scanResult;
  runExternalButton.disabled =
    disabled ||
    !scanResult ||
    !scanResult.links.externalUrls.length;
}

function setAuditRunning(
  bar,
  verdictElement,
  statusElement,
  summaryButton,
  verdict,
  status
) {
  bar.dataset.state = "running";
  verdictElement.textContent = verdict;
  statusElement.textContent = status;
  summaryButton.disabled = true;
  setAuditButtonsDisabled(true);
}

function jumpToAuditResults(key) {
  if (
    (key === "technical" && !technicalResult) ||
    (key === "external" &&
      (!scanResult || !scanResult.links.externalUrls.length))
  ) {
    return;
  }
  if (currentFilter !== "all") {
    currentFilter = "all";
    document.querySelectorAll(".filters button").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.filter === "all")
      );
    });
    render();
  }
  window.requestAnimationFrame(() => {
    const group = document.getElementById(`group-${key}`);
    if (!group) return;
    const reduceMotion = matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    group.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start"
    });
    group.focus({ preventScroll: true });
  });
}

function resetAuditUi() {
  technicalRunToken += 1;
  externalRunToken += 1;
  technicalResult = null;
  externalResult = null;
  technicalBar.dataset.state = "idle";
  technicalVerdict.textContent = "Ready";
  technicalStatus.textContent = "Requests this page and its internal links";
  technicalSummaryButton.disabled = true;
  externalBar.dataset.state = "idle";
  externalVerdict.textContent = "Ready";
  externalStatus.textContent = "Outbound links only";
  externalSummaryButton.disabled = true;
  runTechnicalButton.textContent = "Run technical pass";
  runExternalButton.setAttribute("aria-label", "Run external link pass");
  runExternalButton.title = "Run external link pass";
  runTechnicalButton.disabled = true;
  runExternalButton.disabled = true;
}

// ---------- Borrowed site access ----------
// The background releases what a pass borrowed if this page closes before
// the pass's own `finally` runs (Chrome closes a popup on blur). Origins are
// reported before the request, cleared when released or refused.
let accessPort = null;
const borrowedOrigins = { technical: [], external: [] };

function reportBorrowed(key, origins) {
  borrowedOrigins[key] = origins;
  try {
    if (!accessPort) {
      accessPort = chrome.runtime.connect({ name: "page-signals-access" });
      accessPort.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        accessPort = null;
        // A restarted service worker forgot the record; tell it again.
        if (borrowedOrigins.technical.length || borrowedOrigins.external.length) {
          setTimeout(() => {
            reportBorrowed("technical", borrowedOrigins.technical);
            reportBorrowed("external", borrowedOrigins.external);
          }, 500);
        }
      });
    }
    accessPort.postMessage({ type: "page-signals-borrowed", key, origins });
  } catch {
    accessPort = null;
  }
}

async function releaseBorrowed(key, origins) {
  await chrome.permissions.remove({ origins }).catch(() => {});
  reportBorrowed(key, []);
}

async function runTechnicalPass() {
  if (!scanResult) return;
  const sourceResult = scanResult;
  const pattern = originPattern(sourceResult.document.url);
  if (!pattern) return;

  const runToken = ++technicalRunToken;
  setAuditRunning(
    technicalBar,
    technicalVerdict,
    technicalStatus,
    technicalSummaryButton,
    "Starting",
    "Requesting site access…"
  );

  // The permission request must be invoked in the button's user-gesture stack;
  // reporting the origin first is synchronous and keeps it there.
  reportBorrowed("technical", [pattern]);
  const permissionRequest = chrome.permissions.request({
    origins: [pattern]
  });
  const granted = await permissionRequest.catch(() => false);
  if (granted && (runToken !== technicalRunToken || scanResult !== sourceResult)) {
    // The page was rescanned while the prompt was open: this run is stale.
    await releaseBorrowed("technical", [pattern]);
    return;
  }
  if (!granted) {
    reportBorrowed("technical", []);
    if (runToken === technicalRunToken) {
      if (technicalResult) {
        updateTechnicalVerdict(technicalResult);
      } else {
        technicalBar.dataset.state = "idle";
        technicalVerdict.textContent = "Not run";
        technicalStatus.textContent = "Site access was not granted";
      }
      showToast("Site access was not granted");
      setAuditButtonsDisabled(false);
    }
    return;
  }

  setAuditRunning(
    technicalBar,
    technicalVerdict,
    technicalStatus,
    technicalSummaryButton,
    "Checking",
    "Headers and internal links…"
  );
  let completedMessage = "";
  try {
    const nextTechnicalResult = await runSiteTechnicalScan(sourceResult);
    if (
      runToken !== technicalRunToken ||
      scanResult !== sourceResult
    ) {
      return;
    }
    technicalResult = nextTechnicalResult;
    signalGroups = buildSignalGroups(
      scanResult,
      technicalResult,
      externalResult
    );
    updateSummary();
    render();
    runTechnicalButton.textContent = "Run technical pass again";
    completedMessage = `${
      technicalResult.internal.checked
    } internal link${
      technicalResult.internal.checked === 1 ? "" : "s"
    } checked`;
    technicalStatus.textContent = `${completedMessage} · releasing access…`;
  } catch {
    if (runToken === technicalRunToken) {
      technicalBar.dataset.state = "issue";
      technicalVerdict.textContent = "Failed";
      technicalStatus.textContent = "Technical pass failed";
      showToast("Could not complete the technical pass");
    }
  } finally {
    await releaseBorrowed("technical", [pattern]);
    if (runToken === technicalRunToken) {
      if (completedMessage) {
        updateTechnicalVerdict(technicalResult);
      }
      setAuditButtonsDisabled(false);
    }
  }
}

async function runExternalPass() {
  if (!scanResult) return;
  const sourceResult = scanResult;
  const candidates = externalCandidates(sourceResult.links.externalUrls);
  if (!candidates.urls.length || !candidates.origins.length) {
    return;
  }

  const runToken = ++externalRunToken;
  setAuditRunning(
    externalBar,
    externalVerdict,
    externalStatus,
    externalSummaryButton,
    "Starting",
    `Requesting ${candidates.origins.length} exact origin${
      candidates.origins.length === 1 ? "" : "s"
    }…`
  );

  // No asynchronous prerequisite may move this outside the click gesture.
  reportBorrowed("external", candidates.origins);
  const permissionRequest = chrome.permissions.request({
    origins: candidates.origins
  });
  const granted = await permissionRequest.catch(() => false);
  if (granted && (runToken !== externalRunToken || scanResult !== sourceResult)) {
    await releaseBorrowed("external", candidates.origins);
    return;
  }
  if (!granted) {
    reportBorrowed("external", []);
    if (runToken === externalRunToken) {
      updateExternalVerdict(externalResult);
      showToast("External site access was not granted");
      setAuditButtonsDisabled(false);
    }
    return;
  }

  setAuditRunning(
    externalBar,
    externalVerdict,
    externalStatus,
    externalSummaryButton,
    "Checking",
    "Testing outbound links…"
  );
  let completedMessage = "";
  try {
    const external = await runExternalTechnicalScan(
      sourceResult.links.externalUrls
    );
    if (
      runToken !== externalRunToken ||
      scanResult !== sourceResult
    ) {
      return;
    }
    externalResult = external;
    signalGroups = buildSignalGroups(
      scanResult,
      technicalResult,
      externalResult
    );
    updateSummary();
    render();
    completedMessage = `${external.checked} external link${
      external.checked === 1 ? "" : "s"
    } checked`;
    externalStatus.textContent = `${completedMessage} · releasing access…`;
  } catch {
    if (runToken === externalRunToken) {
      externalBar.dataset.state = "issue";
      externalVerdict.textContent = "Failed";
      externalStatus.textContent = "External pass failed";
      showToast("Could not check external links");
    }
  } finally {
    await releaseBorrowed("external", candidates.origins);
    if (runToken === externalRunToken) {
      if (completedMessage) updateExternalVerdict(externalResult);
      setAuditButtonsDisabled(false);
    }
  }
}

async function scan() {
  // Scans can overlap (a refresh during a tab switch). Only the newest may
  // write to the panel; an older, slower one for the previous tab is dropped.
  const run = ++scanRun;
  window.clearTimeout(scanTimer);
  resetAuditUi();
  setStatus("scanning", "Scanning");
  resetScore("Scanning");
  signalCount.textContent = "—";
  issueCount.textContent = "—";
  copyReportButton.disabled = true;
  groupsRoot.replaceChildren(
    emptyState(
      "Reading this page",
      "Checking its rendered search signals…"
    )
  );

  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = null;
  }
  if (run !== scanRun) return;
  activeTabId = tab?.id;
  pageHost.textContent = hostFromUrl(tab?.url || "");

  const restricted =
    !tab ||
    /^(chrome|edge|about|chrome-extension|view-source):/.test(tab.url || "") ||
    /^https:\/\/chromewebstore\.google\.com\//.test(tab.url || "");

  if (restricted) {
    scanResult = null;
    signalGroups = [];
    resetScore("Unavailable");
    signalCount.textContent = "0";
    issueCount.textContent = "0";
    setStatus("empty", "Unavailable");
    groupsRoot.replaceChildren(
      emptyState(
        "Can't inspect this page",
        "Chrome protects browser pages and the Chrome Web Store."
      )
    );
    technicalStatus.textContent = "Unavailable on protected pages";
    technicalVerdict.textContent = "Unavailable";
    externalStatus.textContent = "Unavailable on protected pages";
    externalVerdict.textContent = "Unavailable";
    return;
  }

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanRenderedPage
    });
    if (run !== scanRun) return;
    scanResult = result;
    signalGroups = buildSignalGroups(result, null, null);
    pageHost.textContent = result.document.host || hostFromUrl(result.document.url);
    copyReportButton.disabled = false;
    setAuditButtonsDisabled(false);
    updateExternalVerdict(null);
    updateSummary();
    render();
  } catch {
    if (run !== scanRun) return;
    scanResult = null;
    signalGroups = [];
    resetScore("Scan failed");
    signalCount.textContent = "0";
    issueCount.textContent = "0";
    // No URL means Chrome has not given this tab to Page Signals: activeTab
    // covers only the tab the toolbar icon was clicked on, not later tab
    // switches with the side panel open.
    const needsAccess = !tab.url;
    setStatus("issue", needsAccess ? "Needs access" : "Scan failed");
    groupsRoot.replaceChildren(
      needsAccess
        ? emptyState(
            "Click Page Signals to inspect this tab",
            "Chrome shares a tab with the extension only after you click its toolbar icon on that tab."
          )
        : emptyState(
            "Page scan failed",
            "Reload the website, then open Page Signals again."
          )
    );
    technicalStatus.textContent = needsAccess
      ? "Click the toolbar icon on this tab first"
      : "Reload the page before running";
    technicalBar.dataset.state = "issue";
    technicalVerdict.textContent = "Scan failed";
    externalStatus.textContent = technicalStatus.textContent;
    externalBar.dataset.state = "issue";
    externalVerdict.textContent = "Scan failed";
  }
}

function scheduleScan() {
  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(scan, 160);
}

document.getElementById("refresh").addEventListener("click", scan);
runTechnicalButton.addEventListener("click", runTechnicalPass);
runExternalButton.addEventListener("click", runExternalPass);
technicalSummaryButton.addEventListener("click", () =>
  jumpToAuditResults("technical")
);
externalSummaryButton.addEventListener("click", () =>
  jumpToAuditResults("external")
);

copyReportButton.addEventListener("click", () => {
  if (scanResult) copyText(reportText(), "Page signals report copied");
});

document.querySelector(".filters").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) return;
  currentFilter = button.dataset.filter;
  document.querySelectorAll(".filters button").forEach((candidate) => {
    candidate.setAttribute("aria-pressed", String(candidate === button));
  });
  render();
});

scoreDetails.addEventListener("click", (event) => {
  if (!scoreResult) event.preventDefault();
});

document.addEventListener("click", (event) => {
  if (scoreDetails.open && !scoreDetails.contains(event.target)) {
    scoreDetails.open = false;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && scoreDetails.open) {
    scoreDetails.open = false;
    scoreSummary.focus();
  }
});

groupsRoot.addEventListener("click", (event) => {
  const row = event.target.closest("button[data-signal-id]");
  if (!row) return;
  const item = actionItems.get(row.dataset.signalId);
  if (!item?.action) return;

  if (item.action.type === "copy") {
    copyText(item.action.value, `${item.label} copied`);
  } else if (item.action.type === "reveal") {
    revealElement(item.action.locator);
  }
});

// The background worker reports every tab that switches in or finishes
// loading, in every window. Only the tab this panel shows may trigger a
// rescan; a background tab finishing its load must not wipe finished
// Technical or External results.
async function onPageChanged(tabId) {
  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    return;
  }
  if (tab && tab.id === tabId) scheduleScan();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "sidepanel-action-invoked") {
    // The toolbar icon was clicked with this panel open: that click is what
    // gives Page Signals access to the tab, so read it again.
    scheduleScan();
  } else if (message?.type === "page-signals-page-changed") {
    onPageChanged(message.tabId);
  }
});

scan();
