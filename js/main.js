/* =====================================================================
   MAIN SCRIPT
   ---------------------------------------------------------------------
   Plain JavaScript, no libraries. Loaded with "defer", so it runs after
   the HTML is parsed.

   Edit these two blocks to change behaviour or content:
     1. SETTINGS        timings and feel
     2. HERO            the landing intro timings and the lens flare's size
                        (the flare's look is set on <lens-flare> in index.html)

   Everything below them is the machinery:
     3.  Helpers
     4.  Navbar + gradual blur on scroll
     5.  Hero card: shrink on scroll, lens flare size, the rest card's sun,
         the cycling word in the title
     6.  3D tilt on hover (tool stack) + featured case study image rows
     7.  "See More" / "See Less" (experience, case studies list)
     8.  Testimonials slider
     9.  Entrance animations
     10. Preloader + landing intro (runs last; starts the entrance animations)
   ===================================================================== */


/* ---------------------------------------------------------------------
   1. SETTINGS
   --------------------------------------------------------------------- */
const SETTINGS = {
  // Preloader stays at least this long (ms), even if the page loads faster
  preloaderMinTime: 1200,

  // Testimonials rotate every … ms (paused while hovered or focused)
  testimonialDelay: 8000,

  // Navbar hides only after scrolling down this far (px)
  navHideAfter: 80,

  // Tool stack image tilt: maximum angle in degrees
  tiltMax: 5,

  // Featured case studies (XL): wait this long (ms) after the cursor lands on
  // an image before it grows, so sweeping across a row doesn't flicker.
  // The grow itself (0.7s) is set in main.css (--shot-ease).
  galleryHoverDelay: 80,
};


/* ---------------------------------------------------------------------
   2. HERO
   The landing page's intro and lens flare. Sizes and spacing of the card
   itself are tokens in css/tokens.css (--hero-card-*, --fs-hero-large…).
   The flare's look (sun position, layers, intensity) is set on the
   <lens-flare> element in index.html.
   --------------------------------------------------------------------- */
const HERO = {
  // Intro, in ms: flat blue → logo + bar → the blue settles into the card
  // → the sun blooms → the texts rise
  intro: {
    loaderDelay: 300,   // flat blue on its own before the logo + bar fade in
    settle: 1000,       // the blue settling into the card's frame
    bloom: 1800,        // the sun blooming (glow, then rays, then ghosts)
    textAfter: 600,     // the texts start this long after the bloom starts
    textStagger: 140,   // between logo, greeting, title and paragraph
  },

  // The cycling word in the title (the words themselves are data-words on
  // #hero-words in index.html). Tablets and desktop only; phones keep the first.
  words: {
    startAfter: 2500,   // after the texts start rising
    hold: 3000,         // each word stays this long
    change: 900,        // the glide from one word to the next
  },

  // Flare sizes are a share of the card's width. On tall, narrow screens
  // (phones) that would make it tiny, so it grows with the card's
  // height ÷ width, up to this many times its wide-screen size.
  flareMaxBoost: 2.2,

  // While the card shrinks on scroll, the sun stays put and the ghosts move
  // closer to it, so none of them get cut off by the card's bottom edge.
  // false = the ghosts stay where they are and the card simply crops them.
  flareFollowsShrink: true,
};


/* ---------------------------------------------------------------------
   3. HELPERS
   --------------------------------------------------------------------- */
const $  = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const root = document.documentElement;
const mqLarge = window.matchMedia("(min-width: 64rem)");
const mqReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const mqFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

/* Small event bus so modules can react to the preloader finishing */
const events = new EventTarget();


/* ---------------------------------------------------------------------
   4. NAVBAR + GRADUAL BLUR
   Sets data-nav on <html>, which the CSS reads:
     "top"     at the top of the page   → navbar shown, blur 100%
     "hidden"  while scrolling down     → navbar hidden, blur 90%
     "visible" while scrolling back up  → navbar shown, blur 120%
   Landing page only: data-hero="in" while one of the blue cards (the hero,
   which has its own logo, or the rest card at the end) is under the navbar
   area, "out" otherwise. The CSS hides the navbar and the blur while it is
   "in" (the blur's white tint would show as a band over the blue).
   --------------------------------------------------------------------- */
