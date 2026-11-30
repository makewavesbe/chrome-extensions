// Shared by background.js (importScripts) and popup.html (script tag).
// Pure functions only: everything here works from chrome.management data and
// never touches page content.
//
// The model has two axes:
//   1. Expectation — is broad access the extension's actual job (password
//      manager, ad blocker, dev tool)? Expected capability is not a finding.
//   2. Interference — does it change pages or network traffic, rather than
//      just read them? Interferers are what break websites.
// Only unexpected capability lands in "needs a look" and counts toward the
// toolbar badge.

const BROAD_HOST_PATTERNS = new Set([
  "<all_urls>",
  "*://*/*",
  "http://*/*",
  "https://*/*"
]);

// Second-level labels under which anyone can register a site, so a wildcard
// over them ("*://*.co.uk/*") is as broad as a wildcard over a top-level domain.
const PUBLIC_SECOND_LEVELS = new Set([
  "ac", "co", "com", "edu", "gov", "go", "ltd", "ne", "net", "or", "org", "plc"
]);

const HIGH_RISK_PERMISSIONS = {
  debugger: "can inspect and control every page",
  userScripts: "can run its own scripts on pages",
  proxy: "can reroute all browser traffic",
  nativeMessaging: "can talk to programs on this computer",
  management: "can control other extensions"
};

const MEDIUM_RISK_PERMISSIONS = {
  tabs: "sees the address and title of every tab",
  history: "can read browsing history",
  webNavigation: "sees every navigation",
  webRequest: "observes network requests",
  cookies: "can read site cookies",
  clipboardRead: "can read the clipboard",
  downloads: "can manage downloads",
  browsingData: "can clear browsing data",
  contentSettings: "can change per-site settings",
  privacy: "can change privacy settings",
  desktopCapture: "can capture the screen",
  tabCapture: "can capture tab media",
  pageCapture: "can save pages as MHTML",
  geolocation: "can read your location",
  bookmarks: "can read and change bookmarks",
  sessions: "can read recently closed tabs and tabs on your other devices",
  topSites: "can read your most visited sites",
  identity: "can request sign-in tokens for your Google account"
};

const INTERFERING_PERMISSIONS = new Set([
  "declarativeNetRequest",
  "declarativeNetRequestWithHostAccess",
  "webRequestBlocking",
  "proxy"
]);

const CATEGORIES = {
  password: {
    label: "Password manager",
    blurb: "fills logins on every site; broad access is its job",
    expected: true,
    interferes: false
  },
  blocker: {
    label: "Content blocker",
    blurb: "blocks and hides parts of pages by design",
    expected: true,
    interferes: true
  },
  consent: {
    label: "Cookie-popup handler",
    blurb: "auto-answers consent banners on pages",
    expected: true,
    interferes: true
  },
  shopping: {
    label: "Shopping assistant",
    blurb: "injects offers into shopping pages and observes what you buy",
    expected: true,
    interferes: true
  },
  netmod: {
    label: "Request modifier",
    blurb: "rewrites network rules for every site while enabled",
    expected: true,
    interferes: true
  },
  formfiller: {
    label: "Form filler",
    blurb: "writes test data into page forms",
    expected: true,
    interferes: true
  },
  ai: {
    label: "AI assistant",
    blurb: "reads and acts on pages you point it at",
    expected: true,
    interferes: false
  },
  devtool: {
    label: "Developer tool",
    blurb: "inspects pages on demand",
    expected: true,
    interferes: false
  },
  google: {
    label: "Google service",
    blurb: "ships with Chrome services",
    expected: true,
    interferes: false
  },
  productivity: {
    label: "Productivity tool",
    blurb: "manages tabs or records the screen; broad access serves that",
    expected: true,
    interferes: false
  },
  writing: {
    label: "Writing assistant",
    blurb: "reads and edits text fields on every page",
    expected: true,
    interferes: true
  },
  enhancer: {
    label: "Page enhancer",
    blurb: "restyles pages or adds effects to every site",
    expected: true,
    interferes: true
  }
};

