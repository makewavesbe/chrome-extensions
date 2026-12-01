const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const els = {
  site: $("site"), depth: $("depth"), max: $("max"), sitemap: $("sitemap"),
  start: $("start"), stop: $("stop"), pause: $("pause"), robots: $("robots"), assets: $("assets"), render: $("render"), progress: $("progress"), rows: $("rows"),
  empty: $("empty"), hero: $("hero"), headline: $("headline"), bar: $("bar"), search: $("search"), note: $("note"),
  exportGeneric: $("export-generic"), exportHubspot: $("export-hubspot"), hsNote: $("hs-note"),
  filters: [...document.querySelectorAll("#filters button")]
};

let origin = null;
try {
  origin = new URL(params.get("start") || "");
  if (!/^https?:$/.test(origin.protocol)) throw new Error("scheme");
} catch {
  origin = null;
  els.site.textContent = "Open this from Rediradar on a normal website.";
  els.start.disabled = true;
}
if (origin) els.site.textContent = origin.origin;

const CONCURRENCY = 4;
const DELAY_MS = 150;
const MAX_BODY = 3_000_000;

let rows = [];
let seen = new Set();
let queue = [];
let running = false;
let stopped = false;
let paused = false;
let blocked = 0;
let robotRules = [];
let active = 0;
let filter = "all";
let renderQueued = false;
const waiters = new Map();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "scan-chain") return;
  const resolve = waiters.get(message.key);
  if (resolve) {
    waiters.delete(message.key);
    resolve(message.chain);
  }
});