(function navOnScroll() {
  let lastY = window.scrollY;
  let ticking = false;
  const blueCards = $$("#hero-card, #rest-card");
  const navbar = $("#navbar");
  root.setAttribute("data-nav", "top");

  function heroState() {
    if (!blueCards.length) return;
    const navH = navbar ? navbar.offsetHeight : 0;
    const under = blueCards.some((card) => {
      const r = card.getBoundingClientRect();
      // The hero is cut from the bottom while it shrinks: use its visible edge
      const bottom = r.bottom - (parseFloat(card.style.getPropertyValue("--clip-b")) || 0);
      return r.top < navH && bottom > navH;
    });
    root.setAttribute("data-hero", under ? "in" : "out");
  }
  heroState();
  window.addEventListener("resize", heroState);

  function update() {
    heroState();
    const y = window.scrollY;
    if (y < SETTINGS.navHideAfter) {
      root.setAttribute("data-nav", "top");
    } else if (y > lastY + 4) {
      root.setAttribute("data-nav", "hidden");
    } else if (y < lastY - 4) {
      root.setAttribute("data-nav", "visible");
    }
    lastY = y;
    ticking = false;
  }

  window.addEventListener("scroll", () => {
    if (!ticking) { requestAnimationFrame(update); ticking = true; }
  }, { passive: true });

  // Keyboard users tabbing to the navbar should always see it
  $("#navbar")?.addEventListener("focusin", () => {
    if (root.getAttribute("data-nav") === "hidden") root.setAttribute("data-nav", "visible");
  });
})();


/* ---------------------------------------------------------------------
   5a. HERO CARD: SHRINK ON SCROLL
   The wrapper is as tall as the starting card and the card sits at its
   bottom. Over the first D pixels of scrolling (D = start height − compact
   height) the card's height shrinks by exactly the scroll amount, so its
   top stays at the top of the screen and its bottom moves up with the page.
   The title scales down from Hero/Large to Hero, the greeting follows it
   down, and the space under the text eases from --hero-pad-start to
   --hero-pad-end. The compact height is chosen so the shrink ends exactly
   when the top of the text reaches the logo zone at the top of the card
   (--hero-clear); from there the card scrolls away normally.

   Short screens (e.g. phones in landscape): the card never starts shorter
   than logo zone + text + padding, so the text never starts under the logo;
   the card then simply runs past the bottom of the screen. This part also
   applies with reduced motion (which skips only the shrinking).
   Reduced motion: none of this, the card simply scrolls with the page.
   --------------------------------------------------------------------- */
