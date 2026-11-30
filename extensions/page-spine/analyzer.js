(function (root) {
  function analyzeHeadings(headings) {
    const analyzed = headings.map((heading) => ({
      ...heading,
      issues: []
    }));
    const visible = analyzed.filter((heading) => !heading.hidden);
    const globalIssues = [];

    visible.forEach((heading) => {
      if (!heading.text) {
        heading.issues.push("Empty heading");
      }
    });

    const h1s = visible.filter((heading) => heading.level === 1);
    if (h1s.length === 0) {
      globalIssues.push("Missing H1");
    } else if (h1s.length > 1) {
      h1s.slice(1).forEach((heading) => {
        heading.issues.push("Additional H1");
      });
    }

    if (visible.length && visible[0].level > 1) {
      visible[0].issues.push(`Outline starts at H${visible[0].level}`);
    }

    let previous = null;
    visible.forEach((heading) => {
      if (previous && heading.level > previous.level + 1) {
        heading.issues.push(
          `Skipped from H${previous.level} to H${heading.level}`
        );
      }
      previous = heading;
    });

    const issueCount =
      globalIssues.length +
      analyzed.reduce((total, heading) => total + heading.issues.length, 0);

    return {
      headings: analyzed,
      globalIssues,
      issueCount,
      totalCount: analyzed.length,
      visibleCount: visible.length
    };
  }

  const api = { analyzeHeadings };
  root.PageSpineAnalyzer = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