function waitChain(key) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiters.delete(key);
      resolve(null);
    }, 5000);
    waiters.set(key, (chain) => {
      clearTimeout(timer);
      resolve(chain);
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (host) => host.replace(/^www\./, "");
const sameHost = (url) => bare(url.hostname) === bare(origin.hostname);

function normalise(raw, base, anyHost = false) {
  try {
    const url = new URL(raw, base);
    if (!/^https?:$/.test(url.protocol) || (!anyHost && !sameHost(url))) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function enqueue(raw, base, depth, from, anyHost = false) {
  if (!raw || !String(raw).trim()) return;
  const href = normalise(raw, base, anyHost);
  if (!href || seen.has(href)) return;
  const max = Number(els.max.value);
  if (max && seen.size >= max) return;
  seen.add(href);
  queue.push({ url: href, depth, from });
}

async function fetchText(url) {
  try {
    const res = await fetch(url, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(30000) });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  }
}

// robots.txt: the "*" group, longest matching rule wins, Allow wins a tie.
function parseRobots(text) {
  const rules = [];
  let agents = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (inRules) { agents = []; inRules = false; }
      agents.push(m[2].trim().toLowerCase());
    } else if ((key === "disallow" || key === "allow") && agents.includes("*")) {
      inRules = true;
      if (m[2].trim()) rules.push({ allow: key === "allow", pattern: m[2].trim() });
    } else if (key === "disallow" || key === "allow") {
      inRules = true;
    }
  }
  return rules.map((r) => {
    const body = r.pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return { allow: r.allow, length: r.pattern.length, re: new RegExp(`^${body.replace(/\\\$$/, "$")}`) };
  });
}

function robotsBlocked(href) {
  let target;
  try {
    const u = new URL(href);
    target = u.pathname + u.search;
  } catch {
    return false;
  }
  let best = null;
  for (const rule of robotRules) {
    if (!rule.re.test(target)) continue;
    if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
  }
  return Boolean(best) && !best.allow;
}

async function seedFromSitemaps(robots) {
  const sitemapUrls = new Set([new URL("/sitemap.xml", origin).href]);
  for (const match of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) {
    const href = normalise(match[1], origin);
    if (href) sitemapUrls.add(href);
  }
  let budget = 200;
  for (const sitemapUrl of sitemapUrls) {
    if (stopped || budget-- <= 0) break;
    const xml = new DOMParser().parseFromString(await fetchText(sitemapUrl), "application/xml");
    const locs = [...xml.getElementsByTagName("loc")].map((n) => n.textContent.trim());
    if (xml.documentElement && xml.documentElement.localName === "sitemapindex") {
      for (const child of locs.slice(0, 100)) {
        if (stopped) break;
        const childXml = new DOMParser().parseFromString(await fetchText(child), "application/xml");
        for (const loc of childXml.getElementsByTagName("loc")) enqueue(loc.textContent.trim(), origin, 1, "sitemap");
      }
    } else {
      for (const loc of locs) enqueue(loc, origin, 1, "sitemap");
    }
  }
}

function metaRefreshTarget(doc, base) {
  const meta = doc.querySelector('meta[http-equiv="refresh" i]');
  const match = meta && /url\s*=\s*['"]?([^'";]+)/i.exec(meta.getAttribute("content") || "");
  return match ? normalise(match[1].trim(), base) : null;
}

const isBrowserUpgrade = (hop) => /internal redirect/i.test(hop.statusLine || "");

async function check(item) {
  const key = item.url;
  const chainPromise = waitChain(key);
  let res = null;
  let error = "";
  try {
    res = await fetch(key, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(30000) });
  } catch (e) {
    error = (e && e.message) || "Network error";
  }
  const chain = await chainPromise;
  if (chain && chain.error && !error) error = chain.error;
  if (chain && chain.error) error = chain.error.replace(/^net::/, "");

  // Without the observed hops (the background was slow to answer), a fetch
  // that was redirected still says so; keep it as a redirect of unknown code.
  let hops = chain ? chain.hops : [{ url: key, statusCode: res ? res.status : null, responseHeaders: [] }];
  if (!chain && res && res.redirected) {
    hops = [
      { url: key, statusCode: null, responseHeaders: [], unknown: true },
      { url: res.url, statusCode: res.status, responseHeaders: [] }
    ];
    if (!error) error = "";
  }
  // Chrome's own switch to HTTPS (HSTS) is a 307 the server never sent.
  const browserUpgrade = hops.some(isBrowserUpgrade);
  const finalUrl = (res && res.url) || hops.at(-1).url;
  const row = {
    url: key,
    hops,
    redirects: hops.filter((h, i) => i < hops.length - 1 && !isBrowserUpgrade(h) && (h.unknown || (h.statusCode >= 300 && h.statusCode < 400))).length,
    browserUpgrade,
    finalUrl,
    finalStatus: res ? res.status : hops.at(-1).statusCode,
    error,
    from: item.from,
    source: "",
    metaRefresh: "",
    clientHow: ""
  };
  const firstHs = hops.map(hubspotInfo).find(Boolean);
  const redirecting = hops.find((h) => h.statusCode >= 300 && h.statusCode < 400);
  const redirectHs = redirecting && hubspotInfo(redirecting);
  row.source = (redirectHs || (row.redirects === 0 ? firstHs : null))?.label || "";
  if (finalUrl !== key) seen.add(finalUrl);

  const type = (res && res.headers.get("content-type")) || "";
  const length = Number((res && res.headers.get("content-length")) || 0);
  if (res && /html/i.test(type) && length < MAX_BODY) {
    let html = "";
    try {
      html = await res.text();
    } catch {
      html = "";
    }
    if (html && html.length < MAX_BODY) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const refresh = metaRefreshTarget(doc, finalUrl);
      if (refresh && refresh !== finalUrl) {
        row.metaRefresh = refresh;
        row.clientHow = "meta refresh";
        enqueue(refresh, finalUrl, item.depth, key);
      }
      const depthLimit = Number(els.depth.value) || Infinity;
      if (item.depth < depthLimit && sameHost(new URL(finalUrl))) {
        const take = (selector, attr) => {
          for (const node of doc.querySelectorAll(selector)) enqueue(node.getAttribute(attr), finalUrl, item.depth + 1, key);
        };
        const takeSrcset = (selector, attr) => {
          for (const node of doc.querySelectorAll(selector)) {
            for (const part of (node.getAttribute(attr) || "").split(",")) {
              enqueue(part.trim().split(/\s+/)[0], finalUrl, item.depth + 1, key);
            }
          }
        };
        // Pages, and the other pages a page names: AMP, pagination, translations.
        take("a[href], link[rel~=canonical][href], link[rel~=amphtml][href], link[rel~=next][href], link[rel~=prev][href], link[rel~=alternate][href], link[rel~=author][href]", "href");
        take("iframe[src]", "src");
        if (els.assets.checked) {
          take("img[src], img[data-src], source[src], script[src], video[src], audio[src]", "src");
          take("link[rel~=stylesheet][href], link[rel~=icon][href], link[rel~=apple-touch-icon][href], link[rel~=preload][href]", "href");
          take("video[poster]", "poster");
          take("img[data-src]", "data-src");
          takeSrcset("img[srcset], source[srcset]", "srcset");
        }
      }
    }
  } else if (res && /css/i.test(type) && els.assets.checked && item.depth < (Number(els.depth.value) || Infinity) && length < MAX_BODY) {
    // Fonts and images that a stylesheet points to can redirect too.
    let css = "";
    try {
      css = await res.text();
    } catch {
      css = "";
    }
    for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/gi)) {
      const ref = (m[1] || m[2] || "").trim();
      if (ref && !/^data:/i.test(ref)) enqueue(ref, finalUrl, item.depth + 1, key);
    }
  } else if (res && res.body) {
    res.body.cancel().catch(() => {});
  }

  if (els.render.checked && !stopped && res && res.status >= 200 && res.status < 300 && /html/i.test(type) && sameHost(new URL(finalUrl))) {
    const out = await chrome.runtime.sendMessage({ type: "render-page", url: key }).catch(() => null);
    if (out) {
      const noHash = (u) => {
        try {
          const x = new URL(u);
          x.hash = "";
          return x.href;
        } catch {
          return "";
        }
      };
      const landed = noHash(out.finalUrl);
      if (/^https?:/.test(landed) && landed !== noHash(finalUrl) && !row.metaRefresh) {
        row.metaRefresh = landed;
        row.clientHow = "JavaScript";
        enqueue(landed, finalUrl, item.depth, key, true);
      }
      const depthLimit = Number(els.depth.value) || Infinity;
      if (item.depth < depthLimit && sameHost(new URL(finalUrl))) {
        for (const link of out.links) enqueue(link, finalUrl, item.depth + 1, key);
        if (els.assets.checked) for (const link of out.assets) enqueue(link, finalUrl, item.depth + 1, key);
      }
    }
  }
  rows.push(row);

  // Every address in the middle of a chain is an old address too, so it gets
  // its own row: a redirect plan needs a rule for /b as well as for /a.
  for (let i = 1; i < hops.length - 1; i += 1) {
    const middle = normalise(hops[i].url, key);
    if (!middle || seen.has(middle)) continue;
    seen.add(middle);
    const rest = hops.slice(i);
    rows.push({
      url: middle,
      hops: rest,
      redirects: rest.filter((h, j) => j < rest.length - 1 && !isBrowserUpgrade(h) && (h.statusCode >= 300 && h.statusCode < 400)).length,
      browserUpgrade: rest.some(isBrowserUpgrade),
      finalUrl,
      finalStatus: row.finalStatus,
      error,
      from: key,
      source: (hubspotInfo(rest[0]) || {}).label || "",
      metaRefresh: "",
      clientHow: ""
    });
  }
}

