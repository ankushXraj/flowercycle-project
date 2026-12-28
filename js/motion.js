/**
 * FlowerCycle Motion & Interaction Engine
 * Lightweight, accessible, minimal motion with draggable workbench support.
 */
(function initFlowerCycleMotion() {
  "use strict";

  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 1. Scroll Progress Bar */
  function initScrollProgress() {
    let bar = document.getElementById("scrollProgressBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "scrollProgressBar";
      bar.className = "scroll-progress-bar";
      document.body.prepend(bar);
    }

    const updateBar = () => {
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      const totalHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = totalHeight > 0 ? (scrollY / totalHeight) * 100 : 0;
      bar.style.width = `${Math.min(100, Math.max(0, progress))}%`;
    };

    window.addEventListener("scroll", updateBar, { passive: true });
    updateBar();
  }

  /* 2. Draggable Workbench Cards (Pointer Events) */
  function initDraggables() {
    if (prefersReduced) return;

    const draggables = document.querySelectorAll(".drag-item");
    draggables.forEach((el) => {
      if (el.dataset.dragBound) return;
      el.dataset.dragBound = "true";

      let isDragging = false;
      let startX = 0;
      let startY = 0;
      let currentX = 0;
      let currentY = 0;
      let prevX = 0;
      let prevY = 0;
      let vx = 0;
      let vy = 0;
      let lastTime = 0;
      let animationFrame = null;
      const baseRotation = parseFloat(el.dataset.rotation || "0");

      el.style.transform = `rotate(${baseRotation}deg)`;

      const onPointerDown = (e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        isDragging = true;
        el.setPointerCapture(e.pointerId);
        el.style.zIndex = "30";
        el.classList.add("is-dragging");

        if (animationFrame) cancelAnimationFrame(animationFrame);

        startX = e.clientX - currentX;
        startY = e.clientY - currentY;
        prevX = e.clientX;
        prevY = e.clientY;
        lastTime = performance.now();
        vx = 0;
        vy = 0;
      };

      const onPointerMove = (e) => {
        if (!isDragging) return;
        currentX = e.clientX - startX;
        currentY = e.clientY - startY;

        const now = performance.now();
        const dt = Math.max(now - lastTime, 1);
        vx = (e.clientX - prevX) / dt;
        vy = (e.clientY - prevY) / dt;

        prevX = e.clientX;
        prevY = e.clientY;
        lastTime = now;

        const tilt = Math.max(-8, Math.min(8, vx * 10));
        el.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) rotate(${baseRotation + tilt}deg)`;
      };

      const onPointerUp = (e) => {
        if (!isDragging) return;
        isDragging = false;
        el.classList.remove("is-dragging");
        try {
          el.releasePointerCapture(e.pointerId);
        } catch {}

        let velocityX = Math.max(-18, Math.min(18, vx * 14));
        let velocityY = Math.max(-18, Math.min(18, vy * 14));
        const friction = 0.9;

        const parent = el.parentElement;
        const maxBoundX = parent ? parent.clientWidth * 0.42 : 240;
        const maxBoundY = parent ? parent.clientHeight * 0.4 : 160;

        function inertia() {
          if (Math.abs(velocityX) < 0.1 && Math.abs(velocityY) < 0.1) {
            el.style.zIndex = "";
            return;
          }
          currentX += velocityX;
          currentY += velocityY;
          velocityX *= friction;
          velocityY *= friction;

          if (currentX > maxBoundX || currentX < -maxBoundX) {
            velocityX *= -0.5;
            currentX = Math.max(-maxBoundX, Math.min(maxBoundX, currentX));
          }
          if (currentY > maxBoundY || currentY < -maxBoundY) {
            velocityY *= -0.5;
            currentY = Math.max(-maxBoundY, Math.min(maxBoundY, currentY));
          }

          el.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) rotate(${baseRotation}deg)`;
          animationFrame = requestAnimationFrame(inertia);
        }

        animationFrame = requestAnimationFrame(inertia);
      };

      el.addEventListener("pointerdown", onPointerDown);
      el.addEventListener("pointermove", onPointerMove);
      el.addEventListener("pointerup", onPointerUp);
      el.addEventListener("pointercancel", onPointerUp);
    });
  }

  /* 3. Scroll Reveal & Number Counter */
  function runCounter(el) {
    if (el.dataset.counted === "true") return;
    el.dataset.counted = "true";

    const targetVal = parseFloat(el.dataset.count || el.textContent.replace(/[^0-9.]/g, ""));
    if (isNaN(targetVal)) return;

    const prefix = el.dataset.prefix || "";
    const suffix = el.dataset.suffix || "";
    const decimals = parseInt(el.dataset.decimals || "0", 10);
    const duration = 900;
    const start = performance.now();

    function updateCount(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = targetVal * ease;

      el.textContent = `${prefix}${current.toLocaleString("en-IN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${suffix}`;

      if (progress < 1) requestAnimationFrame(updateCount);
    }

    requestAnimationFrame(updateCount);
  }

  function initScrollReveals() {
    const revealTargets = document.querySelectorAll(
      ".reveal-on-scroll, .journey-stage, .section-heading, .about-grid, .impact-strip, .stat-card, .product-card, .cta-banner"
    );

    if (!("IntersectionObserver" in window)) {
      revealTargets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            entry.target.querySelectorAll("[data-count]").forEach(runCounter);
          }
        });
      },
      { threshold: 0.1 }
    );

    revealTargets.forEach((el) => {
      el.classList.add("reveal-motion");
      observer.observe(el);
    });
  }

  function initAll() {
    initScrollProgress();
    initDraggables();
    initScrollReveals();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  window.FlowerCycleMotion = {
    refresh: () => {
      initDraggables();
      initScrollReveals();
    },
    runCounter,
  };
})();
