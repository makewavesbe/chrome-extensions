(() => {
  const key = "__eventloomIsolatedBridgeV1";
  const state = globalThis[key];
  if (!state) return;
  document.removeEventListener("eventloom:push", state.handler);
  delete globalThis[key];
})();
