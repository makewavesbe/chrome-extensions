// Real-visitor data from the Chrome UX Report (CrUX) API: the 75th
// percentile of what Chrome users experienced over the last 28 days, per form
// factor. Needs a Google Cloud API key with the "Chrome UX Report API"
// enabled. Loaded by the side panel, the report and Node tests.
(() => {
  const ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryRecord";
  const FORM_FACTOR = { mobile: "PHONE", desktop: "DESKTOP" };

  // [key, CrUX metric, title, unit, good-at-most, poor-above] (web.dev thresholds).
  const METRICS = [
    ["LCP", "largest_contentful_paint", "Largest Contentful Paint", "ms", 2500, 4000],
    ["INP", "interaction_to_next_paint", "Interaction to Next Paint", "ms", 200, 500],
    ["CLS", "cumulative_layout_shift", "Cumulative Layout Shift", "unitless", 0.1, 0.25],
    ["FCP", "first_contentful_paint", "First Contentful Paint", "ms", 1800, 3000],
    ["TTFB", "experimental_time_to_first_byte", "Time to First Byte", "ms", 800, 1800]
  ];
  const CORE = ["LCP", "INP", "CLS"];

  function display(unit, value) {
    if (unit === "unitless") return value.toFixed(2);
    return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
  }

  function day(date) {
    if (!date?.year) return "";
    return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
  }

  // One CrUX record → { scope, key, period, metrics: { LCP: {…}, … } }.
  function fromRecord(record, scope) {
    const metrics = {};
    for (const [key, name, title, unit, good, poor] of METRICS) {
      const raw = record?.metrics?.[name];
      // CLS p75 comes as a string ("0.05"); the others as numbers.
      const p75 = Number(raw?.percentiles?.p75);
      if (!raw || !Number.isFinite(p75)) continue;
      const bins = (raw.histogram || []).map((bin) => Number(bin.density) || 0);
      metrics[key] = {
        title,
        unit,
        value: p75,
        display: display(unit, p75),
        // Same 0–1 scale as Lighthouse scores, so rating() applies.
        score: p75 <= good ? 1 : p75 <= poor ? 0.7 : 0.3,
        rating: p75 <= good ? "good" : p75 <= poor ? "needs improvement" : "poor",
        distribution: bins.length === 3 ? { good: bins[0], average: bins[1], poor: bins[2] } : null
      };
    }
    if (!Object.keys(metrics).length) return null;
    return {
      scope,
      key: record.key?.url || record.key?.origin || "",
      period: { first: day(record.collectionPeriod?.firstDate), last: day(record.collectionPeriod?.lastDate) },
      metrics
    };
  }

  // Core Web Vitals pass when every core metric with data is good.
  function assessment(field) {
    const core = CORE.map((key) => field?.metrics?.[key]).filter(Boolean);
    if (!core.length) return null;
    return core.every((metric) => metric.rating === "good") ? "passed" : "failed";
  }

  async function query(body, key, fetchImpl) {
    const response = await fetchImpl(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (response.status === 404) return null;
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json?.error?.message || `Chrome UX Report answered ${response.status}`);
    }
    return json.record || null;
  }

  // Page-level data when the page has enough visitors, otherwise the whole
  // site (origin). Null per form factor when Google has none.
  async function fetchField(url, key, fetchImpl = fetch) {
    const origin = new URL(url).origin;
    const result = {};
    for (const [form, formFactor] of Object.entries(FORM_FACTOR)) {
      let record = await query({ url, formFactor }, key, fetchImpl);
      let scope = "page";
      if (!record) {
        record = await query({ origin, formFactor }, key, fetchImpl);
        scope = "site";
      }
      result[form] = record ? fromRecord(record, scope) : null;
    }
    return { fetchedAt: new Date().toISOString(), ...result };
  }

  const api = { METRICS, CORE, fromRecord, assessment, fetchField };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    globalThis.PacenoteField = api;
  }
})();