async function worker() {
  while (!stopped) {
    while (paused && !stopped) await sleep(200);
    if (stopped) return;
    const item = queue.shift();
    if (item && els.robots.checked && robotsBlocked(item.url)) {
      blocked += 1;
      continue;
    }
    if (!item) {
      if (active === 0) return;
      await sleep(60);
      continue;
    }
    active += 1;
    try {
      await check(item);
    } catch (e) {
      rows.push({ url: item.url, hops: [{ url: item.url, statusCode: null, responseHeaders: [] }], redirects: 0, finalUrl: item.url, finalStatus: null, error: (e && e.message) || "Failed", from: item.from, source: "", metaRefresh: "", clientHow: "" });
    }
    active -= 1;
    progress();
    scheduleRender();
    await sleep(DELAY_MS);
  }
}

function progress(done) {
  const redirects = rows.filter(isRedirect).length;
  const total = rows.length + queue.length + active;
  els.headline.textContent = rows.length
    ? `${redirects} redirect${redirects === 1 ? "" : "s"} found`
    : done ? "Nothing to check" : "Scanning…";
  els.bar.style.width = total ? `${Math.round((rows.length / total) * 100)}%` : "0%";
  els.progress.textContent = done
    ? `${done} Checked ${rows.length} address${rows.length === 1 ? "" : "es"}.`
    : `Checked ${rows.length} of about ${total}…`;
}

