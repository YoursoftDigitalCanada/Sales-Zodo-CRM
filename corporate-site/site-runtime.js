(() => {
  "use strict";

  const CRM_ORIGIN = "https://sales.zodo.ca";
  const API_ORIGIN = "https://salesapi.zodo.ca";
  // Company contact delivery is shared across ZODO public sites and accepts the Sales origin.
  const CONTACT_API_ORIGIN = "https://api.zodo.ca";
  const disabledIndustries = new Set(["real estate crm", "clinic crm", "automotive crm", "interior design crm", "education crm"]);
  const industryRoutes = new Map([
    ["sales crm", "https://sales.zodo.ca"],
    ["recruiter crm", "https://talentconnectors.ca"],
  ]);
  const mobileIndustries = [
    {
      id: "sales",
      label: "Sales CRM",
      description: "Manage leads, deals and close more business.",
      href: "https://sales.zodo.ca",
      icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>',
    },
    {
      id: "realestate",
      label: "Real Estate CRM",
      description: "Manage properties, clients and transactions efficiently.",
      comingSoon: true,
      icon: '<rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M9 3v18M15 3v18M3 9h18M3 15h18"></path>',
    },
    {
      id: "recruiter",
      label: "Recruiter CRM",
      description: "Find, engage and place top talent faster.",
      href: "https://talentconnectors.ca",
      icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><polyline points="16 11 18 13 22 9"></polyline>',
    },
    {
      id: "clinic",
      label: "Clinic CRM",
      description: "Coordinate patients, appointments and care workflows.",
      comingSoon: true,
      icon: '<rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M12 8v8M8 12h8"></path>',
    },
    {
      id: "automotive",
      label: "Automotive CRM",
      description: "Connect vehicle sales, service and customer follow-up.",
      comingSoon: true,
      icon: '<path d="M3 13l2-5h14l2 5"></path><path d="M5 13h14v5H5z"></path><circle cx="7.5" cy="18" r="1.5"></circle><circle cx="16.5" cy="18" r="1.5"></circle>',
    },
    {
      id: "interior",
      label: "Interior Design CRM",
      description: "Organize clients, projects and design approvals.",
      comingSoon: true,
      icon: '<rect x="2" y="3" width="20" height="14" rx="2"></rect><path d="M8 21h8M12 17v4"></path>',
    },
    {
      id: "education",
      label: "Education CRM",
      description: "Bring students, programs and communication together.",
      comingSoon: true,
      icon: '<path d="M2 10l10-5 10 5-10 5z"></path><path d="M6 12.5V16a6 6 0 0 0 12 0v-3.5M22 10v6"></path>',
    },
  ];
  const labelRoutes = new Map([
    ["about us", "/about"],
    ["contact", "/contact"],
    ["contact us", "/contact"],
    ["what's new", "/whats-new"],
    ["blog", "/blog"],
    ["product", "/product"],
    ["solutions", "/solutions"],
    ["view all solutions", "/solutions"],
    ["view all solutions we offer", "/solutions"],
    ["integrations", "/#integrations"],
    ["automation", "/#automation"],
    ["price", "/pricing"],
    ["pricing", "/pricing"],
    ["privacy policy", "/privacy-policy"],
    ["terms of service", "/terms-of-service"],
    ["careers", "/contact?intent=careers"],
    ["view all industries", "/#solutions"],
    ["all industries", "/#solutions"],
  ]);

  const normalize = (value = "") => value
    .replace(/[→←↑↓✓]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  const setStatus = (form, message, isError = false) => {
    let status = form.querySelector("[data-form-status]");
    if (!status) {
      status = document.createElement("p");
      status.dataset.formStatus = "true";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      form.append(status);
    }
    status.textContent = message;
    status.style.marginTop = "12px";
    status.style.color = isError ? "#b91c1c" : "#047857";
    status.style.fontWeight = "600";
  };

  const postContact = async (form, payload, successMessage = "Thanks. Our team will contact you shortly.") => {
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    setStatus(form, "Sending...");
    try {
      const response = await fetch(`${CONTACT_API_ORIGIN}/api/v1/public/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error("Contact request failed");
      form.reset();
      setStatus(form, successMessage);
    } catch {
      setStatus(form, "We could not send the form. Please email support@zodo.ca.", true);
    } finally {
      if (submit) submit.disabled = false;
    }
  };

  const requestJson = async (url, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      ...options,
      headers,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || "The request could not be completed.");
      error.code = payload.code;
      throw error;
    }
    return payload.data;
  };

  const honeypotValue = (form) => String(
    form.querySelector("[data-zodo-honeypot]")?.value || "",
  );

  const addHoneypot = (form) => {
    if (form.querySelector("[data-zodo-honeypot]")) return;
    const field = document.createElement("input");
    field.type = "text";
    field.tabIndex = -1;
    field.autocomplete = "off";
    field.dataset.zodoHoneypot = "true";
    field.setAttribute("aria-hidden", "true");
    field.setAttribute("data-1p-ignore", "true");
    field.setAttribute("data-lpignore", "true");
    field.setAttribute("data-bwignore", "true");
    field.setAttribute("data-form-type", "other");
    field.style.position = "absolute";
    field.style.left = "-10000px";
    field.style.width = "1px";
    field.style.height = "1px";
    form.prepend(field);

    const clearAccidentalAutofill = (event) => {
      if (event.isTrusted && event.target !== field) field.value = "";
    };
    form.addEventListener("pointerdown", clearAccidentalAutofill, true);
    form.addEventListener("keydown", clearAccidentalAutofill, true);
    form.addEventListener("input", clearAccidentalAutofill, true);
  };

  const wireContactForm = () => {
    const form = document.querySelector(".cp-form");
    if (!form) return;
    const fields = form.querySelectorAll("input, select, textarea");
    const names = ["firstName", "lastName", "email", "phone", "company", "topic", "message", "consent"];
    fields.forEach((field, index) => {
      if (!field.name) field.name = names[index] || `field${index + 1}`;
    });
    addHoneypot(form);
    form.addEventListener("submit", (event) => {
      event.stopImmediatePropagation();
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form).entries());
      void postContact(form, {
        firstName: String(data.firstName || ""),
        lastName: String(data.lastName || ""),
        email: String(data.email || ""),
        phone: String(data.phone || ""),
        company: String(data.company || ""),
        topic: String(data.topic || "other"),
        message: String(data.message || ""),
        consent: data.consent || true,
        website: honeypotValue(form),
      });
    }, { capture: true });
  };

  const wireDemoForm = () => {
    const form = document.querySelector("#bookDemoForm");
    if (!form) return;

    const requestedCrm = new URLSearchParams(window.location.search).get("crm");
    const interestCard = [...form.querySelectorAll(".bd-int-card")]
      .find((card) => card.dataset.value === requestedCrm);
    interestCard?.click();

    const scheduleStep = document.querySelector("#demoScheduleStep");
    const confirmedStep = document.querySelector("#demoConfirmedStep");
    const slotsContainer = document.querySelector("#demoSlots");
    const timezoneSelect = document.querySelector("#demoTimezone");
    const confirmButton = document.querySelector("#confirmDemoSlot");
    const retryButton = document.querySelector("#retryDemoSlots");
    const submitButton = form.querySelector('#submitBtn');
    const phoneInput = form.querySelector('input[name="phone"]');
    const smsConsentInput = form.querySelector('input[name="smsConsent"]');
    const whatsappConsentInput = form.querySelector('input[name="whatsappConsent"]');
    const progressSteps = [...document.querySelectorAll("[data-demo-progress]")];
    let requestToken = "";
    let selectedSlot = null;
    let availableSlots = [];

    const detectedTimezone = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto";
      } catch {
        return "America/Toronto";
      }
    })();

    const timezoneLabels = new Map([
      ["America/Toronto", "Eastern Time (Toronto)"],
      ["America/Vancouver", "Pacific Time (Vancouver)"],
      ["America/Edmonton", "Mountain Time (Edmonton)"],
      ["America/Winnipeg", "Central Time (Winnipeg)"],
      ["America/Halifax", "Atlantic Time (Halifax)"],
      ["America/St_Johns", "Newfoundland Time"],
      ["America/New_York", "Eastern Time (New York)"],
      ["America/Chicago", "Central Time (Chicago)"],
      ["America/Denver", "Mountain Time (Denver)"],
      ["America/Los_Angeles", "Pacific Time (Los Angeles)"],
      ["Europe/London", "London"],
      ["Asia/Kolkata", "India Standard Time"],
      ["Australia/Sydney", "Sydney"],
      ["UTC", "UTC"],
    ]);

    if (!timezoneLabels.has(detectedTimezone)) {
      timezoneLabels.set(detectedTimezone, detectedTimezone.replaceAll("_", " "));
    }
    if (timezoneSelect) {
      [...timezoneLabels].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = value === detectedTimezone;
        timezoneSelect.append(option);
      });
    }

    const setProgress = (step) => {
      const order = ["details", "schedule", "confirmed"];
      const current = order.indexOf(step);
      progressSteps.forEach((element) => {
        const index = order.indexOf(element.dataset.demoProgress);
        element.classList.toggle("is-active", index === current);
        element.classList.toggle("is-complete", index < current);
      });
    };

    const showStep = (step) => {
      form.hidden = step !== "details";
      if (scheduleStep) scheduleStep.hidden = step !== "schedule";
      if (confirmedStep) confirmedStep.hidden = step !== "confirmed";
      setProgress(step);
      const active = step === "details" ? form : step === "schedule" ? scheduleStep : confirmedStep;
      active?.querySelector("h2")?.focus?.({ preventScroll: true });
    };

    const formatMeeting = (iso, options) => new Intl.DateTimeFormat(undefined, {
      timeZone: timezoneSelect?.value || detectedTimezone,
      ...options,
    }).format(new Date(iso));

    const renderSlots = () => {
      if (!slotsContainer) return;
      selectedSlot = null;
      if (confirmButton) confirmButton.disabled = true;
      slotsContainer.replaceChildren();

      if (!availableSlots.length) {
        const empty = document.createElement("div");
        empty.className = "bd-slots-empty";
        empty.innerHTML = "<strong>No times are currently available.</strong><span>Please refresh shortly or email support@zodo.ca.</span>";
        slotsContainer.append(empty);
        if (retryButton) retryButton.hidden = false;
        return;
      }

      const groups = new Map();
      availableSlots.forEach((slot) => {
        const groupKey = formatMeeting(slot.start, { year: "numeric", month: "2-digit", day: "2-digit" });
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(slot);
      });

      groups.forEach((slots) => {
        const day = document.createElement("section");
        day.className = "bd-slot-day";
        const heading = document.createElement("h3");
        heading.textContent = formatMeeting(slots[0].start, { weekday: "long", month: "short", day: "numeric" });
        const grid = document.createElement("div");
        grid.className = "bd-slot-grid";

        slots.forEach((slot) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "bd-slot-button";
          button.dataset.slotStart = slot.start;
          button.setAttribute("aria-pressed", "false");
          button.textContent = formatMeeting(slot.start, { hour: "numeric", minute: "2-digit" });
          button.addEventListener("click", () => {
            slotsContainer.querySelectorAll(".bd-slot-button").forEach((candidate) => {
              candidate.classList.remove("is-selected");
              candidate.setAttribute("aria-pressed", "false");
            });
            button.classList.add("is-selected");
            button.setAttribute("aria-pressed", "true");
            selectedSlot = slot;
            if (confirmButton) confirmButton.disabled = false;
          });
          grid.append(button);
        });

        day.append(heading, grid);
        slotsContainer.append(day);
      });
      if (retryButton) retryButton.hidden = true;
    };

    const loadAvailability = async () => {
      if (!slotsContainer) return;
      slotsContainer.innerHTML = '<div class="bd-slots-loading"><span class="bd-spinner" aria-hidden="true"></span> Finding available times...</div>';
      if (retryButton) retryButton.hidden = true;
      try {
        const availability = await requestJson(`${API_ORIGIN}/api/v1/public/demo-requests/availability`);
        availableSlots = availability?.slots || [];
        renderSlots();
      } catch (error) {
        slotsContainer.innerHTML = `<div class="bd-slots-empty"><strong>We could not load available times.</strong><span>${error.message}</span></div>`;
        if (retryButton) retryButton.hidden = false;
      }
    };

    const updateUrlWithToken = (token) => {
      const url = new URL(location.href);
      url.searchParams.set("request", token);
      history.replaceState(null, "", `${url.pathname}${url.search}`);
    };

    const showSchedule = async (summary) => {
      requestToken = summary.requestToken;
      updateUrlWithToken(requestToken);
      showStep("schedule");
      await loadAvailability();
    };

    const showConfirmed = (summary) => {
      requestToken = summary.requestToken;
      updateUrlWithToken(requestToken);
      const product = document.querySelector("#demoConfirmedProduct");
      const time = document.querySelector("#demoConfirmedTime");
      const location = document.querySelector("#demoConfirmedLocation");
      const calendar = document.querySelector("#demoCalendarLink");
      const deliveryMessage = document.querySelector("#demoConfirmedDelivery");
      if (product) product.textContent = `${summary.interestLabel || "ZODO CRM"} demo`;
      if (time && summary.scheduledStart) {
        time.textContent = formatMeeting(summary.scheduledStart, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short",
        });
      }
      if (location) location.textContent = summary.meetingLocation || "Online video call";
      if (calendar && summary.calendarUrl) calendar.href = summary.calendarUrl;
      if (deliveryMessage) {
        const smsSent = summary.smsDelivery?.sent;
        const whatsappSent = summary.whatsappDelivery?.sent;
        const smsDelayed = summary.smsDelivery?.eligible && !smsSent;
        const whatsappDelayed = summary.whatsappDelivery?.eligible && !whatsappSent;

        if (smsSent && whatsappSent) {
          deliveryMessage.textContent = "We sent the meeting details by email, text message, and WhatsApp.";
        } else if (whatsappSent) {
          deliveryMessage.textContent = "We sent the meeting details by email and WhatsApp.";
        } else if (smsSent) {
          deliveryMessage.textContent = "We sent the meeting details by email and a ZODO confirmation text to your phone.";
        } else if (smsDelayed || whatsappDelayed) {
          const channel = smsDelayed && whatsappDelayed
            ? "text and WhatsApp confirmations are"
            : smsDelayed
              ? "text confirmation is"
              : "WhatsApp confirmation is";
          deliveryMessage.textContent = `We sent the meeting details by email. Your ${channel} temporarily delayed.`;
        }
      }
      showStep("confirmed");

      if (summary.emailDelivery && !summary.emailDelivery.visitor && confirmedStep) {
        setStatus(confirmedStep, "Your meeting is reserved, but the confirmation email is delayed. Please keep this page or add the event to your calendar.", true);
      }
    };

    const validateMessagingConsent = () => {
      if (!phoneInput) return;
      phoneInput.setCustomValidity(
        (smsConsentInput?.checked || whatsappConsentInput?.checked) && !phoneInput.value.trim()
          ? "Enter a phone number to receive the requested confirmation and reminders."
          : "",
      );
    };
    phoneInput?.addEventListener("input", validateMessagingConsent);
    smsConsentInput?.addEventListener("change", validateMessagingConsent);
    whatsappConsentInput?.addEventListener("change", validateMessagingConsent);

    addHoneypot(form);
    form.addEventListener("submit", (event) => {
      event.stopImmediatePropagation();
      event.preventDefault();
      validateMessagingConsent();
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form).entries());
      const query = new URLSearchParams(location.search);
      const rawPhone = String(data.phone || "").trim();
      const callingCode = form.querySelector(".bd-country-code")?.textContent?.trim() || "+1";
      const phone = rawPhone && !rawPhone.startsWith("+") ? `${callingCode} ${rawPhone}` : rawPhone;
      const payload = {
        firstName: String(data.firstName || ""),
        lastName: String(data.lastName || ""),
        email: String(data.email || ""),
        phone,
        company: String(data.company || ""),
        role: String(data.role || ""),
        teamSize: String(data.teamSize || ""),
        interest: String(data.interest || "sales"),
        source: String(data.source || ""),
        notes: String(data.notes || ""),
        timezone: timezoneSelect?.value || detectedTimezone,
        contactConsent: data.contactConsent === "on",
        marketingConsent: data.marketingConsent === "on",
        smsConsent: data.smsConsent === "on",
        whatsappConsent: data.whatsappConsent === "on",
        sourcePage: `${location.origin}${location.pathname}`,
        utmSource: query.get("utm_source") || "",
        utmMedium: query.get("utm_medium") || "",
        utmCampaign: query.get("utm_campaign") || "",
        website: honeypotValue(form),
      };

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<span>Saving your details...</span><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>';
      }
      setStatus(form, "Saving your demo request...");

      void requestJson(`${API_ORIGIN}/api/v1/public/demo-requests`, {
        method: "POST",
        body: JSON.stringify(payload),
      }).then((summary) => {
        if (!summary?.requestToken) throw new Error("The scheduling link was not returned. Please try again.");
        return showSchedule(summary);
      }).catch((error) => {
        setStatus(form, error.message || "We could not save your request. Please email support@zodo.ca.", true);
      }).finally(() => {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.innerHTML = '<span>Continue to scheduling</span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i>';
        }
      });
    }, { capture: true });

    timezoneSelect?.addEventListener("change", renderSlots);
    retryButton?.addEventListener("click", () => void loadAvailability());
    confirmButton?.addEventListener("click", () => {
      if (!requestToken || !selectedSlot) return;
      confirmButton.disabled = true;
      confirmButton.innerHTML = '<span>Reserving your time...</span><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>';
      setStatus(scheduleStep, "Confirming your meeting...");
      void requestJson(`${API_ORIGIN}/api/v1/public/demo-requests/${encodeURIComponent(requestToken)}/schedule`, {
        method: "POST",
        body: JSON.stringify({
          slotStart: selectedSlot.start,
          timezone: timezoneSelect?.value || detectedTimezone,
        }),
      }).then(showConfirmed).catch((error) => {
        setStatus(scheduleStep, error.message || "We could not reserve that time. Please choose another slot.", true);
        if (error.code === "DEMO_SLOT_UNAVAILABLE") void loadAvailability();
      }).finally(() => {
        confirmButton.disabled = !selectedSlot;
        confirmButton.innerHTML = '<span>Confirm this time</span><i class="fa-regular fa-calendar-check" aria-hidden="true"></i>';
      });
    });

    const existingToken = new URLSearchParams(location.search).get("request");
    if (existingToken) {
      setStatus(form, "Opening your saved demo request...");
      void requestJson(`${API_ORIGIN}/api/v1/public/demo-requests/${encodeURIComponent(existingToken)}`)
        .then((summary) => {
          if (summary.status === "SCHEDULED") showConfirmed(summary);
          else void showSchedule(summary);
        })
        .catch(() => {
          setStatus(form, "That scheduling link is invalid or has expired. Please submit a new request.", true);
          history.replaceState(null, "", location.pathname);
        });
    }
  };

  const wireNewsletter = () => {
    document.querySelectorAll(".blog-nl-form").forEach((form) => {
      addHoneypot(form);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form).entries());
        const email = String(data.email || form.querySelector('input[type="email"]')?.value || "");
        void postContact(form, {
          firstName: "Newsletter",
          lastName: "Subscriber",
          email,
          phone: "",
          company: "",
          topic: "other",
          message: "Please subscribe me to ZODO product and business updates.",
          consent: true,
          website: honeypotValue(form),
        });
      });
    });
  };

  const wireUpdatesSubscription = () => {
    const form = document.querySelector(".wn-subscription-form");
    if (!form) return;
    addHoneypot(form);
    document.querySelectorAll("[data-updates-subscribe]").forEach((link) => {
      link.addEventListener("click", () => form.querySelector('input[type="email"]')?.focus({ preventScroll: true }));
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!form.reportValidity() || form.querySelector('button[type="submit"]')?.disabled) return;
      const data = new FormData(form);
      void postContact(form, {
        firstName: "Product updates",
        lastName: "Subscriber",
        email: String(data.get("email") || "").trim(),
        phone: "",
        company: "",
        topic: "other",
        message: "Please subscribe me to ZODO Sales product updates. I consent to receive product update emails from Yoursoft Digital Inc. and understand I can withdraw consent by contacting contact@zodo.ca.",
        consent: data.get("consent") === "on",
        website: honeypotValue(form),
      }, "Your subscription request has been sent. Our team will confirm it before sending product updates.");
    });
  };

  const disableLink = (anchor, label) => {
    anchor.removeAttribute("href");
    anchor.setAttribute("aria-disabled", "true");
    anchor.setAttribute("title", `${label || "This option"} is coming soon`);
    anchor.classList.add("zodo-link-disabled");
  };

  const prepareSections = () => {
    const sections = [
      [".section-solutions", "solutions"],
      [".section-features", "features"],
      [".section-integrations", "integrations"],
      [".section-how-it-works", "automation"],
      [".section-pricing", "pricing"],
    ];
    sections.forEach(([selector, id]) => {
      const section = document.querySelector(selector);
      if (section && !section.id) section.id = id;
    });
  };

  const prepareLinks = () => {
    document.querySelectorAll("a").forEach((anchor) => {
      const label = normalize(anchor.textContent);
      const cardText = normalize(anchor.closest("[data-panel], .mobile-nav-card-item, .mobile-nav-card")?.textContent || "");
      const industry = [...disabledIndustries, ...industryRoutes.keys()].find((name) => label.includes(name) || cardText.includes(name));

      if (anchor.classList.contains("nav-link--dropdown")) {
        if (document.querySelector("#industriesMegaMenu")) {
          anchor.removeAttribute("href");
          anchor.setAttribute("role", "button");
          anchor.tabIndex = 0;
        } else {
          anchor.href = "/#solutions";
          anchor.removeAttribute("aria-haspopup");
          anchor.removeAttribute("aria-expanded");
        }
        return;
      }

      if (industry && disabledIndustries.has(industry)) {
        disableLink(anchor, industry.replace(/\b\w/g, (letter) => letter.toUpperCase()));
        return;
      }

      if (industry && industryRoutes.has(industry) && (anchor.getAttribute("href") === "#" || anchor.classList.contains("industry-preview-btn"))) {
        anchor.href = industryRoutes.get(industry);
        return;
      }

      if (anchor.getAttribute("href") !== "#") return;

      const route = labelRoutes.get(label);
      if (route) {
        anchor.href = route;
        return;
      }

      if (anchor.classList.contains("pc-learn")) {
        anchor.href = "/product";
        return;
      }
      if (anchor.classList.contains("cp-method-link") && label.includes("chat")) {
        anchor.href = "mailto:support@zodo.ca?subject=ZODO%20support%20request";
        return;
      }
      if (anchor.classList.contains("forgot-link")) {
        anchor.href = `${CRM_ORIGIN}/forgot-password`;
        return;
      }
      if (anchor.classList.contains("blog-details-share-btn")) {
        anchor.href = location.href;
        anchor.dataset.shareLink = "true";
        return;
      }
      if (anchor.closest(".blog-pagination, .blog-categories, .blog-sidebar-categories, .wn-filter-list")) {
        anchor.removeAttribute("href");
        anchor.setAttribute("role", "button");
        anchor.tabIndex = 0;
        return;
      }

      disableLink(anchor, label);
    });
  };

  const markComingSoon = () => {
    document.querySelectorAll(".industry-list-item, .mobile-nav-card-item").forEach((item) => {
      const label = normalize(item.textContent);
      const industry = [...disabledIndustries].find((name) => label.includes(name));
      if (!industry || item.querySelector(".zodo-coming-soon")) return;
      const badge = document.createElement("span");
      badge.className = "zodo-coming-soon";
      badge.textContent = "Coming soon";
      item.append(badge);
      item.classList.add("is-coming-soon");
    });
  };

  const createMobileMenu = () => {
    const overlay = document.createElement("div");
    overlay.id = "zodoMobileMenu";
    overlay.className = "zodo-mobile-menu";
    overlay.setAttribute("aria-hidden", "true");
    const tabMarkup = mobileIndustries.map((industry) => `
      <button type="button" class="zodo-mobile-menu__tab${industry.comingSoon ? " is-coming-soon" : ""}" data-mobile-industry-tab="${industry.id}">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${industry.icon}</svg>
        <span>${industry.label}${industry.comingSoon ? '<small class="zodo-mobile-menu__soon">Coming soon</small>' : ""}</span>
      </button>`).join("");
    const cardMarkup = mobileIndustries.map((industry) => `
      <article class="zodo-mobile-menu__card zodo-mobile-menu__card--${industry.id}${industry.comingSoon ? " is-coming-soon" : ""}" data-mobile-industry-card="${industry.id}" data-mobile-industry-search="${industry.label} ${industry.description}">
        <span class="zodo-mobile-menu__card-icon">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${industry.icon}</svg>
        </span>
        <div class="zodo-mobile-menu__card-body">
          <h3>${industry.label}</h3>
          <p>${industry.description}</p>
          ${industry.comingSoon
            ? '<span class="zodo-mobile-menu__card-action">Coming soon</span>'
            : `<a class="zodo-mobile-menu__card-action" href="${industry.href}">Explore <span aria-hidden="true">&rarr;</span></a>`}
        </div>
      </article>`).join("");
    overlay.innerHTML = `
      <div class="zodo-mobile-menu__panel" role="dialog" aria-modal="true" aria-labelledby="zodoMobileMenuTitle" tabindex="-1">
        <header class="zodo-mobile-menu__top">
          <a class="zodo-mobile-menu__brand" href="/" aria-label="ZODO home">
            <img src="/zodo-site/assets/zodofavicon512by512.svg" alt="ZODO">
          </a>
          <div class="zodo-mobile-menu__header-actions">
            <a class="zodo-mobile-menu__login" href="/login">Login</a>
            <a class="zodo-mobile-menu__demo" href="/book-demo">Get demo</a>
            <button class="zodo-mobile-menu__close" type="button" aria-label="Close menu">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"></path></svg>
            </button>
          </div>
        </header>
        <nav class="zodo-mobile-menu__quick-links" aria-label="Mobile navigation">
          <a href="/product">Product</a>
          <a href="/whats-new">What's New</a>
          <a href="/contact">Contact Us</a>
        </nav>
        <div class="zodo-mobile-menu__intro">
          <h2 id="zodoMobileMenuTitle">All Industries</h2>
          <p>Explore how ZODO helps businesses across industries grow, manage and succeed.</p>
        </div>
        <label class="zodo-mobile-menu__search">
          <span class="visually-hidden">Search industries</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg>
          <input type="search" placeholder="Search industry..." autocomplete="off" data-mobile-industry-search-input>
        </label>
        <div class="zodo-mobile-menu__content">
          <div class="zodo-mobile-menu__tabs" role="list" aria-label="Industries">
            <button type="button" class="zodo-mobile-menu__tab active" data-mobile-industry-tab="all" aria-pressed="true">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
              <span>All Industries</span>
            </button>
            ${tabMarkup}
            <a class="zodo-mobile-menu__view-all" href="/#solutions">View all solutions <span aria-hidden="true">&rsaquo;</span></a>
          </div>
          <div class="zodo-mobile-menu__cards" aria-live="polite">
            ${cardMarkup}
            <p class="zodo-mobile-menu__empty" hidden>No industries match your search.</p>
          </div>
        </div>
        <a class="zodo-mobile-menu__footer" href="/#solutions">
          <span class="zodo-mobile-menu__footer-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
          </span>
          <span><strong>Looking for something else?</strong><small>View all solutions we offer</small></span>
          <svg class="zodo-mobile-menu__footer-arrow" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"></path></svg>
        </a>
      </div>`;
    document.body.append(overlay);
    return overlay;
  };

  const wireMobileNavigation = () => {
    const legacyToggle = document.querySelector(".hamburger");
    if (!legacyToggle) return;
    const toggle = legacyToggle.cloneNode(true);
    legacyToggle.replaceWith(toggle);
    document.querySelector("#mobileNavOverlay")?.remove();
    const overlay = createMobileMenu();
    const panel = overlay.querySelector(".zodo-mobile-menu__panel");
    const close = overlay.querySelector(".zodo-mobile-menu__close");
    const search = overlay.querySelector("[data-mobile-industry-search-input]");
    const title = overlay.querySelector("#zodoMobileMenuTitle");
    const tabs = [...overlay.querySelectorAll("[data-mobile-industry-tab]")];
    const cards = [...overlay.querySelectorAll("[data-mobile-industry-card]")];
    const empty = overlay.querySelector(".zodo-mobile-menu__empty");
    const pageElements = [...document.body.children].filter((element) => element !== overlay);
    let selectedIndustry = "all";
    let focusTimer;

    toggle.setAttribute("role", "button");
    toggle.setAttribute("aria-label", "Open menu");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", overlay.id);

    const filterIndustries = (industry = selectedIndustry, query = search?.value || "") => {
      selectedIndustry = query.trim() ? "all" : industry;
      const normalizedQuery = normalize(query);
      let visibleCount = 0;
      cards.forEach((card) => {
        const matchesIndustry = selectedIndustry === "all" || card.dataset.mobileIndustryCard === selectedIndustry;
        const matchesQuery = !normalizedQuery || normalize(card.dataset.mobileIndustrySearch).includes(normalizedQuery);
        const visible = matchesIndustry && matchesQuery;
        card.hidden = !visible;
        if (visible) visibleCount += 1;
      });
      tabs.forEach((tab) => {
        const active = tab.dataset.mobileIndustryTab === selectedIndustry;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-pressed", String(active));
      });
      const selected = mobileIndustries.find((industryItem) => industryItem.id === selectedIndustry);
      title.textContent = normalizedQuery ? "Search results" : (selected?.label || "All Industries");
      empty.hidden = visibleCount !== 0;
    };

    const getFocusable = () => [...panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled])')]
      .filter((element) => !element.closest("[hidden]") && element.getClientRects().length > 0);

    const setPageInert = (inert) => {
      pageElements.forEach((element) => {
        if (inert && !element.inert) {
          element.dataset.zodoMobileMenuInert = "true";
          element.inert = true;
        } else if (!inert && element.dataset.zodoMobileMenuInert) {
          element.inert = false;
          delete element.dataset.zodoMobileMenuInert;
        }
      });
    };

    const setOpen = (open, restoreFocus = true) => {
      overlay.classList.toggle("active", open);
      overlay.setAttribute("aria-hidden", String(!open));
      toggle.setAttribute("aria-expanded", String(open));
      document.documentElement.classList.toggle("zodo-menu-open", open);
      document.body.classList.toggle("zodo-menu-open", open);
      setPageInert(open);
      if (open) {
        filterIndustries("all", "");
      } else {
        clearTimeout(focusTimer);
        if (search) search.value = "";
        if (restoreFocus) toggle.focus();
      }
    };

    toggle.addEventListener("click", () => {
      setOpen(true);
      close?.focus();
      focusTimer = setTimeout(() => {
        if (overlay.classList.contains("active")) close?.focus();
      }, 360);
    });
    close?.addEventListener("click", () => setOpen(false));
    tabs.forEach((tab) => tab.addEventListener("click", () => {
      if (search) search.value = "";
      filterIndustries(tab.dataset.mobileIndustryTab, "");
    }));
    search?.addEventListener("input", () => filterIndustries("all", search.value));
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay || event.target.closest("a")) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (!overlay.classList.contains("active")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    window.matchMedia("(min-width: 769px)").addEventListener("change", (event) => {
      if (event.matches && overlay.classList.contains("active")) {
        setOpen(false, false);
        document.querySelector(".nav-links a")?.focus();
      }
    });
  };

  const wireDesktopIndustries = () => {
    const header = document.querySelector('.navbar-container');
    const trigger = header?.querySelector('.nav-link--dropdown');
    const menu = document.getElementById('industriesMegaMenu');
    if (!header || !trigger || !menu) return;
    let closeTimer;
    const setOpen = (open) => {
      clearTimeout(closeTimer);
      open = open && window.matchMedia('(min-width: 769px)').matches;
      header.classList.toggle('industries-open', open);
      trigger.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-hidden', String(!open));
      menu.inert = !open;
    };
    setOpen(false);
    const scheduleClose = () => { closeTimer = setTimeout(() => setOpen(false), 220); };
    for (const element of [trigger, menu]) {
      element.addEventListener('mouseenter', () => setOpen(true));
      element.addEventListener('mouseleave', scheduleClose);
    }
    trigger.addEventListener('click', event => { event.preventDefault(); setOpen(true); });
    trigger.addEventListener('keydown', event => {
      if (['Enter', ' ', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); setOpen(true); menu.querySelector('button, a[href]')?.focus();
      }
    });
    menu.addEventListener('focusin', () => setOpen(true));
    header.addEventListener('focusout', event => { if (!header.contains(event.relatedTarget)) setOpen(false); });
    document.addEventListener('click', event => { if (!header.contains(event.target)) setOpen(false); });
    header.addEventListener('keydown', event => { if (event.key === 'Escape') { setOpen(false); trigger.focus(); } });
    menu.querySelectorAll('.industry-list-item').forEach(item => {
      const activate = () => {
        menu.querySelectorAll('.industry-list-item').forEach(button => button.classList.toggle('active', button === item));
        menu.querySelectorAll('.industry-preview-panel').forEach(panel => panel.classList.toggle('active', panel.dataset.panel === item.dataset.industry));
      };
      item.addEventListener('mouseenter', activate);
      item.addEventListener('focus', activate);
      item.addEventListener('click', activate);
    });
    window.matchMedia('(min-width: 769px)').addEventListener('change', () => setOpen(false));
  };

  const wireLegalActiveSection = () => {
    const sections = [...document.querySelectorAll('.terms-section, .privacy-section')];
    const links = [...document.querySelectorAll('.terms-nav-link, .privacy-nav-link')];
    if (!sections.length) return;
    document.body.classList.add('zodo-legal-page');
    const mobile = window.matchMedia('(max-width: 820px)');
    const activate = id => {
      sections.forEach(section => { section.dataset.active = String(section.id === id); });
      links.forEach(link => {
        const active = link.getAttribute('href') === '#' + id;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
      });
    };
    let frame = 0;
    const update = () => {
      frame = 0;
      if (mobile.matches) return;
      const readingLine = Math.max(100, (document.querySelector('.navbar-container')?.getBoundingClientRect().bottom || 0) + 24);
      let current = sections[0];
      sections.forEach(section => { if (section.getBoundingClientRect().top <= readingLine + 1) current = section; });
      activate(current.id);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    links.forEach(link => link.addEventListener('click', () => activate(link.hash.slice(1))));
    document.addEventListener('click', event => {
      const button = event.target.closest?.('.terms-accordion-button, .privacy-accordion-button');
      if (button) activate(button.closest('section').id);
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    activate(sections[0].id);
    schedule();
  };

  const wireGlobalActions = () => {
    document.addEventListener("click", (event) => {
      const origin = event.target instanceof Element ? event.target : null;
      const target = origin?.closest("button, a");
      if (!target) return;

      if (target.matches(".btn-getdemo, .getfreedmobile, .bd-cta-btn, .cp-cta-btn")) {
        event.preventDefault();
        location.href = "/book-demo";
        return;
      }
      if (target.matches(".btn-getstarted, .btn-start-trial")) {
        event.preventDefault();
        location.href = `${CRM_ORIGIN}/signup`;
        return;
      }
      if (target.dataset.shareLink) {
        event.preventDefault();
        if (navigator.share) void navigator.share({ title: document.title, url: location.href }).catch(() => {});
        else void navigator.clipboard?.writeText(location.href);
      }
    });
  };

  const improveImages = () => {
    document.querySelectorAll("img").forEach((image, index) => {
      image.decoding = "async";
      if (index > 4 && !image.closest(".section-hero, .nav-logo, .pp-hero, .cp-hero")) image.loading = "lazy";
    });
  };

  const prepareMobilePlanComparison = () => {
    const table = document.querySelector(".pricing-compare-table");
    if (!table) return;
    const planNames = Array.from(table.querySelectorAll("thead .pricing-th-plan"), (cell) => cell.textContent.trim());
    const switcher = document.createElement("label");
    switcher.className = "pricing-plan-switcher";
    switcher.htmlFor = "pricing-compare-plan";
    switcher.append(document.createTextNode("Compare plan"));
    const select = document.createElement("select");
    select.id = "pricing-compare-plan";
    select.setAttribute("aria-label", "Compare plan");
    planNames.forEach((name, index) => select.add(new Option(name, String(index + 2))));
    select.value = "3";
    table.dataset.mobilePlan = select.value;
    select.addEventListener("change", () => { table.dataset.mobilePlan = select.value; });
    switcher.append(select);
    table.closest(".pricing-table-responsive-wrapper").before(switcher);
    table.querySelectorAll("thead th").forEach((cell) => { cell.scope = "col"; });
    table.querySelectorAll(".pricing-table-row-icon.fa-regular").forEach((icon) => {
      icon.classList.replace("fa-regular", "fa-solid");
      icon.setAttribute("aria-hidden", "true");
    });
    table.querySelectorAll(".pricing-table-check").forEach((icon) => {
      const mark = document.createElement("span");
      mark.className = "pricing-status-mark";
      mark.textContent = "\u2713";
      mark.setAttribute("aria-label", "Included");
      mark.setAttribute("role", "img");
      icon.replaceWith(mark);
    });
    table.querySelectorAll(".pricing-table-dash").forEach((mark) => {
      mark.setAttribute("aria-label", "Not included");
      mark.setAttribute("role", "img");
    });
  };

  prepareMobilePlanComparison();
  prepareSections();
  markComingSoon();
  prepareLinks();
  wireContactForm();
  wireDemoForm();
  wireNewsletter();
  wireUpdatesSubscription();
  wireMobileNavigation();
  wireDesktopIndustries();
  wireLegalActiveSection();
  wireGlobalActions();
  improveImages();
})();
