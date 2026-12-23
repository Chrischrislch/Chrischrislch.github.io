// Conditionally load Popover API polyfill only when native support is missing
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js").catch(() => {});
}

/* ==========================================================================
   1. Two-State Color Scheme Toggle (synced with <meta name="color-scheme">)
   ========================================================================== */
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const themeToggle = document.getElementById("theme-toggle");
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function getSystemScheme() {
  return darkQuery.matches ? "dark" : "light";
}

function getStoredScheme() {
  try {
    const val = localStorage.getItem("color-scheme");
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(scheme) {
  if (!schemeMeta) return;
  schemeMeta.content = scheme ?? "light dark";
}

if (themeToggle && schemeMeta) {
  themeToggle.addEventListener("click", () => {
    const currentRendered = getStoredScheme() ?? getSystemScheme();
    const target = currentRendered === "dark" ? "light" : "dark";
    const system = getSystemScheme();

    if (target !== system) {
      try {
        localStorage.setItem("color-scheme", target);
      } catch {}
      applyMetaScheme(target);
    } else {
      try {
        localStorage.removeItem("color-scheme");
      } catch {}
      applyMetaScheme(null);
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key === "color-scheme") {
      applyMetaScheme(getStoredScheme());
    }
  });
}

/* ==========================================================================
   2. Adaptive Navbar (Inline when links fit, native Popover when narrow)
   ========================================================================== */
const header = document.getElementById("site-header");
const headerInner = header?.querySelector(".header-inner");
const menu = document.getElementById("site-menu");

if (header && headerInner && menu) {
  let lastHeaderWidth = 0;

  const updateNavLayout = (force = false) => {
    const currentWidth = header.clientWidth;
    const isCurrentlyWide = header.classList.contains("is-wide");

    // Avoid thrashing while collapsed unless the header grew or forced
    if (!force && !isCurrentlyWide && currentWidth <= lastHeaderWidth) {
      lastHeaderWidth = currentWidth;
      return;
    }
    lastHeaderWidth = currentWidth;

    const wasOpen = menu.hasAttribute("popover") && menu.matches(":popover-open");

    header.classList.add("is-measuring", "is-wide");
    menu.removeAttribute("popover");

    const fitsInline = headerInner.scrollWidth <= headerInner.clientWidth + 1;

    if (fitsInline) {
      header.classList.add("is-wide");
      menu.removeAttribute("popover");
    } else {
      header.classList.remove("is-wide");
      menu.setAttribute("popover", "auto");
      if (wasOpen && typeof menu.showPopover === "function") {
        try {
          menu.showPopover();
        } catch {}
      }
    }

    requestAnimationFrame(() => {
      header.classList.remove("is-measuring");
    });
  };

  updateNavLayout(true);

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => updateNavLayout(false));
    ro.observe(header);
    ro.observe(menu);
  } else {
    window.addEventListener("resize", () => updateNavLayout(true));
  }

  // Close mobile popover after choosing an in-page navigation link
  menu.addEventListener("click", (event) => {
    const link = event.target.closest("a[href^='#']");
    if (link && menu.hasAttribute("popover") && menu.matches(":popover-open")) {
      if (typeof menu.hidePopover === "function") {
        try {
          menu.hidePopover();
        } catch {}
      }
    }
  });
}

/* ==========================================================================
   3. Scrollspy Navigation (:target-current + IntersectionObserver fallback)
   ========================================================================== */
const navLinks = Array.from(document.querySelectorAll('#site-menu a[href^="#"]'));
const trackedSections = navLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

