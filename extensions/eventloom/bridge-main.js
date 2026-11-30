(() => {
  const bridgeKey = Symbol.for("eventloom.liveBridge.v1");
  const state = window[bridgeKey] || { layers: new Map() };
  window[bridgeKey] = state;

  function serialise(value, seen = new WeakSet(), depth = 0) {
    if (value === null || value === undefined) return value ?? null;
    if (typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : String(value);
    }
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "function") return "[Function]";
    if (typeof value === "symbol") return String(value);
    if (depth > 7) return "[Max depth]";
    if (typeof Node !== "undefined" && value instanceof Node) {
      return `[${value.nodeName || "Node"}]`;
    }
    if (value instanceof Date) return value.toISOString();
    if (typeof value !== "object") return String(value);
    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    const isArguments =
      Object.prototype.toString.call(value) === "[object Arguments]";
    if (Array.isArray(value) || isArguments) {
      return Array.from(value)
        .slice(0, 200)
        .map((item) => serialise(item, seen, depth + 1));
    }

    const output = {};
    for (const key of Object.keys(value).slice(0, 120)) {
      try {
        output[key] = serialise(value[key], seen, depth + 1);
      } catch {
        output[key] = "[Unreadable]";
      }
    }
    return output;
  }

  function layerNames() {
    const names = new Set(["dataLayer"]);
    for (const script of document.scripts) {
      try {
        const url = new URL(script.src);
        const customName = url.searchParams.get("l");
        if (customName) names.add(customName);
      } catch {
        // Inline and relative scripts may not parse as absolute URLs.
      }
    }
    for (const name of Object.getOwnPropertyNames(window)) {
      if (/datalayer/i.test(name)) names.add(name);
    }
    return [...names];
  }

  function emit(layer, entry) {
    const detail = JSON.stringify({
      source: "eventloom",
      layer,
      entry: serialise(entry),
      timestamp: Date.now()
    });
    document.dispatchEvent(new CustomEvent("eventloom:push", { detail }));
  }

  for (const name of layerNames()) {
    let layer;
    try {
      layer = window[name];
    } catch {
      continue;
    }
    if (!Array.isArray(layer) || typeof layer.push !== "function") continue;

    const existing = state.layers.get(name);
    if (existing && layer.push === existing.wrapped) continue;
    if (existing) state.layers.delete(name);

    const original = layer.push;
    const wrapped = new Proxy(original, {
      apply(target, thisArg, args) {
        const result = Reflect.apply(target, thisArg, args);
        for (const entry of args) emit(name, entry);
        return result;
      }
    });

    try {
      layer.push = wrapped;
      state.layers.set(name, { layer, original, wrapped });
    } catch {
      // Frozen page globals are readable but intentionally not patchable.
    }
  }
})();