(function shrinkOnScroll() {
  const wrap = document.querySelector('.hero-card-wrap');
  const card = document.getElementById('hero-card');
  const title = document.getElementById('hero-title');
  const block = document.querySelector('.hero-card__content > .grid');
  const clear = document.getElementById('hero-clear');
  const flare = document.getElementById('hero-flare');
  if (!wrap || !card || !title || !block || !clear) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  // Custom properties come back resolved, e.g. "1.25rem" or "34px"
  const toPx = (value) => {
    const v = value.trim();
    return v.endsWith('rem') ? parseFloat(v) * rootPx() : parseFloat(v);
  };

  let startH = 0, distance = 0, endScale = 1, titleH = 0, padStart = 0, padEnd = 0;
  let last = '';

  function measure() {
    const cs = getComputedStyle(card);
    padStart = toPx(cs.getPropertyValue('--hero-pad-start'));

    // Starting height: the screen-based height from the CSS, or what the
    // content needs below the logo zone, whichever is taller. (The wrapper
    // also holds the margin above the card, in its padding.)
    wrap.style.removeProperty('--hero-card-start-h');
    wrap.style.removeProperty('--hero-shrink');
    const screenH = wrap.getBoundingClientRect().height - parseFloat(getComputedStyle(wrap).paddingTop);
    const neededH = clear.offsetHeight + block.offsetHeight + padStart;
    startH = Math.max(screenH, Math.ceil(neededH));
    if (startH > screenH) wrap.style.setProperty('--hero-card-start-h', startH + 'px');
    if (reduced) return; // no shrinking: the card keeps its starting height

    padEnd = toPx(cs.getPropertyValue('--hero-pad-end'));
    endScale = toPx(cs.getPropertyValue('--fs-hero-large-end')) / parseFloat(getComputedStyle(title).fontSize);

    // Layout sizes ignore transforms, so these are the full-size values
    titleH = title.offsetHeight;
    const blockEnd = block.offsetHeight - titleH * (1 - endScale);
    const endH = clear.offsetHeight + blockEnd + padEnd;
    distance = Math.max(0, startH - endH);
    // Room for the card to stick while it shrinks (see main.css, 6)
    wrap.style.setProperty('--hero-shrink', distance.toFixed(2) + 'px');
    last = '';
    update();
  }

  function update() {
    const p = distance ? Math.min(Math.max(window.scrollY / distance, 0), 1) : 0;
    const scale = 1 - p * (1 - endScale);
    const key = p.toFixed(4);
    if (key === last) return;
    last = key;
    card.style.setProperty('--clip-b', (p * distance).toFixed(2) + 'px');
    if (flare && HERO.flareFollowsShrink) flare.frameHeight = p > 0 ? startH - p * distance : null;
    card.style.setProperty('--title-scale', scale.toFixed(4));
    card.style.setProperty('--lift', (titleH * (1 - scale)).toFixed(2) + 'px');
    card.style.setProperty('--pad-b', (padStart + (padEnd - padStart) * p).toFixed(2) + 'px');
  }

  window.addEventListener('resize', measure);
  if (document.fonts) document.fonts.ready.then(measure);
  measure();
  if (reduced) return;

  // Straight in the scroll event (it fires once per frame, before painting),
  // so the update lands in the same frame as the scroll
  window.addEventListener('scroll', update, { passive: true });
})();


/* ---------------------------------------------------------------------
   5b. LENS FLARE SIZE (hero + rest card)
   The flare's sizes are a share of the card's width. On tall, narrow
   screens it grows with the screen's height ÷ the card's width (up to
   HERO.flareMaxBoost), so on a phone it reads about as strongly as on a
   wide screen. The scale="" written in index.html is the wide-screen size.
   --------------------------------------------------------------------- */
(function flareSize() {
  $$("#hero-flare, #rest-flare").forEach((flare) => {
    const base = parseFloat(flare.getAttribute("scale")) || 1;
    let lastW = 0;
    function fit() {
      const w = flare.getBoundingClientRect().width;
      // Only when the width changes: on phones the height changes all the
      // time while scrolling (the address bar slides in and out), and
      // re-sizing the flare then would make it pulse.
      if (!w || w === lastW) return;
      lastW = w;
      const boost = Math.min(Math.max(window.innerHeight / w, 1), HERO.flareMaxBoost);
      flare.setAttribute("scale", (base * boost).toFixed(3));
    }
    fit();
    window.addEventListener("resize", fit);
  });
})();


/* ---------------------------------------------------------------------
   5c. HERO TITLE: THE CYCLING WORD
   "I make digital ___ that work like art": loops through data-words on
   tablets and desktop, starting a moment after the intro. Pauses while the
   hero is off screen or the tab is hidden. Phones keep the first word.
   Reduced motion: the words crossfade in place (CSS).
   --------------------------------------------------------------------- */
