/* ============================================================
   FlowerCycle Editorial Scroll & Motion Engine
   Lenis-grade inertia wheel/anchor scrolling, sticky header,
   scrubbed manifesto illumination, SVG path drawing & reveals.
   ============================================================ */
(() => {
  "use strict";

  const prefersReduced =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const isCoarsePointer =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(pointer: coarse)").matches;

  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

  /* ----------------------------------------------------------
     1. Lenis-Style Inertia Smooth Wheel + Anchor Scrolling
     ---------------------------------------------------------- */
  function initSmoothScroll(onTick) {
    // Force auto so native CSS smooth scrolling never fights per-frame JS scrollTo.
    document.documentElement.style.scrollBehavior = "auto";
    document.body.style.scrollBehavior = "auto";

    if (prefersReduced || isCoarsePointer) {
      let ticking = false;
      window.addEventListener(
        "scroll",
        () => {
          if (!ticking) {
            ticking = true;
            requestAnimationFrame(() => {
              onTick(window.scrollY || window.pageYOffset || 0);
              ticking = false;
            });
          }
        },
        { passive: true }
      );
      return;
    }

    let targetY = window.scrollY || window.pageYOffset || 0;
    let currentY = targetY;
    let rafId = null;
    let lastTouchScrollSync = true;

    const getMaxScroll = () =>
      Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    const hasScrollableAncestor = (el, deltaY) => {
      let node = el;
      while (node && node !== document.body && node !== document.documentElement) {
        if (node instanceof Element) {
          const style = window.getComputedStyle(node);
          const overflowY = style.overflowY;
          if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
            const canScrollDown =
              deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1;
            const canScrollUp = deltaY < 0 && node.scrollTop > 0;
            if (canScrollDown || canScrollUp) {
              return true;
            }
          }
        }
        node = node.parentNode;
      }
      return false;
    };

    const normalizeWheelDelta = (e) => {
      let dy = e.deltaY;
      if (e.deltaMode === 1) {
        dy *= 24;
      } else if (e.deltaMode === 2) {
        dy *= window.innerHeight * 0.85;
      }
      return dy;
    };

    const step = () => {
      const diff = targetY - currentY;
      if (Math.abs(diff) < 0.35) {
        currentY = targetY;
        window.scrollTo({ top: currentY, behavior: "instant" });
        onTick(currentY);
        rafId = null;
        lastTouchScrollSync = true;
        return;
      }

      // Smooth exponential ease without sluggish lag
      currentY += diff * 0.14;
      window.scrollTo({ top: currentY, behavior: "instant" });
      onTick(currentY);
      rafId = requestAnimationFrame(step);
    };

    const startRaf = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(step);
      }
    };

    window.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) return;
        const dy = normalizeWheelDelta(e);
        if (!dy) return;
        if (hasScrollableAncestor(e.target, dy)) return;

        // Avoid blocking horizontal-only trackpad swipes
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4) return;

        e.preventDefault();
        if (lastTouchScrollSync && !rafId) {
          currentY = window.scrollY || window.pageYOffset || 0;
          targetY = currentY;
        }
        lastTouchScrollSync = false;
        targetY = clamp(targetY + dy * 0.95, 0, getMaxScroll());
        startRaf();
      },
      { passive: false }
    );

    // Sync target when user drags scrollbar, presses keys, or jumps via script
    window.addEventListener(
      "scroll",
      () => {
        const y = window.scrollY || window.pageYOffset || 0;
        if (!rafId) {
          currentY = y;
          targetY = y;
          onTick(y);
        }
      },
      { passive: true }
    );

    // Smooth anchor links (navbar CTA, #manifesto, #how-it-works, etc.)
    document.addEventListener("click", (e) => {
      const link = e.target.closest('a[href^="#"]');
      if (!link) return;
      const hash = link.getAttribute("href");
      if (!hash || hash === "#") return;
      const targetEl = document.querySelector(hash);
      if (!targetEl) return;

      e.preventDefault();
      const headerEl =
        document.getElementById("siteHeader") || document.querySelector(".editorial-header");
      const offset = headerEl ? headerEl.offsetHeight + 12 : 76;
      const rect = targetEl.getBoundingClientRect();
      currentY = window.scrollY || window.pageYOffset || 0;
      targetY = clamp(currentY + rect.top - offset, 0, getMaxScroll());
      lastTouchScrollSync = false;
      startRaf();
    });

    window.addEventListener("resize", () => {
      targetY = clamp(targetY, 0, getMaxScroll());
      onTick(window.scrollY || window.pageYOffset || 0);
    });
  }

  /* ----------------------------------------------------------
     2. Scroll Choreography (Header, Progress, Manifesto, SVG Trail, Parallax)
     ---------------------------------------------------------- */
  function createScrollCoordinator() {
    const progressBar = document.getElementById("scrollProgressBar");
    const header =
      document.getElementById("siteHeader") || document.querySelector(".editorial-header");
    const manifesto = document.getElementById("manifesto");
    const manifestoLit = document.getElementById("manifestoLit");
    const interludeImg = document.getElementById("interludeImg");
    const howSection = document.getElementById("how-it-works");
    const trailPath = document.getElementById("trailDrawPath");
    const parallaxNodes = Array.from(document.querySelectorAll("[data-parallax]"));
    const levelImgs = Array.from(document.querySelectorAll(".scroll-level-img"));

    let trailLength = 0;
    if (trailPath && typeof trailPath.getTotalLength === "function") {
      try {
        trailLength = trailPath.getTotalLength();
        trailPath.style.strokeDasharray = `${trailLength}`;
        trailPath.style.strokeDashoffset = prefersReduced ? "0" : `${trailLength}`;
      } catch (_) {
        trailLength = 0;
      }
    }

    let lastScrollY = window.scrollY || window.pageYOffset || 0;

    return function updateOnScroll(scrollY) {
      const vh = window.innerHeight || 800;
      const docHeight = Math.max(1, document.documentElement.scrollHeight - vh);
      const docProgress = clamp(scrollY / docHeight, 0, 1);

      if (progressBar) {
        progressBar.style.transform = `scaleX(${docProgress})`;
      }

      // Direction-aware sticky header
      if (header) {
        header.classList.toggle("is-scrolled", scrollY > 36);
        const delta = scrollY - lastScrollY;
        if (scrollY > 140 && delta > 4) {
          header.classList.add("is-hidden");
        } else if (delta < -3 || scrollY <= 90) {
          header.classList.remove("is-hidden");
        }
      }
      lastScrollY = scrollY;

      if (prefersReduced) return;

      // Scrubbed Manifesto Illumination (clip-path inset bottom reveals Espresso text over Warm Sand)
      if (manifesto && manifestoLit) {
        const rect = manifesto.getBoundingClientRect();
        const start = vh * 0.84;
        const end = -rect.height * 0.15;
        const p = clamp((start - rect.top) / Math.max(1, start - end), 0, 1);
        const bottomInset = ((1 - p) * 100).toFixed(2);
        manifestoLit.style.clipPath = `inset(0 0 ${bottomInset}% 0)`;
      }

      // Full-bleed Interlude slow zoom-in on scroll
      if (interludeImg) {
        const rect = interludeImg.getBoundingClientRect();
        const p = clamp((vh - rect.top) / (vh + rect.height), 0, 1);
        const scale = 1.0 + p * 0.08;
        const ty = (p - 0.5) * -18;
        interludeImg.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }

      // Self-drawing organic SVG trail along "How It Works"
      if (howSection && trailPath && trailLength > 0) {
        const rect = howSection.getBoundingClientRect();
        const p = clamp((vh * 0.72 - rect.top) / Math.max(1, rect.height * 0.82), 0, 1);
        trailPath.style.strokeDashoffset = (trailLength * (1 - p)).toFixed(1);
      }

      // Generic subtle scroll parallax elements
      for (const el of parallaxNodes) {
        const speed = parseFloat(el.getAttribute("data-parallax")) || 0.08;
        const rect = el.getBoundingClientRect();
        const centerOffset = rect.top + rect.height * 0.5 - vh * 0.5;
        const ty = clamp(-centerOffset * speed * 0.45, -28, 28);
        el.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0)`;
      }

      // Subtle tilt-to-level on belief photography (-4deg -> 4deg)
      for (const img of levelImgs) {
        const rect = img.getBoundingClientRect();
        const p = clamp((vh - rect.top) / (vh + rect.height), 0, 1);
        const deg = (p - 0.5) * 6;
        img.style.transform = `rotate(${deg.toFixed(2)}deg) scale(1.03)`;
      }
    };
  }

  /* ----------------------------------------------------------
     3. Reveal Observer (Once per element)
     ---------------------------------------------------------- */
  let revealObserver = null;

  function observeReveals() {
    const targets = document.querySelectorAll(
      ".reveal-on-scroll, .section-heading, .product-card, .impact-ledger-cell, .eco-featured-card, .eco-card"
    );

    if (prefersReduced || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    if (!revealObserver) {
      revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
      );
    }

    targets.forEach((el) => {
      if (!el.classList.contains("is-visible")) {
        revealObserver.observe(el);
      }
    });
  }

  /* ----------------------------------------------------------
     4. Tactile Draggable Workbench Cards (Pointer Events)
     ---------------------------------------------------------- */
  function initDraggables() {
    const items = document.querySelectorAll(".drag-item");
    if (!items.length || prefersReduced) return;

    items.forEach((el) => {
      if (el.dataset.dragBound === "1") return;
      el.dataset.dragBound = "1";

      let isDragging = false;
      let startX = 0;
      let startY = 0;
      let curX = 0;
      let curY = 0;

      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        isDragging = true;
        startX = e.clientX - curX;
        startY = e.clientY - curY;
        el.setPointerCapture(e.pointerId);
        el.classList.add("is-dragging");
      });

      el.addEventListener("pointermove", (e) => {
        if (!isDragging) return;
        curX = clamp(e.clientX - startX, -110, 110);
        curY = clamp(e.clientY - startY, -80, 80);
        el.style.transform = `translate3d(${curX}px, ${curY}px, 0) rotate(${(curX * 0.05).toFixed(1)}deg)`;
      });

      const release = (e) => {
        if (!isDragging) return;
        isDragging = false;
        el.classList.remove("is-dragging");
        try {
          el.releasePointerCapture(e.pointerId);
        } catch (_) {
          // ignore
        }
        curX = 0;
        curY = 0;
        el.style.transform = "";
      };

      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    });
  }

  /* ----------------------------------------------------------
     5. Number Counter Utility (Used by shop / calculator / impact stats)
     ---------------------------------------------------------- */
  function runCounter(el, targetValue, duration = 700, formatter = null) {
    if (!el) return;
    const numericTarget = Number(targetValue);
    if (!Number.isFinite(numericTarget)) {
      el.textContent = String(targetValue ?? "");
      return;
    }

    if (prefersReduced) {
      el.textContent = formatter ? formatter(numericTarget) : numericTarget.toLocaleString("en-IN");
      return;
    }

    const startVal = parseFloat(String(el.dataset.lastVal || "0")) || 0;
    el.dataset.lastVal = String(numericTarget);
    const startTime = performance.now();

    const frame = (now) => {
      const t = clamp((now - startTime) / Math.max(120, duration), 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = startVal + (numericTarget - startVal) * eased;
      el.textContent = formatter ? formatter(val) : Math.round(val).toLocaleString("en-IN");
      if (t < 1) {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }

  /* ----------------------------------------------------------
     Bootstrap
     ---------------------------------------------------------- */
  const initAll = () => {
    const updateOnScroll = createScrollCoordinator();
    initSmoothScroll(updateOnScroll);
    observeReveals();
    initDraggables();
    updateOnScroll(window.scrollY || window.pageYOffset || 0);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  window.FlowerCycleMotion = {
    refresh: () => {
      observeReveals();
      initDraggables();
    },
    runCounter
  };
})();
