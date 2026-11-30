const {
  rating,
  issues,
  orderedCategories,
  sessionTime,
  orderPair,
  formsOf,
  formKeys,
  combinedForm,
  sourcesOf,
  diffForm,
  diffExtra,
  signed,
  metricDelta,
  valueDelta,
  headline,
  FORM_ORDER,
  FORM_LABEL
} = PacenoteCompare;
const { listSessions, getSessions, siteOf, pageOf, pathOf } = PacenoteStore;
const tool = PacenoteSources.get;

const root = document.getElementById("report");
const authorInput = document.getElementById("author");
const AUTHOR_KEY = "reportAuthor";
const WATERFALL_KEY = "reportWaterfalls";
const waterfallToggle = document.getElementById("show-waterfalls");
// Per category, so accessibility and best practices never drown under performance.
const ISSUE_LIMIT = 8;
const CATEGORY_TITLE = {
  performance: "Performance",
  accessibility: "Accessibility",
  "best-practices": "Best Practices",
  seo: "SEO"
};

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && key !== "role") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

function svg(markup, className) {
  const wrap = document.createElement("span");
  wrap.className = className || "";
  wrap.innerHTML = markup;
  return wrap;
}

// Request URLs come from an imported file; never let them become markup.
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function formatDay(time) {
  return new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function formatShort(time) {
  return new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

// Lighthouse-style score ring. Numbers only: no external fonts or images.
function gauge(score, label, size = 64) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const value = Number.isFinite(score) ? score : 0;
  return el(
    "figure",
    { className: "gauge", dataset: { rating: rating(score) } },
    svg(
      `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
        <circle cx="32" cy="32" r="${r}" class="gauge-track" />
        <circle cx="32" cy="32" r="${r}" class="gauge-arc"
          stroke-dasharray="${(c * value) / 100} ${c}" transform="rotate(-90 32 32)" />
        <text x="32" y="37" text-anchor="middle">${Number.isFinite(score) ? score : "–"}</text>
      </svg>`,
      "gauge-ring"
    ),
    el("figcaption", {}, label)
  );
}

function scoreCell(score) {
  return el("td", { className: "score-cell", dataset: { rating: rating(score) } }, el("span", {}, Number.isFinite(score) ? String(score) : "–"));
}

function deltaCell(delta) {
  const trend = !Number.isFinite(delta) || delta === 0 ? "same" : delta > 0 ? "better" : "worse";
  return el("td", {}, el("span", { className: "delta", dataset: { trend } }, signed(delta)));
}

function editable(tag, text, className) {
  return el(tag, { className: `editable ${className || ""}`.trim(), contentEditable: "true" }, text);
}

function categoryTitle(form, key) {
  return form?.categories?.[key]?.title || CATEGORY_TITLE[key] || key;
}

function hasPsi(session, form) {
  return Boolean(session?.forms?.[form]);
}

function toolNames(runs) {
  const used = [...new Set(runs.flatMap(sourcesOf))];
  return used.map((id) => {
    if (id === "psi") {
      const version = runs.map((run) => run.lighthouseVersion).filter(Boolean).pop();
      return `Lighthouse ${version || ""} via PageSpeed Insights`.replace("  ", " ");
    }
    const browsers = runs.flatMap((run) => Object.values(run.sources?.[id] || {}).map((snap) => snap.browser)).filter(Boolean);
    return browsers.length ? `${tool(id).label} (${[...new Set(browsers)].join(", ")})` : tool(id).label;
  });
}

// ---------- Blocks ----------

function cover(site, runs, mode) {
  const first = runs[0];
  const last = runs[runs.length - 1];
  const dates = mode === "compare"
    ? `${formatDay(sessionTime(first))} → ${formatDay(sessionTime(last))}`
    : formatDay(sessionTime(last));
  const author = authorInput.value.trim();
  const tools = toolNames(runs);
  return el(
    "header",
    { className: "cover" },
    el("p", { className: "eyebrow" }, mode === "compare" ? "Performance progress report" : "Performance audit"),
    editable("h1", site),
    el("p", { className: "tested-url" }, last.testedUrl),
    el(
      "dl",
      { className: "meta" },
      el("div", {}, el("dt", {}, mode === "compare" ? "Period" : "Tested"), el("dd", {}, dates)),
      mode === "compare" ? el("div", {}, el("dt", {}, "Compared"), el("dd", {}, `${first.label || "Earlier run"} → ${last.label || "Latest run"}`)) : null,
      el("div", {}, el("dt", {}, tools.length > 1 ? "Tools" : "Tool"), el("dd", {}, tools.join(" · "))),
      el("div", { className: "author-meta", hidden: !author }, el("dt", {}, "Prepared by"), el("dd", { id: "author-out" }, author))
    )
  );
}

function extraSentence(formKey, was, now) {
  const lines = [];
  for (const [id, snap] of Object.entries(now.extras)) {
    const m = snap.metrics;
    const before = was?.extras?.[id];
    if (before?.metrics?.LCP && m.LCP) {
      const moves = diffExtra(before, snap)
        .filter((metric) => metric.key === "LCP" || metric.key === "TBT")
        .filter((metric) => metric.trend !== "n/a")
        .map((metric) => metric.trend === "same"
          ? `${metric.title} held at ${metric.after.display}`
          : `${metric.title} went from ${metric.before.display} to ${metric.after.display}`);
      lines.push(`${tool(id).label} (${FORM_LABEL[formKey].toLowerCase()}, real Chrome): ${moves.join(", ")}.`);
    } else if (m.LCP) {
      const weight = m.BYTES && m.REQ ? `, and the page loaded ${m.BYTES.display} over ${m.REQ.display} requests` : "";
      lines.push(`In a real Chrome load (${tool(id).label}, ${FORM_LABEL[formKey].toLowerCase()}), Largest Contentful Paint was ${m.LCP.display} and Total Blocking Time ${m.TBT?.display || "–"}${weight}.`);
    }
  }
  const confirmed = issues(now).filter((audit) => audit.confirmedBy?.length).length;
  if (confirmed) {
    lines.push(`${confirmed} issue${confirmed === 1 ? " was" : "s were"} flagged by both PageSpeed Insights and ${Object.keys(now.extras).map((id) => tool(id).label).join(" and ")}.`);
  }
  return lines;
}

function summaryBlock(before, after, forms) {
  const lines = forms.flatMap((form) => {
    const now = combinedForm(after, form);
    const was = before ? combinedForm(before, form) : null;
    const out = [];
    if (hasPsi(after, form) && (!before || hasPsi(before, form))) {
      if (!before) {
        const found = issues(now);
        const perf = after.forms[form].categories.performance?.score;
        const scope = now.tools.length > 1 ? "by the tools combined" : "across all categories";
        out.push(`${FORM_LABEL[form]} performance scores ${perf ?? "–"}/100 in PageSpeed Insights, with ${found.length} issue${found.length === 1 ? "" : "s"} flagged ${scope}.`);
      } else {
        out.push(headline(form, diffForm(was, now)));
      }
    } else if (before) {
      const diff = diffForm(was, now);
      out.push(`${FORM_LABEL[form]}: ${diff.fixed.length} issue${diff.fixed.length === 1 ? "" : "s"} fixed, ${diff.regressed.length} new, ${diff.remaining.length} still open.`);
    }
    return [...out, fieldSentence(form, before, after), ...extraSentence(form, was, now)].filter(Boolean);
  });
  return el(
    "section",
    { className: "summary" },
    el("h2", {}, "Summary"),
    lines.map((line) => editable("p", line)),
    editable("p", before ? "Next steps: see “Still to improve” below, ordered by expected impact." : "The sections below list what is holding the page back, ordered by expected impact.", "muted")
  );
}

function scoreOverview(before, after, allForms) {
  const forms = allForms.filter((form) => hasPsi(after, form) && (!before || hasPsi(before, form)));
  if (!forms.length) return null;
  const categories = orderedCategories(after.forms[forms[0]]);
  if (!before) {
    return el(
      "section",
      { className: "overview" },
      el("h2", {}, "PageSpeed Insights scores"),
      forms.map((form) =>
        el(
          "div",
          { className: "gauge-row" },
          el("h3", {}, FORM_LABEL[form]),
          el("div", { className: "gauges" }, orderedCategories(after.forms[form]).map((key) =>
            gauge(after.forms[form].categories[key].score, categoryTitle(after.forms[form], key))
          ))
        )
      )
    );
  }

  const head = el(
    "thead",
    {},
    el("tr", {}, el("th", { rowSpan: 2 }, "Category"), forms.map((form) => el("th", { colSpan: 3, className: "group" }, FORM_LABEL[form]))),
    el("tr", {}, forms.map(() => [el("th", {}, "Before"), el("th", {}, "After"), el("th", {}, "Change")]))
  );
  const body = el(
    "tbody",
    {},
    categories.map((key) =>
      el(
        "tr",
        {},
        el("th", { scope: "row" }, categoryTitle(after.forms[forms[0]], key)),
        forms.map((form) => {
          const was = before.forms[form].categories[key]?.score;
          const now = after.forms[form].categories[key]?.score;
          return [scoreCell(was), scoreCell(now), deltaCell(Number.isFinite(was) && Number.isFinite(now) ? now - was : null)];
        })
      )
    )
  );
  return el(
    "section",
    { className: "overview" },
    el("h2", {}, "PageSpeed Insights scores before and after"),
    el("div", { className: "gauge-row compact" }, forms.map((form) =>
      el("div", { className: "gauge-pair" },
        el("h3", {}, `${FORM_LABEL[form]} performance`),
        el("div", { className: "gauges" },
          gauge(before.forms[form].categories.performance?.score, before.label || "Before"),
          el("span", { className: "arrow", "aria-hidden": "true" }, "→"),
          gauge(after.forms[form].categories.performance?.score, after.label || "After")
        )
      )
    )),
    el("table", { className: "score-table" }, head, body)
  );
}

function metricCell(metric) {
  return el("td", { className: "metric-cell", dataset: { rating: rating(metric?.score) } }, el("i", { "aria-hidden": "true" }), metric?.display || "–");
}

function changeCell(text, trend) {
  return el("td", {}, el("span", { className: "delta", dataset: { trend } }, text));
}

function valueTable(rows, compare) {
  return el(
    "table",
    { className: "metric-table" },
    el("thead", {}, el("tr", {}, el("th", {}, "Metric"), compare ? [el("th", {}, "Before"), el("th", {}, "After"), el("th", {}, "Change")] : el("th", {}, "Result"))),
    el("tbody", {}, rows)
  );
}

function labMetrics(was, now) {
  if (!Object.keys(now.metrics).length) return null;
  const compare = was && Object.keys(was.metrics).length;
  const rows = compare
    ? diffForm(was, now).metrics.map((metric) => el("tr", {},
      el("th", { scope: "row" }, `${metric.title} (${metric.acronym})`),
      metricCell(metric.before), metricCell(metric.after), changeCell(metricDelta(metric), metric.trend)))
    : Object.entries(now.metrics).map(([acronym, metric]) => el("tr", {},
      el("th", { scope: "row" }, `${metric.title} (${acronym})`), metricCell(metric)));
  return [el("h3", {}, "Lab metrics · PageSpeed Insights"), valueTable(rows, compare)];
}

function extraMetrics(was, now) {
  return Object.entries(now.extras).map(([id, snap]) => {
    const before = was?.extras?.[id];
    const rows = before
      ? diffExtra(before, snap).map((metric) => el("tr", {},
        el("th", { scope: "row" }, metric.title),
        metricCell(metric.before), metricCell(metric.after), changeCell(valueDelta(metric), metric.trend)))
      : Object.values(snap.metrics).map((metric) => el("tr", {}, el("th", { scope: "row" }, metric.title), metricCell(metric)));
    return [el("h3", {}, `${tool(id).timingsTitle || "Timings"} · ${tool(id).label}`), valueTable(rows, Boolean(before))];
  });
}

// ---------- Real visitors (Chrome UX Report) ----------

function percent(value) {
  return `${Math.round(value * 100)}%`;
}

function distribution(metric) {
  const d = metric.distribution;
  if (!d) return el("td", {});
  const label = `${percent(d.good)} good, ${percent(d.average)} needs improvement, ${percent(d.poor)} poor`;
  return el("td", { className: "dist-cell" },
    el("span", { className: "dist", role: "img", "aria-label": label, title: label },
      el("i", { className: "dist-good", style: `width:${d.good * 100}%` }),
      el("i", { className: "dist-average", style: `width:${d.average * 100}%` }),
      el("i", { className: "dist-poor", style: `width:${d.poor * 100}%` })
    ),
    el("small", {}, `${percent(d.good)} good`)
  );
}

function fieldBlock(wasField, nowField, fetchedAt) {
  const title = el("h3", {}, "What real visitors experience · Chrome UX Report");
  if (!nowField) {
    return fetchedAt
      ? [title, el("p", { className: "muted" }, "Google doesn't have enough Chrome visitors to this page or site to report real-user data yet.")]
      : null;
  }
  const verdict = PacenoteField.assessment(nowField);
  const rows = wasField
    ? diffExtra(wasField, nowField).map((metric) => el("tr", {},
      el("th", { scope: "row" }, `${metric.title} (${metric.key})`),
      metricCell(metric.before), metricCell(metric.after), changeCell(valueDelta(metric), metric.trend)))
    : Object.entries(nowField.metrics).map(([key, metric]) => el("tr", {},
      el("th", { scope: "row" }, `${metric.title} (${key})`), metricCell(metric), distribution(metric)));
  const head = wasField
    ? el("tr", {}, el("th", {}, "Metric"), el("th", {}, "Before"), el("th", {}, "After"), el("th", {}, "Change"))
    : el("tr", {}, el("th", {}, "Metric"), el("th", {}, "75% of visitors"), el("th", {}, "Spread"));
  const where = nowField.scope === "page" ? "this page" : "the whole site (this page alone has too few visitors)";
  return [
    title,
    verdict ? el("p", { className: `verdict verdict-${verdict}` }, verdict === "passed" ? "Core Web Vitals: passed" : "Core Web Vitals: not passed") : null,
    el("table", { className: "metric-table field-table" }, el("thead", {}, head), el("tbody", {}, rows)),
    el("p", { className: "muted field-note" }, `Chrome users on ${where}, ${nowField.period.first} to ${nowField.period.last}. Each value is what 75% of visits were at or better than.`)
  ];
}

function fieldSentence(formKey, before, after) {
  const now = after.field?.[formKey];
  if (!now) return null;
  const was = before?.field?.[formKey];
  const pick = (field, key) => field?.metrics?.[key]?.display;
  if (was?.metrics?.LCP && now.metrics.LCP) {
    return `Real ${FORM_LABEL[formKey].toLowerCase()} visitors: Largest Contentful Paint went from ${pick(was, "LCP")} to ${pick(now, "LCP")} (Chrome UX Report, 75th percentile over 28 days, so recent fixes show up gradually).`;
  }
  const verdict = PacenoteField.assessment(now);
  const parts = ["LCP", "INP", "CLS"].filter((key) => now.metrics[key]).map((key) => `${key} ${pick(now, key)}`);
  return `Real ${FORM_LABEL[formKey].toLowerCase()} visitors${verdict ? ` ${verdict === "passed" ? "pass" : "don't pass"} Core Web Vitals` : ""}${parts.length ? ` (${parts.join(", ")})` : ""}.`;
}

function sourceText(audit) {
  const names = [tool(audit.source || "psi").label, ...(audit.confirmedBy || []).map((entry) => tool(entry.tool).label)];
  return names.join(" + ");
}

function issueCard(audit, form, extra) {
  const items = (audit.items || []).slice(0, 3);
  return el(
    "li",
    { className: "issue", dataset: { source: audit.confirmedBy?.length ? "both" : audit.source || "psi" } },
    el(
      "div",
      { className: "issue-head" },
      el("b", {}, audit.title),
      audit.display ? el("span", { className: "savings" }, audit.display) : null
    ),
    el("p", { className: "issue-meta" }, categoryTitle(form, audit.category), " · ", el("span", { className: "source-tag" }, sourceText(audit)), extra ? ` · ${extra}` : ""),
    audit.description ? el("p", { className: "issue-desc" }, audit.description) : null,
    (audit.confirmedBy || []).map((entry) =>
      el("p", { className: "confirmed" }, `${tool(entry.tool).label} saw it too: ${entry.title.toLowerCase()}${entry.display ? ` (${entry.display})` : ""}.`)
    ),
    items.length
      ? el("ul", { className: "items" }, items.map((item) => el("li", {}, item)), audit.count > items.length ? el("li", { className: "more" }, `+ ${audit.count - items.length} more`) : null)
      : null
  );
}

function fixedRow(audit, form) {
  return el(
    "li",
    { className: "fixed" },
    el("span", { className: "check", "aria-hidden": "true" }, "✓"),
    el("div", {},
      el("b", {}, audit.title),
      el("p", { className: "issue-meta" }, categoryTitle(form, audit.category), " · ", sourceText(audit), audit.display ? ` · was ${audit.display}` : "", audit.resolvedAs === "no longer flagged" ? " · no longer flagged" : "")
    )
  );
}

function limited(list, render) {
  const shown = list.slice(0, ISSUE_LIMIT);
  const rest = list.length - shown.length;
  return [
    el("ul", { className: "issues" }, shown.map(render)),
    rest > 0 ? el("p", { className: "muted more-note" }, `${rest} smaller item${rest === 1 ? "" : "s"} not shown.`) : null
  ];
}

// One block per category (performance, accessibility, best practices, SEO…),
// in the order PacenoteCompare sorts them.
function byCategory(list, form, render) {
  const groups = new Map();
  for (const audit of list) {
    if (!groups.has(audit.category)) groups.set(audit.category, []);
    groups.get(audit.category).push(audit);
  }
  if (groups.size < 2) return limited(list, render);
  return [...groups].map(([key, items]) =>
    el("div", { className: "issue-category" },
      el("h4", {}, `${categoryTitle(form, key)} (${items.length})`),
      limited(items, render)
    )
  );
}

function formSection(formKey, was, now, before, after) {
  const blocks = [el("h2", {}, `${FORM_LABEL[formKey]} results`)];
  blocks.push(
    fieldBlock(before?.field?.[formKey], after.field?.[formKey], after.field?.fetchedAt),
    labMetrics(was, now),
    extraMetrics(was, now)
  );

  if (was) {
    const diff = diffForm(was, now);
    blocks.push(
      el("h3", { className: "tone-good" }, `What we fixed (${diff.fixed.length})`),
      diff.fixed.length
        ? el("ul", { className: "fixed-list" }, diff.fixed.map((audit) => fixedRow(audit, now)))
        : el("p", { className: "muted" }, "No issues moved from failing to passing between these runs.")
    );
    if (diff.noLongerReported.length) {
      // Not counted as fixed: Lighthouse did not report these at all.
      const why = diff.versionChanged
        ? `the Lighthouse version changed (${was.lighthouseVersion} → ${now.lighthouseVersion})`
        : "they are missing from the later run";
      blocks.push(
        el("h3", {}, `No longer reported (${diff.noLongerReported.length})`),
        el("p", { className: "muted" },
          `These were failing in the earlier run but do not appear in the later one, so they are not counted as fixed: ${why}. `,
          diff.noLongerReported.map((audit) => audit.title).join(" · "))
      );
    }
    if (diff.regressed.length) {
      blocks.push(
        el("h3", { className: "tone-poor" }, `New issues (${diff.regressed.length})`),
        byCategory(diff.regressed, now, (audit) => issueCard(audit, now, audit.wasPassing ? "was passing" : "new check"))
      );
    }
    blocks.push(
      el("h3", { className: "tone-average" }, `Still to improve (${diff.remaining.length})`),
      diff.remaining.length
        ? byCategory(diff.remaining, now, (audit) => issueCard(audit, now, audit.before.display && audit.before.display !== audit.display ? `was ${audit.before.display}` : ""))
        : el("p", { className: "muted" }, "Nothing left open from the earlier run.")
    );
  } else {
    const found = issues(now);
    blocks.push(
      el("h3", { className: "tone-poor" }, `What’s going wrong (${found.length})`),
      found.length ? byCategory(found, now, (audit) => issueCard(audit, now)) : el("p", { className: "muted" }, "No failing checks.")
    );
  }

  return el("section", { className: "form-section" }, blocks);
}

// ---------- Waterfall ----------

const WF = { width: 680, label: 200, right: 8, row: 13, axis: 18, chunk: 36 };
const PHASES = [
  ["dns", "DNS"],
  ["connect", "Connect"],
  ["ssl", "TLS"],
  ["wait", "Waiting (TTFB)"],
  ["download", "Download"]
];
const KINDS = [
  ["html", "HTML"],
  ["js", "JavaScript"],
  ["css", "CSS"],
  ["image", "Image"],
  ["font", "Font"],
  ["media", "Media"],
  ["other", "Other"]
];
const EVENTS = [
  ["render", "Start render"],
  ["fcp", "First Contentful Paint"],
  ["lcp", "Largest Contentful Paint"],
  ["dcl", "DOM content loaded"],
  ["load", "Page load"]
];

function niceStep(span) {
  return [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((step) => span / step <= 10) || 50000;
}

function pathLabel(request) {
  try {
    const url = new URL(request.url);
    return `${url.host}${url.pathname}${url.search ? "?…" : ""}`;
  } catch {
    return request.url;
  }
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function hostOf(request) {
  if (request.host) return request.host;
  try {
    return new URL(request.url).host;
  } catch {
    return "";
  }
}

function waterfallChunk(requests, offset, events, scale, end) {
  const { width, label, row, axis } = WF;
  const height = axis + requests.length * row + 4;
  const x = (ms) => label + ms * scale;
  const step = niceStep(end);
  let markup = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Requests ${offset + 1} to ${offset + requests.length}, by start time">`;

  for (let t = 0; t <= end + 0.5; t += step) {
    markup += `<line class="wf-grid" x1="${x(t)}" x2="${x(t)}" y1="${axis - 4}" y2="${height}" />`;
    markup += `<text class="wf-axis" x="${x(t)}" y="${axis - 7}" text-anchor="middle">${t >= 1000 ? `${(t / 1000).toFixed(t % 1000 ? 1 : 0)} s` : `${t} ms`}</text>`;
  }

  requests.forEach((request, index) => {
    const y = axis + index * row;
    // Lighthouse reports failed or blocked requests with status -1.
    const status = request.code >= 400 || request.code < 0 ? "error" : request.code >= 300 && request.code !== 304 ? "redirect" : "";
    const tip = [
      `#${request.n} ${request.url}`,
      `${request.code > 0 ? request.code : "failed"} · ${PacenoteWpt.formatBytes(request.bytes || 0)} · ${request.start}–${request.end} ms`,
      Number.isFinite(request.queued) ? `found at ${request.queued} ms` : "",
      request.blocking === "blocking" ? "render-blocking" : request.blocking === "potential" ? "potentially render-blocking" : ""
    ].filter(Boolean).join("\n");
    markup += `<g class="wf-row k-${esc(request.kind)}${status ? ` s-${status}` : ""}${index % 2 ? " odd" : ""}"><title>${esc(tip)}</title>`;
    markup += `<rect class="wf-bg" x="0" y="${y}" width="${width}" height="${row}" />`;
    const marker = request.blocking === "blocking" ? "⊘ " : "";
    markup += `<text class="wf-label${request.blocking === "blocking" ? " blocking" : ""}" x="4" y="${y + row - 3.5}">${esc(`${request.n}. ${marker}${clip(pathLabel(request), 40)}`)}</text>`;

    if (Number.isFinite(request.queued) && request.queued < request.start) {
      markup += `<rect class="wf-queued" x="${x(request.queued)}" y="${y + 5}" width="${(request.start - request.queued) * scale}" height="${row - 10}" />`;
    }
    const phases = PHASES.filter(([key]) => request[key]);
    if (!phases.length && Number.isFinite(request.start) && request.end >= request.start) {
      markup += `<rect class="wf-download" x="${x(request.start)}" y="${y + 3}" width="${Math.max((request.end - request.start) * scale, 0.8)}" height="${row - 6}" />`;
    }
    for (const [key] of phases) {
      const [s, e] = request[key];
      markup += `<rect class="wf-${key}" x="${x(s)}" y="${y + 3}" width="${Math.max((e - s) * scale, 0.8)}" height="${row - 6}" />`;
    }
    markup += "</g>";
  });

  for (const [key] of EVENTS) {
    const at = events?.[key];
    if (!Number.isFinite(at) || at > end) continue;
    markup += `<line class="wf-event e-${key}" x1="${x(at)}" x2="${x(at)}" y1="${axis - 4}" y2="${height}" />`;
  }
  markup += "</svg>";
  return svg(markup, "wf-chunk");
}

// chart: { source, fetchTime, requests, count, events, bytes, note, phases }
function waterfall(formKey, session, chart) {
  const requests = chart.requests || [];
  if (!requests.length) return null;
  const end = Math.max(chart.events?.fullyLoaded || 0, ...requests.map((request) => request.end || 0));
  const span = Math.ceil(end / niceStep(end)) * niceStep(end);
  const scale = (WF.width - WF.label - WF.right) / span;
  const blocking = requests.filter((request) => request.blocking === "blocking").length;
  const hosts = new Set(requests.map(hostOf)).size;
  const bytes = chart.bytes ?? requests.reduce((sum, request) => sum + (request.bytes || 0), 0);
  const facts = [
    `${chart.count || requests.length} requests`,
    PacenoteWpt.formatBytes(bytes),
    `${hosts} host${hosts === 1 ? "" : "s"}`,
    blocking ? `${blocking} render-blocking` : "",
    `last request done at ${(end / 1000).toFixed(1)} s`
  ].filter(Boolean).join(" · ");

  const chunks = [];
  for (let i = 0; i < requests.length; i += WF.chunk) {
    chunks.push(waterfallChunk(requests.slice(i, i + WF.chunk), i, chart.events, scale, span));
  }

  const swatch = (className, text) => el("span", { className: "wf-key" }, el("i", { className }), text);
  return el(
    "section",
    { className: "waterfall-section" },
    el("h2", {}, `Request waterfall · ${FORM_LABEL[formKey]} · ${chart.source}`),
    el("p", { className: "wf-intro" },
      `Every request in the ${chart.source} run of ${formatDay(Date.parse(chart.fetchTime))}`,
      session.label ? ` (${session.label})` : "",
      `, ordered by start time and drawn to scale. ${facts}.`),
    chart.note ? el("p", { className: "wf-note" }, chart.note) : null,
    chart.count > requests.length ? el("p", { className: "muted" }, `The first ${requests.length} of ${chart.count} requests are shown.`) : null,
    el("div", { className: "wf-legend" },
      chart.phases ? [PHASES.slice(0, 3).map(([key, text]) => swatch(`wf-${key}`, text)), swatch("wf-wait k-other", "Waiting")] : swatch("wf-queued", "Found, waiting to be sent"),
      KINDS.map(([key, text]) => swatch(`wf-download k-${key}`, text)),
      EVENTS.map(([key, text]) => el("span", { className: "wf-key" }, el("i", { className: `wf-line e-${key}` }), text)),
      el("span", { className: "wf-key" }, el("b", { className: "blocking" }, "⊘"), "Render-blocking"),
      el("span", { className: "wf-key" }, el("i", { className: "wf-status s-redirect" }), "Redirect"),
      el("span", { className: "wf-key" }, el("i", { className: "wf-status s-error" }), "Failed")
    ),
    chunks
  );
}

function lighthouseChart(form, session) {
  const network = session.forms?.[form]?.network;
  if (!network?.requests?.length) return null;
  return {
    source: "Lighthouse",
    fetchTime: session.forms[form].fetchTime,
    requests: network.requests,
    count: network.count,
    events: network.events,
    phases: false,
    note: `Lighthouse loads the page once and then calculates the scores for a simulated ${form === "mobile" ? "slow phone on a mobile network" : "desktop connection"}. This chart and its lines show that one real load, so the times won't match the lab metrics above. Use it to see which files load, in what order, how big they are and what blocks the first render.`
  };
}

function waterfalls(after, forms) {
  return forms.flatMap((form) => [
    lighthouseChart(form, after),
    ...Object.entries(after.sources || {})
      .filter(([, byForm]) => byForm?.[form]?.requests?.length)
      .map(([id, byForm]) => {
        const snap = byForm[form];
        return {
          source: tool(id).label,
          fetchTime: snap.fetchTime,
          requests: snap.requests,
          count: snap.requestCount,
          events: snap.events,
          bytes: snap.metrics.BYTES?.value,
          phases: true
        };
      })
  ].filter(Boolean).map((chart) => waterfall(form, after, chart)));
}

// ---------- Screenshots, timeline, footnote ----------

function screenshots(before, after, forms) {
  const rows = forms.map((form) => {
    const pair = before
      ? [[before, before.label || "Before"], [after, after.label || "After"]]
      : [[after, FORM_LABEL[form]]];
    const figures = pair
      .filter(([session]) => session.forms?.[form]?.screenshot)
      .map(([session, label]) =>
        el("figure", { className: `shot shot-${form}` },
          el("img", { src: session.forms[form].screenshot, alt: `${FORM_LABEL[form]} render, ${label}` }),
          el("figcaption", {}, `${FORM_LABEL[form]} · ${label}`)
        )
      );
    return figures.length ? el("div", { className: "shots" }, figures) : null;
  }).filter(Boolean);
  if (!rows.length) return null;
  return el("section", { className: "shots-section" }, el("h2", {}, "How the page rendered"), rows);
}

// PageSpeed performance over every saved run in the period, mobile and desktop.
function trendChart(runs) {
  const w = 640;
  const h = 170;
  const pad = { l: 34, r: 72, t: 14, b: 30 };
  const x = (i) => pad.l + (runs.length === 1 ? 0 : (i * (w - pad.l - pad.r)) / (runs.length - 1));
  const y = (v) => pad.t + ((100 - v) * (h - pad.t - pad.b)) / 100;
  let markup = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Performance score per run">`;
  // 90 is Lighthouse's "good" line; 100 gets a rule but no label so they don't collide.
  for (const v of [0, 50, 90, 100]) {
    markup += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" class="grid" />`;
    if (v !== 100) markup += `<text x="${pad.l - 8}" y="${y(v) + 3}" text-anchor="end" class="axis">${v}</text>`;
  }
  runs.forEach((run, i) => {
    markup += `<text x="${x(i)}" y="${h - 10}" text-anchor="middle" class="axis">${formatShort(sessionTime(run))}</text>`;
  });
  for (const form of FORM_ORDER) {
    const points = runs
      .map((run, i) => [i, run.forms?.[form]?.categories.performance?.score])
      .filter(([, v]) => Number.isFinite(v));
    if (!points.length) continue;
    markup += `<polyline class="line line-${form}" points="${points.map(([i, v]) => `${x(i)},${y(v)}`).join(" ")}" />`;
    markup += points.map(([i, v]) => `<circle class="dot dot-${form}" cx="${x(i)}" cy="${y(v)}" r="3.5"><title>${FORM_LABEL[form]}: ${v}</title></circle>`).join("");
    const [li, lv] = points[points.length - 1];
    markup += `<text x="${x(li) + 10}" y="${y(lv) + 4}" class="label label-${form}">${FORM_LABEL[form]} ${lv}</text>`;
  }
  markup += "</svg>";
  return svg(markup, "trend");
}

function runScores(run) {
  return FORM_ORDER.flatMap((form) => {
    const perf = run.forms?.[form]?.categories.performance?.score;
    if (Number.isFinite(perf)) return [el("span", { dataset: { rating: rating(perf) } }, `${FORM_LABEL[form]} ${perf}`)];
    return Object.entries(run.sources || {})
      .filter(([, byForm]) => byForm?.[form]?.metrics?.LCP)
      .map(([id, byForm]) => {
        const lcp = byForm[form].metrics.LCP;
        return el("span", { dataset: { rating: rating(lcp.score) } }, `${FORM_LABEL[form]} LCP ${lcp.display} (${tool(id).short})`);
      });
  });
}

function timeline(runs) {
  if (runs.length < 2) return null;
  const scored = runs.filter((run) => FORM_ORDER.some((form) => Number.isFinite(run.forms?.[form]?.categories.performance?.score)));
  return el(
    "section",
    { className: "timeline-section" },
    el("h2", {}, "Timeline of changes"),
    scored.length >= 3 ? trendChart(scored) : null,
    el(
      "ol",
      { className: "timeline" },
      runs.map((run) =>
        el(
          "li",
          {},
          el("div", { className: "when" }, formatDay(sessionTime(run))),
          el("div", {},
            el("b", {}, run.label || "Untitled run"),
            el("span", { className: "run-scores" }, runScores(run)),
            run.notes ? editable("p", run.notes) : null
          )
        )
      )
    )
  );
}

function footnote(runs) {
  const used = new Set(runs.flatMap(sourcesOf));
  const lines = [];
  const hasField = runs.some((run) => FORM_ORDER.some((form) => run.field?.[form]));
  if (hasField) {
    lines.push("Real-visitor figures come from Google's Chrome UX Report: the 75th percentile of Chrome users over the 28 days before each run. Because it is a rolling 28-day window, improvements show up there gradually.");
  }
  if (used.has("psi")) {
    lines.push(`PageSpeed Insights scores are Lighthouse lab measurements on a simulated device and network. Individual runs vary by a few points, so compare trends over several runs rather than single numbers.${hasField ? "" : " Real-user (field) data is not included."}`);
  }
  for (const id of used) {
    if (id === "psi") continue;
    lines.push(`${tool(id).label} timings come from ${tool(id).about}, on the test location and connection chosen for that run. Checks marked with both tools were flagged independently by each.`);
  }
  return el("footer", { className: "footnote" }, lines.map((line) => el("p", {}, line)));
}

// ---------- Build ----------

async function build() {
  const ids = (new URLSearchParams(location.search).get("ids") || "").split(",").filter(Boolean);
  const chosen = await getSessions(ids.slice(0, 2));
  if (!chosen.length) {
    root.replaceChildren(el("p", { className: "loading" }, "These sessions are no longer in your history."));
    return;
  }

  const [before, after] = chosen.length === 2 ? orderPair(chosen[0], chosen[1]) : [null, chosen[0]];
  if (before && pageOf(before.testedUrl) !== pageOf(after.testedUrl)) {
    root.replaceChildren(el("p", { className: "loading" },
      `These two runs tested different pages (${pathOf(before.testedUrl)} and ${pathOf(after.testedUrl)}), so they cannot be compared. Tick two runs of the same page.`));
    return;
  }
  const mode = before ? "compare" : "single";
  const forms = before ? formsOf(before, after) : formKeys(after);
  if (before && !forms.length) {
    root.replaceChildren(el("p", { className: "loading" },
      "These two runs share no tool on the same device, so there is nothing to compare. Tick two runs tested with the same tool."));
    return;
  }
  const site = siteOf(after.testedUrl);

  // The timeline and its trend chart only use runs of this same page.
  const page = pageOf(after.testedUrl);
  const all = (await listSessions()).filter((run) => pageOf(run.testedUrl) === page);
  const start = before ? sessionTime(before) : sessionTime(after);
  const end = sessionTime(after);
  const runs = all.filter((run) => sessionTime(run) >= start && sessionTime(run) <= end).sort((a, b) => sessionTime(a) - sessionTime(b));

  document.title = `Performance ${mode === "compare" ? "progress" : "audit"} – ${site} – ${new Date(end).toISOString().slice(0, 10)}`;

  root.replaceChildren(...[
    cover(site, before ? [before, after] : [after], mode),
    summaryBlock(before, after, forms),
    scoreOverview(before, after, forms),
    forms.map((form) => formSection(form, before ? combinedForm(before, form) : null, combinedForm(after, form), before, after)),
    waterfalls(after, forms),
    timeline(runs),
    screenshots(before, after, forms),
    footnote(before ? [before, after] : [after])
  ].flat(Infinity).filter(Boolean));
}

// ---------- Toolbar ----------

function applyWaterfalls(show) {
  waterfallToggle.checked = show;
  document.body.classList.toggle("no-waterfalls", !show);
}

waterfallToggle.addEventListener("change", () => {
  applyWaterfalls(waterfallToggle.checked);
  chrome.storage.local.set({ [WATERFALL_KEY]: waterfallToggle.checked }).catch(() => {});
});

chrome.storage.local.get([AUTHOR_KEY, WATERFALL_KEY]).then((stored) => {
  authorInput.value = stored[AUTHOR_KEY] || "";
  applyWaterfalls(stored[WATERFALL_KEY] !== false);
  return build();
}).catch((error) => {
  root.replaceChildren(el("p", { className: "loading" }, `Couldn’t build the report: ${error.message}`));
});

authorInput.addEventListener("input", () => {
  const value = authorInput.value.trim();
  chrome.storage.local.set({ [AUTHOR_KEY]: value }).catch(() => {});
  const out = document.getElementById("author-out");
  if (out) {
    out.textContent = value;
    out.parentElement.hidden = !value;
  }
});

document.getElementById("print").addEventListener("click", () => window.print());
