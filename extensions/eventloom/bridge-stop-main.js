(() => {
  const bridgeKey = Symbol.for("eventloom.liveBridge.v1");
  const state = window[bridgeKey];
  if (!state) return;
  // Removing the state first makes every Eventloom wrapper inert, including
  // one the page has since wrapped and that cannot be unlinked.
  delete window[bridgeKey];

  for (const { layer, original, wrapped, hadOwn } of state.layers.values()) {
    try {
      if (layer.push !== wrapped) continue;
      // An inherited push (Array.prototype.push) must not come back as an own
      // property.
      if (hadOwn) {
        layer.push = original;
      } else {
        delete layer.push;
      }
    } catch {
      // A page may freeze or replace its data layer after capture starts.
    }
  }
  state.layers.clear();
})();
