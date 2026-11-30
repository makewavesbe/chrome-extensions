(() => {
  const CATEGORY_ORDER = [
    "Platform",
    "Framework",
    "Analytics",
    "Consent",
    "Marketing",
    "Infrastructure",
    "Fonts"
  ];

  function normalizeContext(context = {}) {
    const normalized = {};
    const sources = [
      "urls",
      "metaGenerators",
      "metaNames",
      "markers",
      "cookies",
      "globals",
      "tagIds",
      "fontFamilies",
      "scriptIds",
      "bodyClasses"
    ];

    for (const source of sources) {
      normalized[source] = Array.isArray(context[source])
        ? context[source]
            .filter((value) => typeof value === "string")
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
    }
    return normalized;
  }

  function displayValue(value) {
    const compact = value.replace(/\s+/g, " ").trim();
    try {
      const url = new URL(compact);
      if (["http:", "https:"].includes(url.protocol)) {
        return `${url.hostname}${url.pathname}`;
      }
    } catch {
      // Non-URL evidence is displayed as a compact marker.
    }
    if (compact.length <= 92) return compact;
    return `${compact.slice(0, 89)}…`;
  }

  function combineConfidence(weights) {
    const remaining = weights.reduce(
      (value, weight) => value * (1 - Math.min(100, weight) / 100),
      1
    );
    return Math.min(100, Math.round((1 - remaining) * 100));
  }

  function detectTechnologies(
    context,
    signatures = globalThis.StackprintSignatures || []
  ) {
    const normalized = normalizeContext(context);
    const detections = [];

    for (const technology of signatures) {
      const matches = [];

      for (const rule of technology.rules || []) {
        const values = normalized[rule.source] || [];
        let matcher;
        try {
          matcher = new RegExp(rule.pattern, "i");
        } catch {
          continue;
        }

        const value = values.find((candidate) => matcher.test(candidate));
        if (!value) continue;
        matches.push({
          label: rule.evidence,
          value: displayValue(value),
          weight: Number(rule.weight) || 0
        });
      }

      const confidence = combineConfidence(matches.map(({ weight }) => weight));
      const threshold = Number(technology.threshold) || 55;
      if (confidence < threshold) continue;

      const evidence = [];
      const seenEvidence = new Set();
      for (const match of matches) {
        const key = `${match.label}\u0000${match.value}`;
        if (seenEvidence.has(key)) continue;
        seenEvidence.add(key);
        evidence.push({
          label: match.label,
          value: match.value
        });
      }

      detections.push({
        id: technology.id,
        name: technology.name,
        category: technology.category,
        summary: technology.summary,
        confidence,
        evidence: evidence.slice(0, 4)
      });
    }

    return detections.sort((a, b) => {
      const categoryDifference =
        CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
      if (categoryDifference) return categoryDifference;
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return a.name.localeCompare(b.name);
    });
  }

  globalThis.StackprintEngine = Object.freeze({
    CATEGORY_ORDER,
    detectTechnologies,
    normalizeContext
  });
})();
