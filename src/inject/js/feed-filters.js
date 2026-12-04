(() => {
  if (window.__BimBamAuthPage || window.__BimBamFeedFiltersMounted) return;
  if (!["facebook.com", "www.facebook.com", "m.facebook.com"].includes(window.location.hostname)) {
    return;
  }

  const POST_MESSAGE_SELECTOR = [
    '[data-ad-comet-preview="message"]',
    '[data-ad-preview="message"]',
  ].join(",");
  let panel;
  let reopenButton;
  let searchInput;
  let typeSelect;
  let hideCheckbox;
  let status;
  let observer;
  let scheduledUpdate = 0;
  let isOpen = true;

  window.__BimBamFeedFiltersMounted = true;

  function getSettings() {
    return window.BimBam?.getState?.() || {};
  }

  function isEnabled() {
    return Boolean(getSettings().feedFilterEnabled);
  }

  function createButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function ensurePanel() {
    if (!document.body || panel) return;

    panel = document.createElement("section");
    panel.id = "bimbam-feed-filter-panel";
    panel.setAttribute("aria-label", "Tìm kiếm và lọc bài viết trên trang");
    panel.setAttribute("data-bimbam-ui", "true");

    const header = document.createElement("header");
    const title = document.createElement("strong");
    title.textContent = "Lọc nội dung đang hiển thị";
    header.appendChild(title);
    header.appendChild(createButton("Thu gọn", "bimbam-feed-filter-close", closePanel));

    searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.placeholder = "Tìm từ khóa trong bài viết";
    searchInput.setAttribute("aria-label", "Tìm từ khóa trong bài viết đang hiển thị");
    searchInput.addEventListener("input", scheduleFilter);

    typeSelect = document.createElement("select");
    typeSelect.setAttribute("aria-label", "Lọc theo loại nội dung");
    for (const [value, label] of [
      ["all", "Mọi loại nội dung"],
      ["video", "Có video"],
      ["image", "Có ảnh"],
      ["link", "Có liên kết ngoài"],
    ]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      typeSelect.appendChild(option);
    }
    typeSelect.addEventListener("change", scheduleFilter);
    typeSelect.value = getSettings().feedFilterDefaultType || "all";

    const hideLabel = document.createElement("label");
    hideCheckbox = document.createElement("input");
    hideCheckbox.type = "checkbox";
    hideCheckbox.checked =
      Boolean(getSettings().feedFilterHideNonmatches) ||
      getSettings().feedFilterMode === "hidden";
    hideCheckbox.addEventListener("change", scheduleFilter);
    const hideText = document.createElement("span");
    hideText.textContent = "Ẩn bài không khớp";
    hideLabel.append(hideCheckbox, hideText);

    status = document.createElement("p");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    panel.append(header, searchInput, typeSelect, hideLabel, status);
    document.body.appendChild(panel);

    reopenButton = createButton("Mở bộ lọc", "bimbam-feed-filter-reopen", openPanel);
    reopenButton.id = "bimbam-feed-filter-reopen";
    reopenButton.setAttribute("aria-label", "Mở bộ lọc bài viết");
    document.body.appendChild(reopenButton);
    reopenButton.hidden = true;
  }

  function getPostCards() {
    const cards = new Set();
    document.querySelectorAll(POST_MESSAGE_SELECTOR).forEach((message) => {
      const card = message.closest('[role="article"]');
      if (card && !card.closest("[data-bimbam-ui]")) cards.add(card);
    });
    return [...cards];
  }

  function isSafeMode() {
    return Boolean(window.BimBam?.getState?.().safeMode);
  }

  function hasImage(card) {
    return [...card.querySelectorAll("img")].some((image) => {
      const bounds = image.getBoundingClientRect();
      return Math.max(image.naturalWidth || 0, bounds.width) >= 160 &&
        Math.max(image.naturalHeight || 0, bounds.height) >= 120;
    });
  }

  function hasExternalLink(card) {
    return [...card.querySelectorAll('a[href^="http"]')].some((link) => {
      try {
        const url = new URL(link.href, window.location.href);
        return url.hostname !== "facebook.com" &&
          !url.hostname.endsWith(".facebook.com") &&
          url.hostname !== "messenger.com" &&
          !url.hostname.endsWith(".messenger.com");
      } catch {
        return false;
      }
    });
  }

  function matchesType(card, type) {
    if (type === "video") return Boolean(card.querySelector("video"));
    if (type === "image") return hasImage(card);
    if (type === "link") return hasExternalLink(card);
    return true;
  }

  function matchesBlockedKeywords(text) {
    const keywords = String(getSettings().feedFilterBlockedKeywords || "")
      .split(",")
      .map((keyword) => keyword.trim().toLocaleLowerCase())
      .filter(Boolean);
    return keywords.some((keyword) => text.includes(keyword));
  }

  function applyFilters() {
    scheduledUpdate = 0;
    if (!panel) return;

    const cards = getPostCards();
    if (cards.length === 0) {
      panel.hidden = true;
      reopenButton.hidden = true;
      return;
    }
    if (!isOpen) {
      panel.hidden = true;
      reopenButton.hidden = false;
      return;
    }
    panel.hidden = false;
    reopenButton.hidden = true;
    if (isSafeMode()) {
      clearFilterMarks();
      status.textContent = "Bộ lọc tạm dừng trong Safe Mode.";
      return;
    }

    const query = searchInput.value.trim().toLocaleLowerCase();
    const type = typeSelect.value;
    let matched = 0;

    for (const card of cards) {
      const message = card.querySelector(POST_MESSAGE_SELECTOR);
      const text = String(message?.innerText || message?.textContent || "").toLocaleLowerCase();
      const matches =
        (!query || text.includes(query)) &&
        !matchesBlockedKeywords(text) &&
        matchesType(card, type);
      card.dataset.bimbamFeedFilterMatch = String(matches);
      card.classList.toggle("bimbam-feed-filter-nonmatch", !matches);
      card.classList.toggle(
        "bimbam-feed-filter-dim",
        !matches &&
        getSettings().feedFilterMode !== "hidden" &&
        !hideCheckbox.checked
      );
      card.classList.toggle(
        "bimbam-feed-filter-hidden",
        !matches && hideCheckbox.checked
      );
      if (matches) matched += 1;
    }

    status.textContent = query || type !== "all"
      ? `${matched} / ${cards.length} bài đang hiển thị khớp bộ lọc.`
      : `${cards.length} bài đang hiển thị.`;
  }

  function scheduleFilter() {
    if (scheduledUpdate) window.clearTimeout(scheduledUpdate);
    scheduledUpdate = window.setTimeout(applyFilters, 120);
  }

  function closePanel() {
    isOpen = false;
    observer?.disconnect();
    observer = null;
    clearFilterMarks();
    panel.hidden = true;
    reopenButton.hidden = false;
  }

  function openPanel() {
    isOpen = true;
    panel.hidden = false;
    reopenButton.hidden = true;
    mount();
    searchInput.focus();
  }

  function clearFilterMarks() {
    document.querySelectorAll(".bimbam-feed-filter-nonmatch, .bimbam-feed-filter-dim, .bimbam-feed-filter-hidden").forEach((card) => {
      card.classList.remove("bimbam-feed-filter-nonmatch", "bimbam-feed-filter-dim", "bimbam-feed-filter-hidden");
      delete card.dataset.bimbamFeedFilterMatch;
    });
  }

  function mount() {
    if (!document.body || observer) return;
    ensurePanel();
    if (!isEnabled()) {
      panel.hidden = true;
      reopenButton.hidden = true;
      clearFilterMarks();
      return;
    }
    observer = new MutationObserver((records) => {
      if (!isOpen) return;
      if (records.some((record) =>
        [...record.addedNodes].some((node) =>
          node instanceof Element &&
          (node.matches(POST_MESSAGE_SELECTOR) ||
            node.querySelector(POST_MESSAGE_SELECTOR))
        )
      )) {
        scheduleFilter();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    applyFilters();
  }

  window.addEventListener("bimbam:state-changed", (event) => {
    if (event.detail?.safeMode) {
      clearFilterMarks();
      if (status) status.textContent = "Bộ lọc tạm dừng trong Safe Mode.";
    }
    if (!isEnabled()) {
      observer?.disconnect();
      observer = null;
      panel.hidden = true;
      reopenButton.hidden = true;
      clearFilterMarks();
      return;
    }
    if (panel) {
      typeSelect.value = getSettings().feedFilterDefaultType || "all";
      hideCheckbox.checked =
        Boolean(getSettings().feedFilterHideNonmatches) ||
        getSettings().feedFilterMode === "hidden";
    }
    if (isOpen) {
      if (!observer) mount();
      scheduleFilter();
    } else if (panel) {
      reopenButton.hidden = false;
    }
  });
  window.addEventListener("pagehide", () => {
    observer?.disconnect();
    observer = null;
    clearFilterMarks();
  });
  window.addEventListener("pageshow", mount);

  if (document.body) mount();
  else window.addEventListener("DOMContentLoaded", mount, { once: true });
})();