// Curated from this machine's actual inventory plus widely used extensions,
// each id checked against its Chrome Web Store listing (2026-09-24). Store ids
// are stable across installs. Extend freely when something new gets installed.
const KNOWN_EXTENSIONS = {
  aeblfdkhhhdcdjpifhhbdiojplfjncoa: "password", // 1Password
  gejiddohjgogedgjnonbofjigllpkmbf: "password", // 1Password Nightly
  nngceckbapebfimnlniiiahkandclblb: "password", // Bitwarden
  hdokiejnpimakedhajhdlcegeplioahd: "password", // LastPass
  fdjamakpfbbddfjaooikfcpapjohcfmg: "password", // Dashlane
  ghmbeldphafepmbegfdlkpapadhbakde: "password", // Proton Pass
  ddkjiahejlhfcafbddmgiahcphecmpfh: "blocker", // uBlock Origin Lite
  gighmmpiobklfepjocnamgkkbiglidom: "blocker", // AdBlock
  mlomiejdfkolichcflejclcbmpeaniij: "blocker", // Ghostery
  pkehgijcmpdhfbdbbnkijodmdjhbjlgp: "blocker", // Privacy Badger
  edibdbjcniadpccecjdfdjjppcpchdlm: "consent", // I still don't care about cookies
  bmnlcjabgnpnenekpadlanbbkooimhnj: "shopping", // PayPal Honey
  kbfnbcaeplbcioakkpcpgfkobkghlhen: "writing", // Grammarly
  eimadpbcbfnmbkopoojfekhnkhdbieeh: "enhancer", // Dark Reader
  djbgadolfboockbofalipohdncimebic: "enhancer", // Animalese Typing
  chphlpgkkbolifaimnlloiipkdnihall: "productivity", // OneTab
  liecbddmkiiihnedobmlmillhodjkdmb: "productivity", // Loom
  hehggadaopoacecdllhhajmbjkdcmajg: "ai", // ChatGPT
  fmkadmapgofadopljbjfkapdkoienihi: "devtool", // React Developer Tools
  nhdogjmejiglipccpnnnanhbledajbpd: "devtool", // Vue.js devtools
  bhlhnicpbhignbdhedgjhgdocnmhomnp: "devtool", // ColorZilla
  chklaanhfefbnpoihckbnefhakgolnmc: "devtool", // JSONVue
  eljapbgkmlngdpckoiiibecpemleclhh: "devtool", // Fonts Ninja
  hhifglmiiaaaoofhngnadmnldakijadf: "devtool", // HubSpot DevTools
  aapbdbdomjkkjkaonfhkkikfgjllcleb: "google", // Google Translate
  cfhdojbkjhnklbpkdaibdccddilifddb: "blocker", // Adblock Plus
  mdjildafknihdffpkfmmpnpoiajfjnjd: "consent", // Consent-O-Matic
  mfidniedemcgceagapgdekdbmanojomk: "shopping", // Coupert
  neebplgakaahbhdphmkckjjcegoiijjo: "shopping", // Keepa
  lhobafahddgcelffkeicbaginigeejlf: "netmod", // Allow CORS
  bnjjngeaknajbdcgpfkgnonkmififhfo: "formfiller", // Fake Filler
  fcoeoabgfenejglbffodgkkbkcdhcgfn: "ai", // Claude
  iaakpnchhognanibcahlpcplchdfmgma: "ai", // ChatHub
  okfkdaglfjjjfefdcppliegebpoegaii: "ai", // Scribe
  lhdoppojpmngadmnindnejefpokejbdd: "devtool", // axe DevTools
  blipmdconlkpinefehnmjammfjpmpbjk: "devtool", // Lighthouse
  kejbdjndbnbjgmefkgdddjlbokphdefk: "devtool", // Tag Assistant
  gppongmhjkpfnbhagpmjfkannfbllamg: "devtool", // Wappalyzer
  ffljdddodmkedhkcjhpmdajhjdbkogke: "devtool", // Datalayer Checker
  flbjommegcjonpdmenkdiocclhjacmbi: "devtool", // HeadingsMap
  afoibpobokebhgfnknfndkgemglggomo: "devtool", // HTML5 Outliner
  aomidfkchockcldhbkggjokdkkebmdll: "devtool", // Redirect Path
  bcjindcccaagfpapjjmafapmmgkkhgoa: "devtool", // JSON Formatter
  jabopobgcpjmedljpbcaablpmlmfcogm: "devtool", // WhatFont
  ohcpnigalekghcmgcdcenkpelffpdolg: "devtool", // ColorPick Eyedropper
  joadogiaiabhmggdifljlpkclnpfncmj: "devtool", // Grid Ruler
  nijinolfcelcpalfjldgcamfgfeonled: "devtool", // Bulk Index Checker
  nkihdmlheodkdfojglpcjjmioefjahjb: "devtool", // BrowserStack
  fdpohaocaechififmbbbbbknoalclacl: "devtool", // GoFullPage
  abpdnfjocnmdomablahdcfnoggeeiedb: "devtool", // Save All Resources
  ehfdcgbfcboceiclmjaofdannmjdeaoi: "devtool", // Bulk Media Downloader
  adilpdccjldjgnipbjmnlgljhlbhkifb: "devtool", // Clear Local Storage
  bcflbfdlpegakpncdgmejelcolhmfkjh: "devtool", // Insert and Send HTML with Gmail
  ghbmnnjooekpmoecnnnilnnbdlolhkhi: "google", // Google Docs Offline
  nmmhkkegccagdldgiimedpiccmgmieda: "google" // Chrome Web Store Payments
};

