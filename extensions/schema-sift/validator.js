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

  // Own keys only: @type comes from the page, and "constructor" or "toString"
  // must not resolve to Object.prototype members.
  function ruleFor(name) {
    return Object.hasOwn(RULES, name) ? RULES[name] : null;
  }

  function resolveRule(types) {
    for (const t of types) {
      if (ruleFor(t)) return { name: t, rule: ruleFor(t) };
      if (Object.hasOwn(ALIASES, t)) {
        const target = ALIASES[t];
        if (target && ruleFor(target)) return { name: target, rule: ruleFor(target) };
      }
    }
    return null;
  }

  function asArray(v) {
    return Array.isArray(v) ? v : [v];
  }

  // A reference such as {"@id": "#org"} points at an entity described
  // elsewhere; it carries no properties of its own to check.
  function isReference(obj) {
    const keys = Object.keys(obj);
    return keys.length === 1 && keys[0] === "@id";
  }

  // The rule for one nested value. A sub-rule written for one type (offers →
  // Offer) does not fit a child that declares another type (AggregateOffer):
  // such a child is checked against its own type's rule, or not at all when
  // that type has no rule.
  function nestedRuleFor(obj, subRule) {
    const types = typesOf(obj);
    if (!subRule.type || !types.length) return subRule;
    const resolved = resolveRule(types);
    const expected = resolveRule([subRule.type]);
    if (types.includes(subRule.type) || (resolved && expected && resolved.name === expected.name)) {
      return subRule;
    }
    return resolved ? resolved.rule : null;
  }

  // Validate a nested value (object or array of objects) against a sub-rule.
  function checkNested(prop, value, subRule, issues) {
    asArray(value).forEach((obj, i) => {
      if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return;
      if (isReference(obj)) return;
      const rule = nestedRuleFor(obj, subRule);
      if (!rule) return;
      const where = Array.isArray(value) ? `${prop}[${i}]` : prop;
      // `at` is the path to the object the property belongs in, `names` the
      // property (or the one-of group), so the panel can draw the gap there.
      const at = Array.isArray(value) ? [prop, i] : [prop];
      (rule.required || []).forEach((p) => {
        if (!present(obj[p])) {
          issues.push({ level: "err", prop: `${where}.${p}`, msg: `missing required property`, at, names: [p] });
        }
      });
      (rule.oneOf || []).forEach((group) => {
        if (!group.some((p) => present(obj[p]))) {
          issues.push({ level: "err", prop: `${where}.${group.join(" / ")}`, msg: "at least one is required", at, names: group });
        }
      });
    });
  }

  // format: "JSON-LD" or "Microdata". Microdata has no @context to check.
  function validate(item, isTop, format) {
    // Valid JSON can still be null, a string or a number (e.g. a null inside
    // @graph); report it instead of throwing and blanking the whole panel.
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return {
        type: "(not an object)",
        known: false,
        deprecated: null,
        level: "err",
        issues: [{ level: "err", prop: "(entry)", msg: "entry is not a JSON object", at: [], names: [] }]
      };
    }
    const issues = [];
    const types = typesOf(item);

    if (types.length === 0) {
      issues.push({ level: "err", prop: "@type", msg: "no @type declared", at: [], names: ["@type"] });
    }
    if (isTop && format !== "Microdata" && !present(item["@context"])) {
      issues.push({ level: "suggest", prop: "@context", msg: "missing @context (expected schema.org)", at: [], names: ["@context"] });
    }

    const resolved = resolveRule(types);
    if (resolved) {
      const r = resolved.rule;
      (r.required || []).forEach((p) => {
        if (!present(item[p])) {
          issues.push({ level: "err", prop: p, msg: "missing required property", at: [], names: [p] });
        }
      });
      (r.oneOf || []).forEach((group) => {
        if (!group.some((p) => present(item[p]))) {
          issues.push({ level: "err", prop: group.join(" / "), msg: "at least one is required", at: [], names: group });
        }
      });
      (r.recommended || []).forEach((p) => {
        if (!present(item[p])) {
          issues.push({ level: "suggest", prop: p, msg: "recommended property missing", at: [], names: [p] });
        }
      });
      if (r.nested) {
        for (const prop of Object.keys(r.nested)) {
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
