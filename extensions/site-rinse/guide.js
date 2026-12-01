// Shared by every MakeWaves extension page; each folder carries its own copy.
// Adds a "?" button to the hero. It opens a short "how it works" sheet with a
// "Show me around" button that walks a spotlight over the real controls.
// The words live in the page itself: <script type="application/json" id="guide">
// { "title", "lead", "steps": [text], "tour": [{ "target", "title", "text" }] }
// "target" is a CSS selector list; the first visible match is lit, and a step
// whose target is not on screen right now is skipped.
(() => {
  const SEEN_KEY = "mw-guide-seen";

  function readGuide() {
    const source = document.getElementById("guide");
    if (!source) return null;
    try {
      const guide = JSON.parse(source.textContent);
      return guide && typeof guide.title === "string" ? guide : null;
    } catch (error) {
      console.error("guide.js: the #guide block is not valid JSON.", error);
      return null;
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function seen() {
    try {
      return localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      return true;
    }
  }

  function markSeen(button) {
    button.classList.remove("is-new");
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Storage is unavailable; the hint simply shows again next time.
    }
  }

  function visibleTarget(selector) {
    let nodes;
    try {
      nodes = document.querySelectorAll(selector);
    } catch {
      console.error(`guide.js: bad tour selector "${selector}".`);
      return null;
    }
    for (const node of nodes) {
      if (node.closest("[hidden], dialog")) continue;
      const box = node.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) return node;
    }
    return null;
  }

  function buildSheet(guide, startTour) {
    const sheet = el("dialog", "guide-sheet");
    sheet.setAttribute("aria-labelledby", "guide-title");
    const head = el("div", "guide-head");
    const title = el("h2", "guide-title", guide.title);
    title.id = "guide-title";
    const close = el("button", "guide-x");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    close.addEventListener("click", () => sheet.close());
    head.append(title, close);
    sheet.append(head);
    if (guide.lead) sheet.append(el("p", "guide-lead", guide.lead));
    if (Array.isArray(guide.steps) && guide.steps.length) {
      const list = el("ol", "guide-steps");
      for (const step of guide.steps) list.append(el("li", "", step));
      sheet.append(list);
    }
    if (guide.note) sheet.append(el("p", "guide-note", guide.note));
    const actions = el("div", "guide-actions");
    if (Array.isArray(guide.tour) && guide.tour.length) {
      const tour = el("button", "guide-primary", "Show me around");
      tour.type = "button";
      tour.addEventListener("click", () => {
        sheet.close();
        startTour();
      });
      actions.append(tour);
    }
    const done = el("button", "guide-secondary", "Got it");
    done.type = "button";
    done.addEventListener("click", () => sheet.close());
    actions.append(done);
    sheet.append(actions);
    // A click on the dimmed area outside the sheet closes it.
    sheet.addEventListener("click", (event) => {
      if (event.target === sheet) sheet.close();
    });
    document.body.append(sheet);
    return sheet;
  }

  function buildTour(guide, helpButton) {
    const layer = el("dialog", "tour");
    layer.setAttribute("aria-label", `${guide.title}: tour`);
    const hole = el("div", "tour-hole");
    hole.setAttribute("aria-hidden", "true");
    const card = el("div", "tour-card");
    const count = el("p", "tour-count");
    const title = el("h2", "tour-title");
    title.id = "tour-title";
    const text = el("p", "tour-text");
    text.id = "tour-text";
    const nav = el("div", "tour-nav");
    const skip = el("button", "tour-skip", "Skip");
    const back = el("button", "guide-secondary", "Back");
    const next = el("button", "guide-primary", "Next");
    for (const button of [skip, back, next]) button.type = "button";
    nav.append(skip, back, next);
    card.append(count, title, text, nav);
    card.setAttribute("aria-live", "polite");
    layer.setAttribute("aria-describedby", "tour-text");
    layer.append(hole, card);
    document.body.append(layer);

    let steps = [];
    let index = 0;
    let lit = null;

    function place() {
      if (!lit) return;
      const pad = 4;
      const box = lit.getBoundingClientRect();
      const width = window.innerWidth;
      const height = window.innerHeight;
      const left = Math.max(4, box.left - pad);
      const top = Math.max(4, box.top - pad);
      const right = Math.min(width - 4, box.right + pad);
      const bottom = Math.min(height - 4, box.bottom + pad);
      hole.style.transform = `translate(${left}px, ${top}px)`;
      hole.style.width = `${right - left}px`;
      hole.style.height = `${bottom - top}px`;
      // The card sits on the side of the lit area with more room.
      const cardHeight = card.offsetHeight;
      const below = height - bottom;
      const gap = 10;
      let y;
      if (below >= cardHeight + gap * 2 || below >= top) {
        y = Math.min(bottom + gap, height - cardHeight - gap);
      } else {
        y = Math.max(gap, top - gap - cardHeight);
      }
      card.style.transform = `translateY(${Math.round(y)}px)`;
    }

    function show(nextIndex) {
      index = nextIndex;
      const step = steps[index];
      lit = step.node;
      // Bring the target into view inside the scrolling column first.
      lit.scrollIntoView({ block: "nearest", behavior: "instant" });
      count.textContent = `${index + 1} of ${steps.length}`;
      title.textContent = step.title || "";
      text.textContent = step.text || "";
      back.hidden = index === 0;
      next.textContent = index === steps.length - 1 ? "Done" : "Next";
      card.classList.remove("is-stepping");
      void card.offsetWidth;
      card.classList.add("is-stepping");
      place();
      next.focus();
    }

    function end() {
      if (layer.open) layer.close();
    }

    layer.addEventListener("close", () => {
      lit = null;
      layer.classList.remove("is-ready");
      helpButton.focus();
    });
    skip.addEventListener("click", end);
    back.addEventListener("click", () => index > 0 && show(index - 1));
    next.addEventListener("click", () =>
      index < steps.length - 1 ? show(index + 1) : end()
    );
    layer.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        next.click();
      } else if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        show(index - 1);
      }
    });
    window.addEventListener("resize", place);

    return function start() {
      steps = (guide.tour || [])
        .map((step) => ({ ...step, node: visibleTarget(step.target) }))
        .filter((step) => step.node);
      if (!steps.length) return;
      layer.showModal();
      show(0);
      // The first placement lands without motion; later steps glide.
      requestAnimationFrame(() => layer.classList.add("is-ready"));
    };
  }

  function addHelp() {
    const top = document.querySelector(".hero-top");
    const guide = readGuide();
    if (!top || !guide || top.querySelector(".hero-help")) return;

    const button = el("button", "hero-help");
    button.type = "button";
    button.setAttribute("aria-label", `How ${guide.name || "this"} works`);
    button.title = "How it works";
    button.setAttribute("aria-haspopup", "dialog");
    button.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/>' +
      '<path d="M9.7 9.6a2.4 2.4 0 0 1 4.6.9c0 1.6-2.3 2-2.3 3.4"/>' +
      '<circle cx="12" cy="16.9" r="0.4" fill="currentColor"/></svg>';

    const startTour = buildTour(guide, button);
    let sheet = null;
    button.addEventListener("click", () => {
      markSeen(button);
      sheet = sheet || buildSheet(guide, startTour);
      sheet.showModal();
      sheet.querySelector(".guide-primary, .guide-secondary")?.focus();
    });

    if (!seen()) button.classList.add("is-new");
    const pin = top.querySelector(".hero-pin");
    top.insertBefore(button, pin || null);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addHelp, { once: true });
  } else {
    addHelp();
  }
})();