async function startScan() {
  if (!origin || running) return;
  rows = [];
  seen = new Set();
  queue = [];
  stopped = false;
  running = true;
  els.start.disabled = true;
  els.stop.disabled = false;
  els.exportGeneric.disabled = true;
  els.exportHubspot.disabled = true;
  els.note.hidden = true;
  scheduleRender();
  els.hero.dataset.state = "busy";
  els.headline.textContent = "Scanning…";
  els.progress.textContent = "Starting…";
  els.bar.style.width = "0%";
  blocked = 0;
  paused = false;
  els.pause.disabled = false;
  els.pause.textContent = "Pause";
  // The landing page decides the site: example.com may land on www.example.com.
  const startHref = params.get("start");
  try {
    const landing = await fetch(startHref, { cache: "no-store", credentials: "omit" });
    landing.body?.cancel().catch(() => {});
    const landed = new URL(landing.url);
    if (/^https?:$/.test(landed.protocol)) origin = landed;
  } catch {
    /* keep the address that was given */
  }
  els.site.textContent = origin.origin;
  robotRules = [];
  const robots = await fetchText(new URL("/robots.txt", origin).href);
  if (els.robots.checked) robotRules = parseRobots(robots);
  enqueue(startHref, origin, 0, "start", true);
  enqueue("/", origin, 0, "start");
  if (els.sitemap.checked) {
    els.progress.textContent = "Reading the sitemap…";
    await seedFromSitemaps(robots);
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  running = false;
  els.start.disabled = false;
  els.stop.disabled = true;
  els.pause.disabled = true;
  const max = Number(els.max.value);
  const capped = max && seen.size >= max && !stopped ? " Stopped at the page limit." : "";
  chrome.runtime.sendMessage({ type: "render-close" }).catch(() => {});
  els.hero.dataset.state = stopped ? "idle" : "done";
  progress(stopped ? "Stopped." : "Done.");
  els.progress.textContent += capped;
  if (blocked) els.progress.textContent += ` ${blocked} blocked by robots.txt, not checked.`;
  els.exportGeneric.disabled = rows.length === 0;
  els.exportHubspot.disabled = rows.length === 0;
  scheduleRender();
}

els.start.addEventListener("click", startScan);
els.pause.addEventListener("click", () => {
  paused = !paused;
  els.pause.textContent = paused ? "Resume" : "Pause";
  els.progress.textContent = paused ? `Paused at ${rows.length} checked.` : "Resuming…";
});
els.stop.addEventListener("click", () => {
  stopped = true;
  paused = false;
  queue = [];
});

// ---- table --------------------------------------------------------------------

const isRedirect = (r) => r.redirects > 0 || Boolean(r.metaRefresh);
const isChain = (r) => r.redirects > 1;
const isProblem = (r) => Boolean(r.error) || r.finalStatus >= 400 || r.finalStatus === null;
const FILTERS = { all: () => true, redirects: isRedirect, chains: isChain, problems: isProblem };

function state(code, error) {
  if (error) return "error";
  if (code >= 300 && code < 400) return "redirect";
  if (code >= 200 && code < 300) return "ok";
  if (code >= 400) return "error";
  return "";
}

function codeCell(code, error) {
  const td = document.createElement("td");
  const span = document.createElement("span");
  span.className = "code";
  span.dataset.state = state(code, error);
  span.textContent = error ? "ERR" : code || "…";
  if (error) span.title = error;
  td.append(span);
  return td;
}

function textCell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function path(url) {
  try {
    const u = new URL(url);
    return u.host === origin.host ? u.pathname + u.search : u.href;
  } catch {
    return url;
  }
}

const severity = (r) => (isProblem(r) ? 0 : isChain(r) ? 1 : isRedirect(r) ? 2 : 3);

function render() {
  renderQueued = false;
  const needle = els.search.value.trim().toLowerCase();
  for (const button of els.filters) {
    const name = button.dataset.filter;
    button.querySelector(".n").textContent = String(rows.filter(FILTERS[name]).length);
    button.setAttribute("aria-pressed", String(name === filter));
  }
  const shown = rows
    .filter(FILTERS[filter])
    .filter((r) => !needle || r.url.toLowerCase().includes(needle) || r.finalUrl.toLowerCase().includes(needle))
    .sort((a, b) => severity(a) - severity(b));
  const LIMIT = 1500;
  const frag = document.createDocumentFragment();
  for (const r of shown.slice(0, LIMIT)) {
    const tr = document.createElement("tr");
    tr.dataset.kind = isProblem(r) ? "problem" : isRedirect(r) ? "redirect" : "ok";
    tr.append(codeCell(r.hops[0].statusCode, ""));
    const addr = textCell(path(r.url), "url");
    addr.title = r.url;
    tr.append(addr);

    const goes = document.createElement("td");
    const box = document.createElement("div");
    box.className = "goes";
    if (r.metaRefresh || r.finalUrl !== r.url || r.error || isProblem(r)) {
      const line = document.createElement("span");
      line.className = "arrow";
      const target = document.createElement("span");
      target.className = "url";
      target.style.cssText = "font:13px ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all";
      target.textContent = r.metaRefresh ? path(r.metaRefresh) : r.finalUrl === r.url ? "" : path(r.finalUrl);
      target.title = r.finalUrl;
      if (!target.textContent) line.className = "";
      line.append(target);
      line.append(codeCell(r.finalStatus, r.error).firstChild);
      box.append(line);
      const notes = [];
      if (r.redirects > 1) notes.push(`${r.redirects} hops in a row`);
      if (r.browserUpgrade) notes.push("Chrome switched to HTTPS itself (HSTS), the server was not asked");
      if (r.hops[0].unknown) notes.push("redirect code not captured");
      if (r.metaRefresh) notes.push(`${r.clientHow || "meta refresh"} redirect in the page`);
      if (r.error) notes.push(r.error);
      if (notes.length) {
        const small = document.createElement("small");
        small.textContent = notes.join(" · ");
        box.append(small);
      }
    } else {
      const dash = document.createElement("span");
      dash.className = "dash";
      dash.textContent = "Answers directly";
      box.append(dash);
    }
    goes.append(box);
    tr.append(goes);

    const source = document.createElement("td");
    if (r.source) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = r.source;
      source.append(tag);
    }
    tr.append(source);
    tr.append(textCell(r.from === "start" || r.from === "sitemap" ? r.from : path(r.from), "found"));
    frag.append(tr);
  }
  els.rows.replaceChildren(frag);
  els.empty.hidden = shown.length > 0;
  const strong = els.empty.querySelector("strong");
  const span = els.empty.querySelector("span");
  if (rows.length && !shown.length) {
    strong.textContent = filter === "all" ? "Nothing matches" : "None found";
    span.textContent = filter === "all" ? "Try a different search." : "Nothing in this group, which is good news.";
  } else if (running) {
    strong.textContent = "Scanning…";
    span.textContent = "Results appear here as they come in.";
  } else {
    strong.textContent = "No results yet";
    span.textContent = "Press Start scan.";
  }
  if (shown.length > LIMIT) {
    els.note.hidden = false;
    els.note.textContent = `Showing the first ${LIMIT} of ${shown.length} rows. Exports include everything.`;
  } else if (els.note.textContent.startsWith("Showing")) {
    els.note.hidden = true;
  }
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(render, 250);
}

