// The tools Pacenote can merge into one run. PSI is read from the open tab;
// every other tool is imported from its own export file. To add a tool: write
// a reader that returns { testedUrl, fetchTime, form, metrics, checks } (see
// wpt.js), load it before this file, and add an entry here.
(() => {
  const TOOLS = [
    {
      id: "psi",
      label: "PageSpeed Insights",
      short: "PSI",
      about: "Lighthouse lab test on a simulated device and network"
    },
    {
      id: "wpt",
      label: "WebPageTest",
      short: "WPT",
      about: "page load in a real Chrome",
      timingsTitle: "Real-browser timings",
      importLabel: "Import WebPageTest JSON",
      importHint: "On the WebPageTest result page: Export → Download JSON",
      accept: "application/json,.json",
      read: (json) => globalThis.PacenoteWpt.fromExport(json),
      testId: (snapshot) => snapshot.testId
    }
  ];

  const byId = Object.fromEntries(TOOLS.map((tool) => [tool.id, tool]));

  globalThis.PacenoteSources = {
    TOOLS,
    importable: TOOLS.filter((tool) => typeof tool.read === "function"),
    get: (id) => byId[id] || { id, label: id, short: id.toUpperCase(), about: "" }
  };
})();