// Broad = any host, or a wildcard over a public suffix level ("*.com",
// "*.co.uk"), which covers sites run by anyone.
function isBroadHostPattern(pattern) {
  if (BROAD_HOST_PATTERNS.has(pattern)) return true;
  if (typeof pattern !== "string") return false;
  const parts = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)\//.exec(pattern);
  if (!parts) return false;
  const host = parts[2].replace(/:\d+$/, "").toLowerCase();
  if (host === "*") return true;
  if (!host.startsWith("*.")) return false;
  const labels = host.slice(2).split(".").filter(Boolean);
  if (labels.length === 1) return true;
  return labels.length === 2 && labels[1].length === 2 && PUBLIC_SECOND_LEVELS.has(labels[0]);
}

function hasBroadHostAccess(info) {
  return (info.hostPermissions || []).some(isBroadHostPattern);
}

function hostPatternMatchesUrl(pattern, url) {
  if (typeof pattern !== "string" || !pattern) return false;
  let target;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  if (pattern === "<all_urls>") {
    return ["http:", "https:", "file:", "ftp:", "ws:", "wss:"].includes(
      target.protocol
    );
  }

  const parts = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!parts) return false;
  const [, scheme, host, path] = parts;

  const targetScheme = target.protocol.replace(/:$/, "");
  if (scheme === "*") {
    if (targetScheme !== "http" && targetScheme !== "https") return false;
  } else if (scheme !== targetScheme) {
    return false;
  }

  const targetHost = target.hostname;
  if (host !== "*") {
    if (host.startsWith("*.")) {
      const base = host.slice(2);
      if (targetHost !== base && !targetHost.endsWith(`.${base}`)) {
        return false;
      }
    } else if (host !== targetHost) {
      return false;
    }
  }

  const pathPattern = new RegExp(
    `^${path
      .split("*")
      .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`
  );
  return pathPattern.test(target.pathname + target.search);
}

function extensionCanModifyUrl(info, url) {
  if (!url) return false;
  return (info.hostPermissions || []).some((pattern) =>
    hostPatternMatchesUrl(pattern, url)
  );
}

function capabilityFlags(info) {
  const flags = [];
  if (hasBroadHostAccess(info)) {
    flags.push("can read and change every site");
  }
  const permissions = info.permissions || [];
  permissions.forEach((permission) => {
    if (HIGH_RISK_PERMISSIONS[permission]) {
      flags.push(HIGH_RISK_PERMISSIONS[permission]);
    }
  });
  if (permissions.some((permission) => INTERFERING_PERMISSIONS.has(permission))) {
    flags.push("can block or rewrite network requests");
  }
  permissions.forEach((permission) => {
    if (MEDIUM_RISK_PERMISSIONS[permission]) {
      flags.push(MEDIUM_RISK_PERMISSIONS[permission]);
    }
  });
  return flags;
}

function assessExtension(info, selfId = "") {
  if (info.type !== "extension" || info.id === selfId) {
    return { group: "other", state: "info", flags: [], summary: "" };
  }

  const flags = capabilityFlags(info);
  const broad = hasBroadHostAccess(info);
  const high =
    broad ||
    (info.permissions || []).some(
      (permission) => HIGH_RISK_PERMISSIONS[permission]
    );
  const interferingCapability =
    (info.permissions || []).some((permission) =>
      INTERFERING_PERMISSIONS.has(permission)
    ) && broad;

  // The catalog trusts a store id only for store installs: an unpacked or
  // sideloaded build can declare any id, including a well-known one.
  const category =
    info.installType === "normal" ? CATEGORIES[KNOWN_EXTENSIONS[info.id]] : null;
  const unpacked = info.installType === "development";

  if (category) {
    if (category.interferes) {
      return {
        group: "interferes",
        state: "warning",
        flags,
        summary: `${category.label} — ${category.blurb}`
      };
    }
    return {
      group: "expected",
      state: "pass",
      flags,
      summary: `${category.label} — ${category.blurb}`
    };
  }

  // Anything can be loaded unpacked, not only your own work: with broad or
  // high-impact access it needs the same look as an unknown store extension.
  if (unpacked) {
    if (high || interferingCapability) {
      return {
        group: "attention",
        state: "warning",
        flags,
        summary: `Loaded unpacked, check it is yours — ${flags.join(", ")}`
      };
    }
    return {
      group: "quiet",
      state: "pass",
      flags,
      summary: flags.length
        ? `Loaded unpacked — ${flags[0]}`
        : "Loaded unpacked"
    };
  }

  if (high) {
    return {
      group: "attention",
      state: "error",
      flags,
      summary: flags.join(", ")
    };
  }
  if (interferingCapability || flags.length) {
    return {
      group: "attention",
      state: "warning",
      flags,
      summary: flags.join(", ")
    };
  }
  return {
    group: "quiet",
    state: "pass",
    flags,
    summary: "No flagged permissions"
  };
}

function isFlagged(info, selfId = "") {
  if (!info.enabled) return false;
  return assessExtension(info, selfId).group === "attention";
}

if (typeof module !== "undefined") {
  module.exports = {
    CATEGORIES,
    KNOWN_EXTENSIONS,
    assessExtension,
    extensionCanModifyUrl,
    hasBroadHostAccess,
    hostPatternMatchesUrl,
    isBroadHostPattern,
    isFlagged
  };
}