for (const button of els.filters) {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    render();
  });
}
els.search.addEventListener("input", render);

// ---- exports ------------------------------------------------------------------

function csvCell(value) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csv = (lines) => lines.map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const stamp = () => `${origin.hostname}-${new Date().toISOString().slice(0, 10)}`;

els.exportGeneric.addEventListener("click", () => {
  const lines = [["address", "first_status", "redirects", "ends_at", "final_status", "error", "chain", "source", "client_redirect_to", "found_on"]];
  for (const r of rows) {
    lines.push([
      r.url, r.hops[0].statusCode ?? "", r.redirects, r.finalUrl, r.finalStatus ?? "", r.error,
      r.hops.map((h) => `${h.statusCode ?? "?"} ${h.url}`).join(" > "), r.source, r.metaRefresh, r.from
    ]);
  }
  download(`rediradar-${stamp()}.csv`, csv(lines));
});

// Same layout as the redirect plans made by hand for HubSpot: every cell
// quoted, the old address in full, a target path on the same host, a very high
// priority number (so nothing outranks existing rules) and the "ignore" boxes
// ticked. Every chain is flattened to its final address; a row HubSpot would
// reject (over 140 characters) is left out and counted, because one bad row
// blocks the whole import.
const HUBSPOT_HEADER = ["Original URL", "Redirect to", "Redirect type", "Redirect style", "Priority", "Match query strings", "Ignore trailing slash", "Ignore protocol", "Disable if page exists", "Note"];
const HUBSPOT_PRIORITY = "1000000300";
const HUBSPOT_MAX_ROWS = 500;
const HUBSPOT_MAX_URL = 140;

