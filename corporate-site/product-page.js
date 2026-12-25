// Colour picker and motion for /product. Without this script, or with reduced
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

  // ---------- Colour picker ----------
  const form = document.getElementById("pp-theme-controls");
  const image = document.getElementById("pp-theme-image");
  const caption = document.getElementById("pp-theme-caption");
  const name = document.getElementById("pp-theme-name");
  const swap = (value, accent, mode) => value.replace(/theme-[a-z]+-(?:light|dark)/g, `theme-${accent}-${mode}`);

  const showTheme = () => {
    const data = new FormData(form);
    const accent = data.get("pp-theme-accent");
    const mode = data.get("pp-theme-mode");
    const stage = image.parentElement;
    const previous = image.cloneNode();
    image.srcset = swap(image.srcset, accent, mode);
    image.src = swap(image.src, accent, mode);
    image.alt = `ZODO dashboard with sample data, in ${accent} and ${mode} mode`;
    name.textContent = `${accent}, ${mode} mode`;
    if (!canAnimate()) return;

    // The new colour opens in a circle from the chosen button, over the old picture.
    stage.querySelectorAll(".pp-theme-previous").forEach((element) => element.remove());
    image.getAnimations().forEach((animation) => animation.cancel());
    previous.removeAttribute("id");
    previous.alt = "";
    previous.className = "pp-theme-previous";
    stage.prepend(previous);
    const box = stage.getBoundingClientRect();
    const button = form.querySelector('[name="pp-theme-accent"]:checked').closest("label").getBoundingClientRect();
    const origin = `${Math.round(button.left + button.width / 2 - box.left)}px 0px`;
    const src = image.src;
    image.style.clipPath = `circle(0px at ${origin})`;
    image.decode().catch(() => {}).then(() => {
      if (image.src !== src) return;
      image.style.clipPath = "";
      image.animate(
        { clipPath: [`circle(0px at ${origin})`, `circle(${Math.ceil(Math.hypot(box.width, box.height))}px at ${origin})`] },
        { duration: 800, easing: "cubic-bezier(.4,0,.2,1)" },
      ).finished.then(() => previous.remove(), () => {});
    });
  };

  form.reset();
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("change", showTheme);

  if (!canAnimate()) return;

  // A short tour of the colours, once. It ends as soon as the visitor uses the picker.
  let touring = true;
  const endTour = () => {
    touring = false;
    caption.setAttribute("aria-live", "polite");
  };
  ["pointerdown", "focusin", "change"].forEach((type) => form.addEventListener(type, endTour, { once: true }));
  const tour = async () => {
    caption.removeAttribute("aria-live");
    for (const accent of ["orange", "teal", "rose", "violet"]) {
      await wait(1100);
      if (!touring) return;
      form.querySelector(`[value="${accent}"]`).checked = true;
      showTheme();
    }
    endTour();
  };
  whenSeen([image], tour, { threshold: 0.5 });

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
  arrive(all(".pp-built-text, .pp-features-header, .pp-integrations-header, .pp-faq-title, .pp-cta-inner, .pp-theme-controls"), "pp-rise", 0);
  arrive(all(".pp-feature-card, .pp-integration-item"), "pp-pop", 90);
  arrive(all(".pp-faq-item"), "pp-rise", 60);
  arrive(all(".pp-rep .pp-screen, .pp-theme .pp-screen, .pp-device--browser"), "pp-lift", 0);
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
