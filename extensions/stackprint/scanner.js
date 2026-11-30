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
    // WooCommerce's own classes, not a WordPress "tag-woocommerce" post class.
    [".woocommerce, [class^='woocommerce-'], [class*=' woocommerce-']", "woocommerce"],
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
    ["[id*='cookieyes']", "cookieyes"],
    // Plausible's own script tag, including self-hosted or proxied copies.
    ["script[data-domain][src*='plausible']", "plausible-script"],
    ["script[data-domain][data-api]", "plausible-script"]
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

  // Tag IDs only from Google tag script URLs, in their real case-sensitive
  // shapes: a file such as /css/g-grid.css is not a GA4 property.
  const tagIds = [];
  const tagPattern = /\b(?:GTM-[A-Z0-9]{4,}|G-[A-Z0-9]{6,}|AW-\d{6,}|UA-\d+-\d+)\b/g;
  const tagHost = /(?:^|\.)(?:googletagmanager\.com|google-analytics\.com|googleadservices\.com|doubleclick\.net)$/;
  for (const url of urls) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    // Google's hosts, or any host serving a tag script by its real path
    // (a first-party server-side GTM: /gtm.js?id=GTM-…, /gtag/js?id=G-…).
    const tagScript =
      /\/(?:gtm\.js|gtag\/js)$/.test(parsed.pathname) && parsed.searchParams.has("id");
    if (!tagHost.test(parsed.hostname) && !tagScript) continue;
    for (const match of url.matchAll(tagPattern)) {
      tagIds.push(match[0]);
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

  // Container IDs are the keys of google_tag_manager; the dataLayer and other
  // strings are not read, so file names cannot pass for tag IDs.
  const tagIds = new Set();
  const tagPattern = /^(?:GTM-[A-Z0-9]{4,}|G-[A-Z0-9]{6,}|AW-\d{6,}|UA-\d+-\d+)$/;
  try {
    const manager = window.google_tag_manager;
    if (manager && typeof manager === "object") {
      for (const key of Object.keys(manager).slice(0, 80)) {
        if (tagPattern.test(key)) tagIds.add(key);
      }
    }
  } catch {
    // Runtime container details are optional.
  }

  // React 17+ keeps its root on the container element under a randomised
  // "__reactContainer$" key, and each rendered element under "__reactFiber$"
  // (packages/react-dom-bindings/src/client/ReactDOMComponentTree.js);
  // ReactDOM.render roots carry "_reactRootContainer". These are page
  // expandos, so only this MAIN-world snapshot can see them.
  const markers = [];
  function reactKey(node) {
    try {
      for (const key of Object.keys(node)) {
        if (key.startsWith("__reactContainer$") || key === "_reactRootContainer") {
          return "react-root";
        }
        if (key.startsWith("__reactFiber$")) return "react-fiber";
      }
    } catch {
      // A hostile node may refuse enumeration.
    }
    return "";
  }
  try {
    const candidates = [
      document.body,
      ...document.querySelectorAll("#root, #__next, #app, [data-reactroot]"),
      ...(document.body ? [...document.body.children].slice(0, 40) : []),
      ...[...document.querySelectorAll("body *")].slice(0, 400)
    ];
    for (const node of candidates) {
      const found = node && reactKey(node);
      if (found) {
        markers.push(found);
        break;
      }
    }
  } catch {
    // React evidence is optional.
  }

  return {
    globals: [...new Set(globals)],
    markers,
    tagIds: [...tagIds].slice(0, 40)
  };
}