(function heroWords() {
  const box = $("#hero-words");
  if (!box) return;
  const W = HERO.words;
  const words = (box.dataset.words || "").split(",").map((w) => w.trim()).filter(Boolean);
  if (words.length < 2) return;
  const mqWide = window.matchMedia("(min-width: 48rem)");

  // One element per word (textContent: the words are text, never markup)
  box.textContent = "";
  const els = words.map((w, i) => {
    const el = document.createElement("span");
    el.className = "hero-words__word" + (i === 0 ? " is-current" : "");
    el.textContent = w;
    box.appendChild(el);
    return el;
  });
  box.style.setProperty("--word-change", W.change + "ms");

  let i = 0, timer = 0, started = false, onScreen = true;

  function show(next) {
    const prev = els[i];
    prev.classList.remove("is-current");
    prev.classList.add("is-leaving");
    els[next].classList.remove("is-reset", "is-leaving");
    els[next].classList.add("is-current");
    i = next;
    // Once it has left, send the old word back down to wait, unseen
    setTimeout(() => {
      prev.classList.add("is-reset");
      prev.classList.remove("is-leaving");
    }, W.change);
  }

  const canRun = () => started && onScreen && !document.hidden && mqWide.matches;
  function schedule(delay) {
    clearTimeout(timer);
    if (!canRun()) return;
    timer = setTimeout(() => {
      if (!canRun()) return;
      show((i + 1) % els.length);
      schedule(W.hold + W.change);
    }, delay);
  }

  // Phones: back to the first word
  mqWide.addEventListener("change", () => {
    if (!mqWide.matches && i !== 0) {
      els.forEach((el) => el.classList.remove("is-current", "is-leaving"));
      els[0].classList.add("is-current");
      i = 0;
    }
    schedule(W.hold);
  });
  document.addEventListener("visibilitychange", () => schedule(W.hold));
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      onScreen = entries[0].isIntersecting;
      schedule(W.hold);
    }).observe(box);
  }
  events.addEventListener("herotext", () => {
    started = true;
    schedule(W.startAfter);
  });
})();


/* ---------------------------------------------------------------------
   5d. REST CARD: THE SUN BLOOMS WHEN IT COMES INTO VIEW
   The second flare (end of the landing page) starts dark and blooms the
   first time the card's blue part is on screen. Reduced motion: it is
   simply there.
   --------------------------------------------------------------------- */
(function restSun() {
  const card = $("#rest-card");
  const flare = $("#rest-flare");
  if (!card || !flare) return;
  if (!("IntersectionObserver" in window) || mqReducedMotion.matches) { flare.bloom?.(0); return; }
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    flare.bloom?.(HERO.intro.bloom);
  }, { threshold: 0.55 });
  io.observe(card);
})();


/* ---------------------------------------------------------------------
   6. 3D TILT ON HOVER
   Any element with data-tilt (tool stack image).
   Mouse only; touch screens have no hover.
   --------------------------------------------------------------------- */
(function tiltOnHover() {
  if (!mqFinePointer.matches || mqReducedMotion.matches) return;

  $$("[data-tilt]").forEach((media) => {
    media.addEventListener("pointermove", (e) => {
      const r = media.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;   // -0.5 … 0.5
      const py = (e.clientY - r.top) / r.height - 0.5;
      media.classList.add("is-tilting");
      media.style.setProperty("--tilt-x", (px * 2 * SETTINGS.tiltMax).toFixed(2) + "deg");
      media.style.setProperty("--tilt-y", (-py * 2 * SETTINGS.tiltMax).toFixed(2) + "deg");
      media.style.setProperty("--tilt-scale", "1.02");
    });
    media.addEventListener("pointerleave", () => {
      media.classList.remove("is-tilting");
      media.style.setProperty("--tilt-x", "0deg");
      media.style.setProperty("--tilt-y", "0deg");
      media.style.setProperty("--tilt-scale", "1");
    });
  });
})();


/* ---------------------------------------------------------------------
   6b. FEATURED CASE STUDY IMAGE ROWS
   Each [data-gallery] holds 4 images; the .is-active one is wide and in
   colour (CSS, XL only). Hovering (mouse/pen) or keyboard-focusing an image
   makes it active; it stays active when the cursor leaves. A touch tap
   just follows the link to the case study.
   --------------------------------------------------------------------- */
