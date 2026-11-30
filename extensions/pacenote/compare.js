// Pure helpers that turn two saved snapshots into "what went wrong" and
// "what improved". Shared by the side panel, the report page and the tests.
(() => {
  const CATEGORY_ORDER = [
    "performance",
    "accessibility",
    "best-practices",
    "seo",
    "agentic-browsing"
  ];
  const FORM_ORDER = ["mobile", "desktop"];
  const FORM_LABEL = { mobile: "Mobile", desktop: "Desktop" };

  function isFailing(audit) {
    return Boolean(audit) && Number.isFinite(audit.score) && audit.score < 0.9;
  }

  function rating(score) {
    if (!Number.isFinite(score)) return "none";
    const value = score > 1 ? score / 100 : score;
    if (value >= 0.9) return "good";
    if (value >= 0.5) return "average";
    return "poor";
  }

  function categoryRank(key) {
    const index = CATEGORY_ORDER.indexOf(key);
    return index === -1 ? CATEGORY_ORDER.length : index;
  }

  function byImpact(a, b) {
    return (
      categoryRank(a.category) - categoryRank(b.category) ||
      (b.savingsMs || 0) - (a.savingsMs || 0) ||
      (b.weight || 0) - (a.weight || 0) ||
      a.score - b.score ||
      a.title.localeCompare(b.title)
    );
  }

  function orderedCategories(form) {
    return Object.keys(form?.categories || {}).sort(
      (a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b)
    );
  }

  function issues(form) {
    return Object.entries(form?.audits || {})
      .filter(([, audit]) => isFailing(audit))
      .map(([id, audit]) => ({ id, ...audit }))
      .sort(byImpact);
  }

  function earliest(forms) {
    const times = forms.map((form) => Date.parse(form?.fetchTime)).filter(Number.isFinite);
    return times.length ? Math.min(...times) : null;
  }

  // When a run happened: its own PageSpeed run. An older WebPageTest export
  // merged into a run must not move the run back in time, so imported tools
  // only date a run that has no PageSpeed data at all.
  function sessionTime(session) {
    const psi = earliest(Object.values(session?.forms || {}));
    if (psi !== null) return psi;
    const tools = earliest(
      Object.values(session?.sources || {}).flatMap((forms) => Object.values(forms || {}))
    );
    return tools ?? session?.capturedAt ?? 0;
  }

  function orderPair(a, b) {
    return sessionTime(a) <= sessionTime(b) ? [a, b] : [b, a];
  }

  // ---------- Sources ----------
  // PSI lives in session.forms (the original format). Every other tool lives
  // in session.sources[tool][form] as { metrics, checks, … }, and its check
  // ids start with "<tool>:".

  function extraTools(session, form) {
    return Object.keys(session?.sources || {}).filter((tool) => session.sources[tool]?.[form]);
  }

  function toolsOf(session, form) {
    return [session?.forms?.[form] ? "psi" : null, ...extraTools(session, form)].filter(Boolean);
  }

  function sourcesOf(session) {
    return [...new Set(FORM_ORDER.flatMap((form) => toolsOf(session, form)))];
  }

  function formKeys(session) {
    return FORM_ORDER.filter((form) => toolsOf(session, form).length);
  }

  // One view of a form across tools. A check that matches a failing
  // Lighthouse audit is folded into it (confirmedBy), so one problem is listed
  // once; the rest become audits of their own.
  function combinedForm(session, form) {
    const psi = session?.forms?.[form] || null;
    const tools = extraTools(session, form);
    if (!psi && !tools.length) return null;

    const audits = {};
    for (const [id, audit] of Object.entries(psi?.audits || {})) {
      audits[id] = { ...audit, source: "psi" };
    }
    const covered = {};
    const extras = {};
    for (const tool of tools) {
      const snapshot = session.sources[tool][form];
      extras[tool] = snapshot;
      for (const found of snapshot.checks || []) {
        const match = found.lighthouse ? audits[found.lighthouse] : null;
        if (match && isFailing(match)) {
          audits[found.lighthouse] = {
            ...match,
            confirmedBy: [
              ...(match.confirmedBy || []),
              { tool, id: found.id, title: found.title, display: found.display, items: found.items }
            ]
          };
          covered[found.id] = { ...found, source: tool };
        } else {
          audits[found.id] = { ...found, source: tool };
        }
      }
    }

    const first = extras[tools[0]];
    return {
      lighthouseVersion: psi ? session.lighthouseVersion || "" : "",
      fetchTime: psi?.fetchTime || first?.fetchTime || "",
      finalUrl: psi?.finalUrl || first?.testedUrl || session.testedUrl || "",
      categories: psi?.categories || {},
      metrics: psi?.metrics || {},
      audits,
      screenshot: psi?.screenshot || "",
      runWarnings: psi?.runWarnings || [],
      tools: [psi ? "psi" : null, ...tools].filter(Boolean),
      covered,
      extras
    };
  }

  function sharedTools(a, b, form) {
    const other = toolsOf(b, form);
    return toolsOf(a, form).filter((tool) => other.includes(tool));
  }

  // Forms two sessions can be compared on: at least one tool ran on both.
  function formsOf(...sessions) {
    return FORM_ORDER.filter((form) => {
      if (!sessions.every((session) => toolsOf(session, form).length)) return false;
      return sessions.length < 2 || sessions.slice(1).every((session) => sharedTools(sessions[0], session, form).length);
    });
  }

  // Raw PSI forms (no .tools) take part in every comparison, as before.
  function toolOf(id) {
    const colon = id.indexOf(":");
    return colon > 0 ? id.slice(0, colon) : "psi";
  }

  function comparable(id, before, after) {
    const tool = toolOf(id);
    return [before, after].every((form) => !form.tools || form.tools.includes(tool));
  }

  // A check folded into a Lighthouse audit is diffed through that audit when
  // both runs have PSI; otherwise through the check itself.
  function auditOf(form, id) {
    return form.audits?.[id] || form.covered?.[id];
  }

  // A check folded into a failing Lighthouse audit is diffed through that
  // audit, so it is skipped here — but only while PSI still fails on it. When
  // one run lists the check on its own (PSI passes there, the tool still
  // flags it), the check itself is diffed so it cannot read as fixed.
  function handledByPsi(id, before, after) {
    if (!comparable("psi", before, after)) return false;
    if (!before.covered?.[id] && !after.covered?.[id]) return false;
    return !before.audits?.[id] && !after.audits?.[id];
  }

  // Lighthouse audits that another tool still flags on its own in this run.
  function stillFlagged(form) {
    return new Set(
      Object.values(form.audits || {})
        .filter((audit) => audit.source && audit.source !== "psi" && audit.lighthouse && isFailing(audit))
        .map((audit) => audit.lighthouse)
    );
  }

  function trendOf(was, now, threshold) {
    if (!Number.isFinite(was) || !Number.isFinite(now)) return { delta: null, trend: "n/a" };
    const delta = now - was;
    return { delta, trend: Math.abs(delta) < threshold ? "same" : delta < 0 ? "better" : "worse" };
  }

  function diffForm(before, after) {
    const categories = orderedCategories(after)
      .filter((key) => before.categories?.[key])
      .map((key) => {
        const was = before.categories[key].score;
        const now = after.categories[key].score;
        return {
          key,
          title: after.categories[key].title,
          before: was,
          after: now,
          delta: Number.isFinite(was) && Number.isFinite(now) ? now - was : null
        };
      });

    const metrics = Object.keys(after.metrics || {})
      .filter((acronym) => before.metrics?.[acronym])
      .map((acronym) => {
        const was = before.metrics[acronym];
        const now = after.metrics[acronym];
        // Every Lighthouse lab metric is lower-is-better. Ignore noise below
        // 1% so an unchanged CLS of 0 doesn't read as a change. A metric
        // without a number on either side has no trend.
        const threshold = Math.max(Math.abs(was.value) * 0.01 || 0, acronym === "CLS" ? 0.001 : 1);
        return {
          acronym,
          title: now.title,
          before: was,
          after: now,
          ...trendOf(was.value, now.value, threshold)
        };
      });

    const fixed = [];
    const remaining = [];
    const regressed = [];
    const noLongerReported = [];
    const versionChanged = Boolean(
      before.lighthouseVersion && after.lighthouseVersion && before.lighthouseVersion !== after.lighthouseVersion
    );
    const flaggedElsewhere = stillFlagged(after);
    const ids = new Set([
      ...Object.keys(before.audits || {}),
      ...Object.keys(after.audits || {}),
      ...Object.keys(before.covered || {}),
      ...Object.keys(after.covered || {})
    ]);
    for (const id of ids) {
      if (!comparable(id, before, after) || handledByPsi(id, before, after)) continue;
      const was = auditOf(before, id);
      const now = auditOf(after, id);
      if (isFailing(was) && !isFailing(now)) {
        if (!now && toolOf(id) === "psi") {
          // Lighthouse keeps passing audits, so an absent one was not shown
          // to pass: it was dropped, renamed or not applicable this time.
          noLongerReported.push({
            id,
            ...was,
            reason: versionChanged
              ? `Lighthouse ${before.lighthouseVersion} → ${after.lighthouseVersion}`
              : "not in the later run"
          });
        } else if (now && flaggedElsewhere.has(id)) {
          // PSI passes it but another tool still flags it; that check is
          // listed under still open instead.
        } else {
          fixed.push({ id, ...was, nowTitle: now?.title || "", resolvedAs: now ? "passing" : "no longer flagged" });
        }
      } else if (isFailing(was) && isFailing(now)) {
        remaining.push({ id, ...now, before: was });
      } else if (!isFailing(was) && isFailing(now)) {
        regressed.push({ id, ...now, wasPassing: Boolean(was) });
      }
    }

    return {
      categories,
      metrics,
      fixed: fixed.sort(byImpact),
      remaining: remaining.sort(byImpact),
      regressed: regressed.sort(byImpact),
      noLongerReported: noLongerReported.sort(byImpact),
      versionChanged
    };
  }

  function formatValue(unit, value) {
    if (!Number.isFinite(value)) return "–";
    if (unit === "ms") return formatMs(value);
    if (unit === "unitless") return value.toFixed(3);
    if (unit === "bytes") {
      const abs = Math.abs(value);
      return abs >= 1e6 ? `${(abs / 1e6).toFixed(1)} MB` : abs >= 1e3 ? `${Math.round(abs / 1e3)} KB` : `${abs} B`;
    }
    return String(Math.abs(value));
  }

  // Timings, weight and request counts from a tool snapshot: all lower-is-better.
  function diffExtra(before, after) {
    return Object.keys(after?.metrics || {})
      .filter((key) => before?.metrics?.[key])
      .map((key) => {
        const was = before.metrics[key];
        const now = after.metrics[key];
        const floor = now.unit === "unitless" ? 0.001 : now.unit === "count" ? 1 : now.unit === "bytes" ? 1024 : 1;
        const threshold = Math.max(Math.abs(was.value) * 0.01 || 0, floor);
        return {
          key,
          title: now.title,
          unit: now.unit,
          before: was,
          after: now,
          ...trendOf(was.value, now.value, threshold)
        };
      });
  }

  function valueDelta(metric) {
    if (metric.trend === "n/a") return "n/a";
    if (metric.trend === "same") return "no change";
    return `${metric.delta < 0 ? "−" : "+"}${formatValue(metric.unit, metric.delta)}`;
  }

  function signed(value) {
    if (!Number.isFinite(value) || value === 0) return "±0";
    return value > 0 ? `+${value}` : `−${Math.abs(value)}`;
  }

  function formatMs(ms) {
    if (!Number.isFinite(ms)) return "–";
    const abs = Math.abs(ms);
    return abs >= 1000 ? `${(abs / 1000).toFixed(1)} s` : `${Math.round(abs)} ms`;
  }

  function metricDelta(metric) {
    if (metric.trend === "n/a") return "n/a";
    if (metric.trend === "same") return "no change";
    const sign = metric.delta < 0 ? "−" : "+";
    if (metric.acronym === "CLS") return `${sign}${Math.abs(metric.delta).toFixed(3).replace(/0$/, "")}`;
    return `${sign}${formatMs(metric.delta)}`;
  }

  // One or two plain sentences per form factor for the report's summary.
  function headline(formKey, diff) {
    const label = FORM_LABEL[formKey] || formKey;
    const perf = diff.categories.find((category) => category.key === "performance");
    const parts = [];
    if (perf && Number.isFinite(perf.delta)) {
      if (perf.delta > 0) {
        parts.push(`${label} performance rose from ${perf.before} to ${perf.after} (${signed(perf.delta)}).`);
      } else if (perf.delta < 0) {
        parts.push(`${label} performance dropped from ${perf.before} to ${perf.after} (${signed(perf.delta)}).`);
      } else {
        parts.push(`${label} performance held at ${perf.after}.`);
      }
    }
    const lcp = diff.metrics.find((metric) => metric.acronym === "LCP");
    if (lcp && lcp.trend !== "same" && lcp.trend !== "n/a") {
      parts.push(
        `Largest Contentful Paint went from ${lcp.before.display} to ${lcp.after.display}.`
      );
    }
    const counts = [];
    if (diff.fixed.length) counts.push(`${diff.fixed.length} issue${diff.fixed.length === 1 ? "" : "s"} fixed`);
    if (diff.regressed.length) counts.push(`${diff.regressed.length} new`);
    // "Still open" is only what was already failing; new issues are counted
    // once, as new. Same definition in the panel and the PDF.
    counts.push(`${diff.remaining.length} still open`);
    parts.push(`${counts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()));
    return parts.join(" ");
  }

  const api = {
    CATEGORY_ORDER,
    FORM_ORDER,
    FORM_LABEL,
    isFailing,
    rating,
    issues,
    orderedCategories,
    sessionTime,
    orderPair,
    toolsOf,
    sourcesOf,
    formKeys,
    combinedForm,
    formsOf,
    diffForm,
    diffExtra,
    signed,
    formatMs,
    formatValue,
    metricDelta,
    valueDelta,
    headline
  };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    globalThis.PacenoteCompare = api;
  }
})();
