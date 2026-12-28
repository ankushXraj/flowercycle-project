// ── FlowerCycle Subtle Reveal & Clean Hover Motion ────────────
(function initMinimalMotion() {
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  const revealEls = document.querySelectorAll(
    ".impact-strip, .about-image-card, .about-point, .eco-card, .eco-featured-card, .feature-card, .impact-card, .cta-banner"
  );
  if ("IntersectionObserver" in window && revealEls.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1 }
    );

    revealEls.forEach((el, idx) => {
      el.classList.add("reveal-3d");
      el.style.transitionDelay = `${Math.min((idx % 4) * 50, 180)}ms`;
      observer.observe(el);
    });
  }
})();
