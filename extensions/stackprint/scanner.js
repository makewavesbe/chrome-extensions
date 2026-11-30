function collectStackprintDomSnapshot() {
  const MAX_URLS = 700;
  const MAX_FONTS = 32;

  function unique(values, limit = 500) {
    return [...new Set(
      values
        .filter((value) => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean)
    )].slice(0, limit);
  }

  function absoluteUrl(value) {
    try {
      return new URL(value, document.baseURI).href;
    } catch {
      return "";
    }
  }

  const urls = [];
  const resourceSelectors = [
    ["script[src]", "src"],
    ["link[href]", "href"],
    ["img[src]", "src"],
    ["iframe[src]", "src"],
    ["source[src]", "src"],
    ["video[poster]", "poster"]
  ];

  for (const [selector, attribute] of resourceSelectors) {
    for (const node of document.querySelectorAll(selector)) {
      urls.push(absoluteUrl(node.getAttribute(attribute)));
    }
  }

  try {
    for (const entry of performance.getEntriesByType("resource")) {
      urls.push(entry.name);
    }
  } catch {
    // DOM resources are still sufficient when the performance API is blocked.
  }

  const metas = [...document.querySelectorAll("meta")];
  const metaGenerators = metas
    .filter((meta) => meta.name.toLowerCase() === "generator")
    .map((meta) => meta.content);
  const metaNames = metas
    .map((meta) => meta.name || meta.getAttribute("property") || "")
    .filter(Boolean);

  const markers = [];
  const markerSelectors = [
    ["[class*='hs_cos_wrapper']", "hs_cos_wrapper"],
    ["[data-hs-content-id]", "hs-content-id"],
    ["[class*='woocommerce']", "woocommerce"],
    ["[data-reactroot]", "data-reactroot"],
    ["[data-reactid]", "data-reactid"],
    ["[data-v-app]", "data-v-app"],
    ["[data-wf-page]", "data-wf-page"],
    ["[data-wf-site]", "data-wf-site"],
    ["[ng-version]", "ng-version"],
    ["[ng-app]", "ng-app"],
    ["[class*='_nghost-']", "_nghost-"],
    ["[class*='_ngcontent-']", "_ngcontent-"],
    ["[data-sveltekit-preload-data]", "data-sveltekit-preload-data"],
    ["[data-sveltekit-preload-code]", "data-sveltekit-preload-code"],
    ["[id^='onetrust']", "onetrust-"],
    ["[class*='optanon']", "optanon"],
    ["[class*='cky-consent']", "cky-consent"],
    ["[id*='cookieyes']", "cookieyes"]
  ];

  for (const [selector, marker] of markerSelectors) {
    try {
      if (document.querySelector(selector)) markers.push(marker);
    } catch {
      // An individual selector should never prevent the rest of the scan.
    }
  }

  try {
    let inspectedNodes = 0;
    for (const node of document.querySelectorAll("[class], [data-v-app]")) {
      if (inspectedNodes >= 1500) break;
      inspectedNodes += 1;
      const attribute = [...node.attributes]
        .map(({ name }) => name)
        .find((name) => /^data-v-[a-f0-9]{6,}$/i.test(name));
      if (attribute) {
        markers.push(attribute);
        break;
      }
    }
  } catch {
    // Attribute enumeration is optional evidence.
  }

  const bodyClasses = document.body
    ? [document.body.className].filter((value) => typeof value === "string")
    : [];
  const scriptIds = [...document.scripts].map((script) => script.id);
  let cookies = [];
  try {
    cookies = document.cookie
      .split(";")
      .map((part) => part.split("=")[0]?.trim())
      .filter(Boolean);
  } catch {
    // Cookie names are optional evidence on restricted documents.
  }

  const tagIds = [];
  const tagPattern = /\b(?:GTM-[A-Z0-9]+|G-[A-Z0-9]+|UA-\d+-\d+|AW-\d+)\b/gi;
  for (const url of urls) {
    for (const match of url.matchAll(tagPattern)) {
      tagIds.push(match[0].toUpperCase());
    }
  }

  const fontFamilies = [];
  try {
    document.fonts.forEach((font) => {
      const family = String(font.family || "").replace(/^['"]|['"]$/g, "");
      if (family) fontFamilies.push(family);
    });
  } catch {
    // FontFaceSet enumeration is not available in every document.
  }

  return {
    url: location.href,
    title: document.title,
    context: {
      urls: unique(urls, MAX_URLS),
      metaGenerators: unique(metaGenerators),
      metaNames: unique(metaNames),
      markers: unique(markers),
      cookies: unique(cookies),
      globals: [],
      tagIds: unique(tagIds, 40),
      fontFamilies: unique(fontFamilies, MAX_FONTS),
      scriptIds: unique(scriptIds),
      bodyClasses: unique(bodyClasses)
    }
  };
}

function collectStackprintRuntimeSnapshot() {
  const candidateGlobals = [
    "Shopify",
    "ShopifyAnalytics",
    "React",
    "__REACT_DEVTOOLS_GLOBAL_HOOK__",
    "__NEXT_DATA__",
    "Vue",
    "__VUE__",
    "__VUE_DEVTOOLS_GLOBAL_HOOK__",
    "__NUXT__",
    "ng",
    "angular",
    "jQuery",
    "Drupal",
    "Squarespace",
    "_hsq",
    "hbspt",
    "HubSpotConversations",
    "dataLayer",
    "gtag",
    "google_tag_manager",
    "s_account",
    "AppMeasurement",
    "_paq",
    "Matomo",
    "plausible",
    "clarity",
    "hj",
    "_hjSettings",
    "OneTrust",
    "OptanonWrapper",
    "Cookiebot",
    "CookieConsent",
    "Didomi",
    "didomiOnReady",
    "fbq",
    "_fbq",
    "_linkedin_partner_id",
    "_linkedin_data_partner_ids",
    "ttq",
    "pintrk",
    "uetq",
    "UET",
    "klaviyo",
    "_learnq",
    "Intercom",
    "Squarespace"
  ];

  const globals = [];
  for (const name of candidateGlobals) {
    try {
      if (name in window) globals.push(name);
    } catch {
      // Cross-origin or accessor-backed globals can reject inspection.
    }
  }

  const tagIds = new Set();
  const tagPattern = /\b(?:GTM-[A-Z0-9]+|G-[A-Z0-9]+|UA-\d+-\d+|AW-\d+)\b/gi;

  function collectTagIds(value, depth = 0, seen = new WeakSet()) {
    if (depth > 3 || value == null) return;
    if (typeof value === "string") {
      for (const match of value.matchAll(tagPattern)) {
        tagIds.add(match[0].toUpperCase());
      }
      return;
    }
    if (typeof value !== "object" && typeof value !== "function") return;
    if (typeof value === "object") {
      if (seen.has(value)) return;
      seen.add(value);
    }

    let keys;
    try {
      keys = Object.keys(value).slice(0, 80);
    } catch {
      return;
    }
    for (const key of keys) {
      collectTagIds(key, depth + 1, seen);
      try {
        collectTagIds(value[key], depth + 1, seen);
      } catch {
        // Ignore accessor-backed values.
      }
    }
  }

  try {
    collectTagIds(window.google_tag_manager);
  } catch {
    // Runtime container details are optional.
  }
  try {
    const dataLayer = Array.isArray(window.dataLayer)
      ? window.dataLayer.slice(-120)
      : [];
    collectTagIds(dataLayer);
  } catch {
    // A protected or proxied dataLayer should not stop the scan.
  }

  return {
    globals: [...new Set(globals)],
    tagIds: [...tagIds].slice(0, 40)
  };
}
