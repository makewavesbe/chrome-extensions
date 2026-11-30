// Runs PageSpeed Insights through Google's API (no pagespeed.web.dev tab) and
// turns the two Lighthouse results into the same snapshot a captured tab
// gives. Runs in the service worker; also loaded by Node tests.
(() => {
  const ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
  const CATEGORIES = ["PERFORMANCE", "ACCESSIBILITY", "BEST_PRACTICES", "SEO"];
  const STRATEGIES = ["mobile", "desktop"];

  function requestUrl(url, strategy, key) {
    const params = new URLSearchParams({ url, strategy });
    for (const category of CATEGORIES) params.append("category", category);
    if (key) params.set("key", key);
    return `${ENDPOINT}?${params}`;
  }

  function friendlyError(status, message) {
    if (status === 429) {
      return "Google's PageSpeed quota is used up. Add your own free API key in Settings (the shared one runs out every day).";
    }
    if (status === 400 && /key/i.test(message)) return `That API key doesn't work: ${message}`;
    if (status === 403) return `The API key isn't allowed to use PageSpeed Insights: ${message}`;
    return message || `PageSpeed Insights answered ${status}`;
  }

  function snapshotFromResponses(url, responses, slimForm) {
    const forms = {};
    let lighthouseVersion = "";
    let testedUrl = url;
    for (const json of responses) {
      const lhr = json?.lighthouseResult;
      if (!lhr) continue;
      if (lhr.runtimeError?.code && lhr.runtimeError.code !== "NO_ERROR") {
        throw new Error(`Lighthouse couldn't test the page: ${lhr.runtimeError.message || lhr.runtimeError.code}`);
      }
      const formFactor = lhr.configSettings?.formFactor;
      if (formFactor !== "mobile" && formFactor !== "desktop") continue;
      forms[formFactor] = slimForm(lhr);
      lighthouseVersion = lhr.lighthouseVersion || lighthouseVersion;
      testedUrl = lhr.requestedUrl || testedUrl;
    }
    if (!Object.keys(forms).length) throw new Error("PageSpeed Insights returned no results");
    return {
      analysisId: `api-${Date.now().toString(36)}`,
      testedUrl,
      lighthouseVersion,
      forms,
      psiUrl: "",
      via: "api"
    };
  }

  // Mobile and desktop run in parallel; each takes 20–60 seconds on Google's side.
  async function run(url, key, { fetchImpl = fetch, slimForm = globalThis.__pacenote?.slimForm } = {}) {
    const responses = await Promise.all(STRATEGIES.map(async (strategy) => {
      const response = await fetchImpl(requestUrl(url, strategy, key));
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(friendlyError(response.status, json?.error?.message || ""));
      return json;
    }));
    return snapshotFromResponses(url, responses, slimForm);
  }

  const api = { requestUrl, snapshotFromResponses, run, friendlyError };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    globalThis.PacenotePsiApi = api;
  }
})();