(function caseStudyGalleries() {
  $$("[data-gallery]").forEach((gallery) => {
    const shots = $$(".cs-card__shot", gallery);
    let timer = 0;

    const activate = (shot) => {
      clearTimeout(timer);
      shots.forEach((s) => s.classList.toggle("is-active", s === shot));
    };

    shots.forEach((shot) => {
      shot.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(timer);
        timer = setTimeout(() => activate(shot), SETTINGS.galleryHoverDelay);
      });
      shot.addEventListener("pointerleave", () => clearTimeout(timer));
      shot.addEventListener("focus", () => activate(shot));
    });
  });
})();


/* ---------------------------------------------------------------------
   7. "SEE MORE" / "SEE LESS" FOR LISTS
   Any button with data-expand="<list id>" shows/hides the list's
   [data-extra] items.
   --------------------------------------------------------------------- */
(function expandableLists() {
  $$("[data-expand]").forEach((button) => {
    const target = document.getElementById(button.dataset.expand);
    if (!target) return;
    if (!$("[data-extra]", target)) { button.hidden = true; return; }

    target.classList.add("is-collapsed");

    button.addEventListener("click", () => {
      const expand = target.classList.contains("is-collapsed");
      target.classList.toggle("is-collapsed", !expand);
      target.classList.toggle("is-expanded", expand);
      button.setAttribute("aria-expanded", String(expand));
      button.textContent = expand ? "See Less" : "See More";
      if (!expand) bringBackIntoView(target);
    });
  });
})();

/* After collapsing, if the top of the block went off-screen, scroll back to it */
function bringBackIntoView(el) {
  const top = el.getBoundingClientRect().top;
  if (top < 0) {
    const navSpace = parseFloat(getComputedStyle(root).fontSize) * 6;
    window.scrollTo({ top: window.scrollY + top - navSpace, behavior: mqReducedMotion.matches ? "auto" : "smooth" });
  }
}


/* ---------------------------------------------------------------------
   8. TESTIMONIALS SLIDER
   Rotates on its own (pauses while hovered or focused), dots to jump,
   swipe left/right on touch screens.
   --------------------------------------------------------------------- */
(function testimonials() {
  const slider = $("#quote-slider");
  if (!slider) return;
  const quotes = $$(".quote", slider);
  const dots = $$(".dots__dot", slider);
  let current = 0;
  let timer = null;
  let paused = false;

  function go(i) {
    const next = (i + quotes.length) % quotes.length;
    if (next === current) return;
    const prev = quotes[current];
    prev.classList.remove("is-active");
    prev.classList.add("is-leaving");
    setTimeout(() => prev.classList.remove("is-leaving"), 900);
    quotes[next].classList.add("is-active");
    quotes.forEach((q, n) => q.setAttribute("aria-hidden", String(n !== next)));
    dots.forEach((d, n) => {
      d.classList.toggle("is-active", n === next);
      if (n === next) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current");
    });
    current = next;
  }

  function restart() {
    clearInterval(timer);
    if (mqReducedMotion.matches) return;
    timer = setInterval(() => { if (!paused) go(current + 1); }, SETTINGS.testimonialDelay);
  }

  dots.forEach((dot, i) => dot.addEventListener("click", () => { go(i); restart(); }));

  slider.addEventListener("mouseenter", () => { paused = true; });
  slider.addEventListener("mouseleave", () => { paused = false; });
  slider.addEventListener("focusin", () => { paused = true; });
  slider.addEventListener("focusout", () => { paused = false; });

  // Swipe on touch screens
  let startX = null, startY = null;
  slider.addEventListener("touchstart", (e) => { startX = e.touches[0].clientX; startY = e.touches[0].clientY; }, { passive: true });
  slider.addEventListener("touchend", (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { go(current + (dx < 0 ? 1 : -1)); restart(); }
    startX = startY = null;
  }, { passive: true });

  quotes.forEach((q, n) => q.setAttribute("aria-hidden", String(n !== 0)));
  events.addEventListener("ready", restart);
})();


/* ---------------------------------------------------------------------
   9. ENTRANCE ANIMATIONS
   Elements with data-reveal fade up once when they scroll into view.
   Elements that appear together are staggered slightly.
   --------------------------------------------------------------------- */
