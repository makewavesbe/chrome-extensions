(() => {
  const bridgeKey = Symbol.for("eventloom.liveBridge.v1");
  const sharedKey = Symbol.for("eventloom.wrappers.v1");
  const state = window[bridgeKey] || { layers: new Map() };
  window[bridgeKey] = state;
  // Outlives a stop: every wrapper Eventloom ever installed on this page, with
  // what it replaced, and the entries currently being pushed through one.
  const shared = window[sharedKey] || {
    wrappers: new WeakMap(),
    inFlight: new Set()
  };
  window[sharedKey] = shared;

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
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
    }
    if (typeof value !== "object") return String(value);
    // Only the ancestors of this value count: an object reached twice
    // through siblings (items: [item, item]) is shared, not circular.
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    try {
      return serialiseChildren(value, seen, depth);
    } finally {
      seen.delete(value);
    }
  }

  function serialiseChildren(value, seen, depth) {
    const isArguments =
      Object.prototype.toString.call(value) === "[object Arguments]";
    if (Array.isArray(value) || isArguments) {
      return Array.from(value)
        .slice(0, 200)
        .map((item) => {
          try {
            return serialise(item, seen, depth + 1);
          } catch {
            return "[Unreadable]";
          }
        });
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

  // Runs inside the page's own push: it must never throw into the page.
  function emit(layer, entry) {
    try {
      let serialised;
      try {
        serialised = serialise(entry);
      } catch {
        serialised = "[Unreadable]";
      }
      const detail = JSON.stringify({
        source: "eventloom",
        layer,
        entry: serialised,
        timestamp: Date.now()
      });
      document.dispatchEvent(new CustomEvent("eventloom:push", { detail }));
    } catch {
      // Capture loses this entry; the page's push already succeeded.
    }
  }

  function createWrapper(name, original) {
    return new Proxy(original, {
      apply(target, thisArg, args) {
        // When the page wraps our wrapper (GTM replaces push) and Eventloom
        // wraps again on a rescan, one push passes several wrappers; only the
        // outermost one emits. A stopped bridge leaves wrappers inert.
        let fresh = [];
        try {
          fresh = Array.from(args).filter((entry) => !shared.inFlight.has(entry));
          fresh.forEach((entry) => shared.inFlight.add(entry));
        } catch {
          fresh = [];
        }
        let result;
        try {
          result = Reflect.apply(target, thisArg, args);
        } finally {
          try {
            fresh.forEach((entry) => shared.inFlight.delete(entry));
          } catch {
            // Never let bookkeeping break the page's push.
          }
        }
        if (window[bridgeKey]) {
          for (const entry of fresh) emit(name, entry);
        }
        return result;
      }
    });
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

    // Never wrap one of our own wrappers: adopt it so Stop can restore it.
    const known = shared.wrappers.get(layer.push);
    if (known) {
      state.layers.set(name, known);
      continue;
    }

    const original = layer.push;
    const hadOwn = Object.prototype.hasOwnProperty.call(layer, "push");
    const wrapped = createWrapper(name, original);

    try {
      layer.push = wrapped;
      const record = { layer, original, wrapped, hadOwn };
      shared.wrappers.set(wrapped, record);
      // An earlier wrapper deeper in the page's chain stays there, inert for
      // duplicates; Stop restores the one this layer exposes now.
      state.layers.set(name, record);
    } catch {
      // Frozen page globals are readable but intentionally not patchable.
    }
  }
})();
