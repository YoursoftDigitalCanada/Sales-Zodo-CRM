// Screen tour and motion for /product. Without this script, or with reduced
// motion switched on, every part of the page is simply visible and still.
(() => {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const canAnimate = () => !still.matches && "IntersectionObserver" in window && "animate" in Element.prototype;

  /** Runs `onEnter` once for each element, with its position among those that arrived together. */
  const whenSeen = (elements, onEnter, options = { threshold: 0.15, rootMargin: "0px 0px -8% 0px" }) => {
    const observer = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach((entry, order) => {
        observer.unobserve(entry.target);
        onEnter(entry.target, order);
      });
    }, options);
    elements.forEach((element) => observer.observe(element));
  };
  const isBelowFold = (element) => element.getBoundingClientRect().top > window.innerHeight;

  // ---------- Screen tour: tabs, or one long list without this script ----------
  const tour = document.querySelector(".pp-tour");
  const tabs = [...tour.querySelectorAll('[role="tab"]')];
  const select = (tab) => {
    tabs.forEach((item) => {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(item.getAttribute("aria-controls"));
      panel.hidden = !active;
      panel.classList.toggle("pp-tour-in", active);
    });
  };
  tour.classList.add("pp-tour--ready");
  tour.querySelector(".pp-tour-tabs").hidden = false;
  select(tabs[0]);
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = tabs[(index + step + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });

  if (!canAnimate()) return;

  // ---------- Sections arrive as you reach them ----------
  const arrive = (elements, className, step) => {
    const waiting = [...elements].filter(isBelowFold);
    waiting.forEach((element) => element.classList.add("pp-wait"));
    whenSeen(waiting, (element, order) => {
      element.style.setProperty("--pp-delay", `${order * step}ms`);
      element.classList.replace("pp-wait", className);
      // Dropping the class afterwards gives hover effects their transform back.
      element.addEventListener("animationend", (event) => {
        if (event.target === element) element.classList.remove(className);
      });
    });
  };
  const all = (selector) => document.querySelectorAll(selector);
  arrive(all(".pp-logo-item"), "pp-rise", 90);
  arrive(all(".pp-built-text, .pp-features-header, .pp-integrations-header, .pp-faq-title, .pp-cta-inner, .pp-tour-tabs"), "pp-rise", 0);
  arrive(all(".pp-feature-card, .pp-integration-item"), "pp-pop", 90);
  arrive(all(".pp-faq-item"), "pp-rise", 60);
  arrive(all(".pp-rep .pp-screen, .pp-device--browser"), "pp-lift", 0);
  arrive(all(".pp-device--phone"), "pp-slide", 0);

  // ---------- The AI Sales Rep answers each reply in turn ----------
  const replies = [...all(".pp-rep-item")].filter(isBelowFold);
  replies.forEach((item) => item.classList.add("pp-reply-wait"));
  whenSeen(replies, async (item, order) => {
    await wait(order * 650);
    item.classList.replace("pp-reply-wait", "pp-reply-typing");
    await wait(900);
    item.classList.replace("pp-reply-typing", "pp-reply-done");
  }, { threshold: 0.4 });

  // ---------- A pointer approves the first email ----------
  const approve = document.querySelector(".pp-approve");
  whenSeen([approve], () => approve.classList.add("pp-approve--play"), { threshold: 0.6 });

  // ---------- The first screen turns to face you as you scroll ----------
  const hero = document.querySelector(".pp-hero-visual");
  let queued = false;
  const turn = () => {
    queued = false;
    hero.style.setProperty("--pp-turn", Math.max(0, 1 - window.scrollY / 360).toFixed(3));
  };
  window.addEventListener("scroll", () => {
    if (queued || window.scrollY > 900) return;
    queued = true;
    requestAnimationFrame(turn);
  }, { passive: true });
  turn();
})();