const quoted = (lines) => lines.map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n") + "\r\n";

els.exportHubspot.addEventListener("click", () => {
  const note = els.hsNote.value.trim() || `Redirect plan ${origin.hostname}`;
  const entries = [];
  let tooLong = 0;
  for (const r of rows) {
    const status = r.hops[0].statusCode;
    if (!r.redirects || r.error || !(r.finalStatus >= 200 && r.finalStatus < 300)) continue;
    const to = path(r.finalUrl);
    if (r.url === r.finalUrl) continue;
    if (r.url.length > HUBSPOT_MAX_URL || to.length > HUBSPOT_MAX_URL) {
      tooLong += 1;
      continue;
    }
    const style = status === 302 || status === 303 || status === 307 ? 302 : 301;
    entries.push([r.url, to, "STANDARD", style, HUBSPOT_PRIORITY, "FALSE", "TRUE", "TRUE", "TRUE", note]);
  }
  if (!entries.length) {
    els.note.hidden = false;
    els.note.textContent = "No redirects to export: nothing redirected to a working page.";
    return;
  }
  const clientSide = rows.filter((r) => r.metaRefresh && !r.redirects).length;
  const parts = Math.ceil(entries.length / HUBSPOT_MAX_ROWS);
  for (let i = 0; i < parts; i += 1) {
    const chunk = entries.slice(i * HUBSPOT_MAX_ROWS, (i + 1) * HUBSPOT_MAX_ROWS);
    download(`hubspot-redirects-${stamp()}${parts > 1 ? `-part${i + 1}` : ""}.csv`, quoted([HUBSPOT_HEADER, ...chunk]));
  }
  els.note.hidden = false;
  els.note.textContent = `${entries.length} redirect${entries.length === 1 ? "" : "s"} exported${parts > 1 ? ` in ${parts} files (HubSpot imports 500 at a time)` : ""}.${tooLong ? ` ${tooLong} left out: an address over 140 characters, which HubSpot rejects.` : ""}${clientSide ? ` ${clientSide} page${clientSide === 1 ? "" : "s"} redirect with meta refresh or JavaScript: they are real pages, so a HubSpot rule would stay switched off. Not exported.` : ""}`;
});

render();