if (navLinks.length > 0 && trackedSections.length > 0) {
  const supportsScrollTargetGroup = CSS.supports("scroll-target-group: auto");

  if (supportsScrollTargetGroup) {
    const syncAriaCurrent = () => {
      const currentLink = document.querySelector("#site-menu a:target-current");
      navLinks.forEach((link) => {
        if (link === currentLink) {
          link.setAttribute("aria-current", "true");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    };

    syncAriaCurrent();
    document.addEventListener("scrollend", syncAriaCurrent);
    window.addEventListener("hashchange", syncAriaCurrent);
  } else {
    const setActiveLink = (sectionId) => {
      navLinks.forEach((link) => {
        const isActive = link.getAttribute("href") === `#${sectionId}`;
        link.classList.toggle("target-current", isActive);
        if (isActive) {
          link.setAttribute("aria-current", "true");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    };

    const visibleMap = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          visibleMap.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });

        let bestId = null;
        let bestRatio = 0;
        for (const section of trackedSections) {
          const ratio = visibleMap.get(section.id) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = section.id;
          }
        }

        if (bestId) {
          setActiveLink(bestId);
        }
      },
      { rootMargin: "-18% 0px -55% 0px", threshold: [0, 0.2, 0.5, 0.8] }
    );

    trackedSections.forEach((section) => observer.observe(section));
    setActiveLink(trackedSections[0].id);
  }
}

/* ==========================================================================
   4. Interactive Skill Quick-Filter
   ========================================================================== */
const skillSearch = document.getElementById("skill-search");
const skillClear = document.getElementById("skill-search-clear");
const skillStatus = document.getElementById("skill-filter-status");
const skillGroups = Array.from(document.querySelectorAll("#skills-grid .skill-group"));

if (skillSearch && skillGroups.length > 0) {
  const applySkillFilter = () => {
    const rawQuery = skillSearch.value.trim();
    const query = rawQuery.toLowerCase();

    if (skillClear) {
      skillClear.hidden = rawQuery.length === 0;
    }

    if (!query) {
      skillGroups.forEach((group) => {
        group.classList.remove("is-dimmed");
        group.querySelectorAll(".skill-chips li").forEach((chip) => {
          chip.classList.remove("is-match", "is-nonmatch");
        });
      });
      if (skillStatus) skillStatus.textContent = "";
      return;
    }

    let matchedChips = 0;
    let matchedGroups = 0;

    skillGroups.forEach((group) => {
      const headingMatches = group.querySelector("h3")?.textContent.toLowerCase().includes(query);
      const chips = Array.from(group.querySelectorAll(".skill-chips li"));
      let groupHits = 0;

      chips.forEach((chip) => {
        const hit = headingMatches || chip.textContent.toLowerCase().includes(query);
        chip.classList.toggle("is-match", hit);
        chip.classList.toggle("is-nonmatch", !hit);
        if (hit) groupHits += 1;
      });

      group.classList.toggle("is-dimmed", groupHits === 0);
      if (groupHits > 0) {
        matchedGroups += 1;
        matchedChips += groupHits;
      }
    });

    if (skillStatus) {
      skillStatus.textContent =
        matchedChips > 0
          ? `${matchedChips} matching ${matchedChips === 1 ? "skill" : "skills"} across ${matchedGroups} ${matchedGroups === 1 ? "category" : "categories"}`
          : `No skills matching “${rawQuery}”`;
    }
  };

  skillSearch.addEventListener("input", applySkillFilter);

  if (skillClear) {
    skillClear.addEventListener("click", () => {
      skillSearch.value = "";
      applySkillFilter();
      skillSearch.focus();
    });
  }
}

/* ==========================================================================
   5. Utility Actions (Copy Email, Print CV, Current Year)
   ========================================================================== */
const copyBtn = document.getElementById("copy-email-btn");
const copyStatus = document.getElementById("copy-status");

if (copyBtn) {
  let resetTimer = null;
  const labelEl = copyBtn.querySelector(".copy-label");

  copyBtn.addEventListener("click", async () => {
    const email = copyBtn.dataset.email || "cchleung7@gmail.com";
    try {
      await navigator.clipboard.writeText(email);
      copyBtn.classList.add("is-copied");
      if (labelEl) labelEl.textContent = "Copied";
      if (copyStatus) copyStatus.textContent = `${email} copied to clipboard.`;

      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        copyBtn.classList.remove("is-copied");
        if (labelEl) labelEl.textContent = "Copy email";
        if (copyStatus) copyStatus.textContent = "";
      }, 2400);
    } catch {
      window.location.href = `mailto:${email}`;
    }
  });
}

const printBtn = document.getElementById("print-resume-btn");
if (printBtn) {
  printBtn.addEventListener("click", () => window.print());
}

const yearEl = document.getElementById("current-year");
if (yearEl) {
  yearEl.textContent = String(new Date().getFullYear());
}