(function reveals() {
  const items = $$("[data-reveal]");
  if (!("IntersectionObserver" in window) || mqReducedMotion.matches) {
    items.forEach((el) => el.classList.add("is-revealed"));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    const entering = entries.filter((entry) => entry.isIntersecting);
    entering.forEach((entry, i) => {
      entry.target.style.setProperty("--reveal-delay", (i * 0.08).toFixed(2) + "s");
      entry.target.classList.add("is-revealed");
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });

  // Start once the preloader has gone, so the first screen animates in visibly
  events.addEventListener("ready", () => items.forEach((el) => observer.observe(el)));
})();


/* ---------------------------------------------------------------------
   10. PRELOADER + LANDING INTRO
   Waits for the page to load (and a minimum time), then tells everything
   else to start.
   Case study pages: the preloader slides out to the right.
   Landing page (.preloader--hero), timings in HERO.intro:
     1. flat blue, then the logo + bar fade in (loaderDelay)
     2. loaded: the logo + bar fade out and the blue settles into the hero
        card's frame (settle), then the preloader is removed
     3. the sun blooms (bloom)
     4. the logo and texts rise in, one after another (textAfter, textStagger)
   Reduced motion: the blue simply fades away and everything appears.
   --------------------------------------------------------------------- */
(function preloader() {
  const el = $("#preloader");
  const isHero = !!el && el.classList.contains("preloader--hero");
  const startedAt = performance.now();
  const T = HERO.intro;
  let finished = false;

  if (isHero) setTimeout(() => el.classList.add("is-shown"), T.loaderDelay);

  function start() {
    root.classList.remove("is-loading");
    events.dispatchEvent(new Event("ready"));
  }

  // Case study pages: slide out
  function slideOut() {
    if (el) {
      el.classList.add("is-done");
      setTimeout(() => el.classList.add("is-gone"), 1100);
    }
    start();
  }

  // Landing page: settle into the card, bloom the sun, raise the texts
  function heroIntro() {
    const panel = $(".preloader__panel--front", el);
    const card = $("#hero-card");
    const flare = $("#hero-flare");
    const texts = $$(".hero-card [data-intro]");
    const reduced = mqReducedMotion.matches;
    el.classList.add("is-done");

    const showTexts = () => {
      texts.forEach((t, i) => t.style.setProperty("--intro-delay", reduced ? "0s" : (i * T.textStagger / 1000).toFixed(2) + "s"));
      root.classList.add("hero-text-in");
      events.dispatchEvent(new Event("herotext"));
    };

    if (reduced || !panel || !card) {
      if (panel) panel.style.opacity = "0";
      flare?.bloom?.(0);
      showTexts();
      setTimeout(() => el.classList.add("is-gone"), 450);
      start();
      return;
    }

    // Settle: animate the blue from the full screen to the card's rectangle
    setTimeout(() => {
      const r = card.getBoundingClientRect();
      const radius = getComputedStyle(card).borderTopLeftRadius;
      panel.style.setProperty("--settle", T.settle + "ms");
      panel.style.clipPath =
        `inset(${r.top}px ${window.innerWidth - r.right}px ${window.innerHeight - r.bottom}px ${r.left}px round ${radius})`;
    }, 250);

    // Then hand over to the real card: sun first, texts a moment later
    setTimeout(() => {
      el.classList.add("is-gone");
      start();
      flare?.bloom?.(T.bloom);
      setTimeout(showTexts, T.textAfter);
    }, 250 + T.settle);
  }

  function finish() {
    if (finished) return;
    finished = true;
    const wait = Math.max(0, SETTINGS.preloaderMinTime - (performance.now() - startedAt));
    setTimeout(isHero ? heroIntro : slideOut, wait);
  }

  if (document.readyState === "complete") finish();
  else window.addEventListener("load", finish);

  // Never wait more than 5 seconds (slow network): show the page anyway
  setTimeout(finish, 5000);
})();
