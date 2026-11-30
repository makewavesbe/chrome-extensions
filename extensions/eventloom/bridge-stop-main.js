(() => {
  const bridgeKey = Symbol.for("eventloom.liveBridge.v1");
  const state = window[bridgeKey];
  if (!state) return;

  for (const { layer, original, wrapped } of state.layers.values()) {
    try {
      if (layer.push === wrapped) layer.push = original;
    } catch {
      // A page may freeze or replace its data layer after capture starts.
    }
  }
  state.layers.clear();
  delete window[bridgeKey];
})();
