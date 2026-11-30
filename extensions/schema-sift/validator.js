/* Validate one structured-data entity against the documented ruleset. */
(function () {
  const RULES = window.SCHEMA_RULES || {};
  const ALIASES = window.SCHEMA_ALIASES || {};

  function present(v) {
    if (v === undefined || v === null) return false;
    if (typeof v === "string") return v.trim() !== "";
    if (Array.isArray(v)) return v.length > 0;
    return true;
  }

  function typesOf(item) {
    const t = item && item["@type"];
    if (!t) return [];
    return (Array.isArray(t) ? t : [t]).map(String);
  }

  function resolveRule(types) {
    for (const t of types) {
      if (RULES[t]) return { name: t, rule: RULES[t] };
      if (t in ALIASES) {
        const target = ALIASES[t];
        if (target && RULES[target]) return { name: target, rule: RULES[target] };
      }
    }
    return null;
  }

  function asArray(v) {
    return Array.isArray(v) ? v : [v];
  }

  // Validate a nested value (object or array of objects) against a sub-rule.
  function checkNested(prop, value, subRule, issues) {
    asArray(value).forEach((obj, i) => {
      if (obj === null || typeof obj !== "object") return;
      const where = Array.isArray(value) ? `${prop}[${i}]` : prop;
      (subRule.required || []).forEach((p) => {
        if (!present(obj[p])) {
          issues.push({ level: "err", prop: `${where}.${p}`, msg: `missing required property` });
        }
      });
    });
  }

  function validate(item, isTop) {
    // Valid JSON can still be null, a string or a number (e.g. a null inside
    // @graph); report it instead of throwing and blanking the whole panel.
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return {
        type: "(not an object)",
        known: false,
        deprecated: null,
        level: "err",
        issues: [{ level: "err", prop: "(entry)", msg: "entry is not a JSON object" }]
      };
    }
    const issues = [];
    const types = typesOf(item);

    if (types.length === 0) {
      issues.push({ level: "err", prop: "@type", msg: "no @type declared" });
    }
    if (isTop && !present(item["@context"])) {
      issues.push({ level: "suggest", prop: "@context", msg: "missing @context (expected schema.org)" });
    }

    const resolved = resolveRule(types);
    if (resolved) {
      const r = resolved.rule;
      (r.required || []).forEach((p) => {
        if (!present(item[p])) {
          issues.push({ level: "err", prop: p, msg: "missing required property" });
        }
      });
      (r.oneOf || []).forEach((group) => {
        if (!group.some((p) => present(item[p]))) {
          issues.push({ level: "err", prop: group.join(" / "), msg: "at least one is required" });
        }
      });
      (r.recommended || []).forEach((p) => {
        if (!present(item[p])) {
          issues.push({ level: "suggest", prop: p, msg: "recommended property missing" });
        }
      });
      if (r.nested) {
        for (const prop in r.nested) {
          if (present(item[prop])) checkNested(prop, item[prop], r.nested[prop], issues);
        }
      }
    }

    // Three tiers: "err" = missing required (actually breaks eligibility);
    // "rec" = only recommended props missing (still valid, just improvable);
    // "ok" = everything present. Recommended gaps never make an item invalid.
    const level = issues.some((i) => i.level === "err")
      ? "err"
      : issues.some((i) => i.level === "suggest")
        ? "rec"
        : "ok";

    return {
      type: types.join(", ") || "(untyped)",
      known: !!resolved,
      deprecated: (resolved && resolved.rule.deprecated) || null,
      level,
      issues
    };
  }

  window.validateEntity = validate;
})();
