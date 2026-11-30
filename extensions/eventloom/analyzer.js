(function (root) {
  const ecommerceEvents = new Set([
    "add_payment_info",
    "add_shipping_info",
    "add_to_cart",
    "add_to_wishlist",
    "begin_checkout",
    "purchase",
    "refund",
    "remove_from_cart",
    "select_item",
    "select_promotion",
    "view_cart",
    "view_item",
    "view_item_list",
    "view_promotion"
  ]);

  const personalKeys = new Set([
    "email",
    "email_address",
    "phone",
    "phone_number",
    "first_name",
    "last_name",
    "full_name",
    "street_address",
    "postal_address"
  ]);

  function isObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function eventName(entry) {
    if (Array.isArray(entry)) {
      const command = String(entry[0] || "gtag");
      if (command === "event" && entry[1]) return String(entry[1]);
      if (entry[1]) return `${command}.${String(entry[1])}`;
      return `gtag.${command}`;
    }
    if (isObject(entry) && typeof entry.event === "string") {
      return entry.event || "Unnamed event";
    }
    if (isObject(entry) && "gtm.start" in entry) return "gtm.start";
    if (isObject(entry) && entry.ecommerce) return "ecommerce data";
    return "data";
  }

  function eventPayload(entry) {
    if (Array.isArray(entry) && isObject(entry[2])) return entry[2];
    return isObject(entry) ? entry : {};
  }

  function ecommercePayload(entry) {
    const payload = eventPayload(entry);
    if (isObject(payload.ecommerce)) return payload.ecommerce;
    if (Array.isArray(entry) && entry[0] === "event" && isObject(entry[2])) {
      return entry[2];
    }
    return null;
  }

  function eventType(entry, name) {
    const lower = name.toLowerCase();
    if (
      (Array.isArray(entry) && entry[0] === "consent") ||
      lower.includes("consent")
    ) {
      return "consent";
    }
    if (
      ecommerceEvents.has(lower) ||
      Boolean(ecommercePayload(entry)?.items) ||
      Boolean(eventPayload(entry).ecommerce)
    ) {
      return "ecommerce";
    }
    if (lower.startsWith("gtm.")) return "gtm";
    if (lower.includes("page") || lower.includes("screen")) return "page";
    if (Array.isArray(entry)) return "gtag";
    return "custom";
  }

  function findPersonalKeys(value, found = new Set(), depth = 0, paths = [], path = []) {
    if (!value || typeof value !== "object" || depth > 6) return found;
    for (const [key, child] of Object.entries(value)) {
      const normalized = key
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[-\s]/g, "_");
      const keyParts = normalized.split("_");
      // hashed_email, email_sha256, sha256_email_address: the hashed form is
      // what enhanced conversions ask for, not raw personal data.
      const isHashed = keyParts.some((part) =>
        part === "hash" || part === "hashed" || /^sha\d+$/.test(part) || part === "md5"
      );
      const containsPersonalToken =
        keyParts.includes("email") ||
        keyParts.includes("phone") ||
        keyParts.includes("address");
      if (!isHashed && (personalKeys.has(normalized) || containsPersonalToken)) {
        found.add(key);
        paths.push([...path, key]);
      }
      if (child && typeof child === "object") {
        findPersonalKeys(child, found, depth + 1, paths, [...path, key]);
      }
    }
    return found;
  }

  // Where the ecommerce object sits inside the entry, as a key path.
  function ecommercePath(entry) {
    const payload = eventPayload(entry);
    const payloadPath = Array.isArray(entry) && isObject(entry[2]) ? ["2"] : [];
    if (isObject(payload.ecommerce)) return [...payloadPath, "ecommerce"];
    return payloadPath;
  }

  // Each problem names the key it concerns (path into the entry), a short
  // label for the row, and the full reason. `missing` marks a key that should
  // exist and does not.
  function ecommerceProblems(entry, name) {
    const ecommerce = ecommercePayload(entry);
    if (!ecommerce) {
      // A GA4 ecommerce event with nothing to report on.
      if (!ecommerceEvents.has(name.toLowerCase())) return [];
      return [{
        path: Array.isArray(entry) ? ["2"] : ["ecommerce"],
        short: "no ecommerce data",
        message: `${name} has no ecommerce data`,
        missing: true
      }];
    }
    // Custom event names still carry real ecommerce data when the payload
    // has an ecommerce object or items; gtag params without them do not.
    const carriesEcommerce =
      isObject(eventPayload(entry).ecommerce) || "items" in ecommerce;
    if (!ecommerceEvents.has(name.toLowerCase()) && !carriesEcommerce) return [];

    const base = ecommercePath(entry);
    const problems = [];
    if ("items" in ecommerce && !Array.isArray(ecommerce.items)) {
      problems.push({
        path: [...base, "items"],
        short: "items not a list",
        message: "ecommerce.items should be an array"
      });
    }
    if (Array.isArray(ecommerce.items)) {
      const unnamed = ecommerce.items.filter((item) => {
        return (
          !isObject(item) ||
          (!item.item_id && !item.item_name)
        );
      }).length;
      if (unnamed) {
        problems.push({
          path: [...base, "items"],
          short: unnamed === 1 ? "item without id or name" : `${unnamed} items without id or name`,
          message: `${unnamed} item${unnamed === 1 ? "" : "s"} missing item_id or item_name`
        });
      }
    }
    if (name.toLowerCase() === "purchase" && !ecommerce.transaction_id) {
      problems.push({
        path: [...base, "transaction_id"],
        short: "no transaction_id",
        message: "Purchase is missing transaction_id",
        missing: !("transaction_id" in ecommerce)
      });
    }
    if (
      ecommerce.value !== undefined &&
      typeof ecommerce.value !== "number"
    ) {
      problems.push({
        path: [...base, "value"],
        short: typeof ecommerce.value === "string" ? "value is text" : "value not a number",
        message: "ecommerce.value should be a number"
      });
    }
    if (ecommerce.value !== undefined && !ecommerce.currency) {
      problems.push({
        path: [...base, "currency"],
        short: "no currency",
        message: "Value is present without currency",
        missing: !("currency" in ecommerce)
      });
    }
    return problems;
  }

  function analyzeEntry(
    entry,
    index = 0,
    layer = "dataLayer",
    source = "snapshot",
    timestamp = null
  ) {
    const name = eventName(entry);
    const type = eventType(entry, name);
    const problems = ecommerceProblems(entry, name);
    const issues = problems.map((problem) => problem.message);
    const personalPaths = [];
    const personal = [...findPersonalKeys(entry, new Set(), 0, personalPaths)];
    if (personal.length) {
      issues.push(`Possible personal data keys: ${personal.join(", ")}`);
      for (const path of personalPaths) {
        problems.push({
          path,
          short: "personal data?",
          message: `${path[path.length - 1]} looks like personal data`
        });
      }
    }

    return {
      id: `${source}-${layer}-${index}-${timestamp || 0}`,
      index,
      layer,
      source,
      timestamp,
      name,
      type,
      issues,
      problems,
      entry
    };
  }

  function analyzeScan(scan) {
    const records = [];
    for (const layer of scan.layers || []) {
      layer.entries.forEach((entry, index) => {
        records.push(
          analyzeEntry(
            entry,
            layer.offset + index,
            layer.name,
            "snapshot"
          )
        );
      });
    }
    return records;
  }

  function summarize(records, containers = []) {
    return {
      events: records.length,
      issues: records.reduce(
        (total, record) => total + record.issues.length,
        0
      ),
      ecommerce: records.filter((record) => record.type === "ecommerce").length,
      consent: records.filter((record) => record.type === "consent").length,
      containers: containers.length
    };
  }

  const api = {
    analyzeEntry,
    analyzeScan,
    eventName,
    eventType,
    summarize
  };

  root.EventloomAnalyzer = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
