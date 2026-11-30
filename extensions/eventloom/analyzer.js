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

  function findPersonalKeys(value, found = new Set(), depth = 0) {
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
        !isHashed &&
        keyParts.includes("email") ||
        keyParts.includes("phone") ||
        keyParts.includes("address");
      if (!isHashed && (personalKeys.has(normalized) || containsPersonalToken)) {
        found.add(key);
      }
      if (child && typeof child === "object") {
        findPersonalKeys(child, found, depth + 1);
      }
    }
    return found;
  }

  function ecommerceIssues(entry, name) {
    const ecommerce = ecommercePayload(entry);
    if (!ecommerce) return [];
    // Custom event names still carry real ecommerce data when the payload
    // has an ecommerce object or items; gtag params without them do not.
    const carriesEcommerce =
      isObject(eventPayload(entry).ecommerce) || "items" in ecommerce;
    if (!ecommerceEvents.has(name.toLowerCase()) && !carriesEcommerce) return [];

    const issues = [];
    if ("items" in ecommerce && !Array.isArray(ecommerce.items)) {
      issues.push("ecommerce.items should be an array");
    }
    if (Array.isArray(ecommerce.items)) {
      const unnamed = ecommerce.items.filter((item) => {
        return (
          !isObject(item) ||
          (!item.item_id && !item.item_name)
        );
      }).length;
      if (unnamed) {
        issues.push(
          `${unnamed} item${unnamed === 1 ? "" : "s"} missing item_id or item_name`
        );
      }
    }
    if (name.toLowerCase() === "purchase" && !ecommerce.transaction_id) {
      issues.push("Purchase is missing transaction_id");
    }
    if (
      ecommerce.value !== undefined &&
      typeof ecommerce.value !== "number"
    ) {
      issues.push("ecommerce.value should be a number");
    }
    if (ecommerce.value !== undefined && !ecommerce.currency) {
      issues.push("Value is present without currency");
    }
    return issues;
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
    const issues = ecommerceIssues(entry, name);
    const personal = [...findPersonalKeys(entry)];
    if (personal.length) {
      issues.push(`Possible personal data keys: ${personal.join(", ")}`);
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
