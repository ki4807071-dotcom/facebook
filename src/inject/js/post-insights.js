(() => {
  if (window.__BimBamAuthPage || window.__BimBamPostInsightsMounted) return;
  if (!["facebook.com", "www.facebook.com", "m.facebook.com"].includes(window.location.hostname)) {
    return;
  }

  const MESSAGE_SELECTOR = [
    '[data-ad-comet-preview="message"]',
    '[data-ad-preview="message"]',
  ].join(",");
  const SEEN_STORAGE_KEY = "bimbam_recent_post_hashes_v1";
  const SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_SEEN_POSTS = 300;
  const MIN_TEXT_LENGTH = 80;
  const DOWNLOAD_EXTENSIONS = new Set([
    "7z", "apk", "csv", "doc", "docx", "dmg", "exe", "gz", "ipa",
    "jpg", "jpeg", "mp3", "mp4", "pdf", "png", "ppt", "pptx", "rar",
    "tar", "txt", "xls", "xlsx", "zip",
  ]);
  let observer;
  let scheduledUpdate = 0;
  let storageWarningShown = false;

  window.__BimBamPostInsightsMounted = true;

  function getSettings() {
    return window.BimBam?.getState?.() || {};
  }

  function getCards() {
    const cards = new Set();
    document.querySelectorAll(MESSAGE_SELECTOR).forEach((message) => {
      const card = message.closest('[role="article"]');
      if (card && !card.closest("[data-bimbam-ui]")) cards.add(card);
    });
    return [...cards];
  }

  function getPostSignature(card) {
    const message = card.querySelector(MESSAGE_SELECTOR);
    const text = String(message?.innerText || message?.textContent || "")
      .normalize("NFKC")
      .toLocaleLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < MIN_TEXT_LENGTH) return "";

    const media = [...card.querySelectorAll("img, video")]
      .map((element) => element.currentSrc || element.src || "")
      .filter(Boolean)
      .slice(0, 4)
      .join("|");
    let hash = 0x811c9dc5;
    for (const character of `${text}\n${media}`) {
      hash ^= character.codePointAt(0);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  function loadSeenPosts() {
    const now = Date.now();
    try {
      const stored = JSON.parse(localStorage.getItem(SEEN_STORAGE_KEY) || "{}");
      if (!stored || Array.isArray(stored) || typeof stored !== "object") return {};
      return Object.fromEntries(
        Object.entries(stored)
          .filter(([, timestamp]) =>
            Number.isFinite(timestamp) &&
            timestamp <= now &&
            now - timestamp < SEEN_TTL_MS
          )
          .sort((left, right) => right[1] - left[1])
          .slice(0, MAX_SEEN_POSTS)
      );
    } catch (error) {
      if (!storageWarningShown) {
        console.warn("Không thể đọc lịch sử bài đã thấy:", error);
        storageWarningShown = true;
      }
      return {};
    }
  }

  function saveSeenPosts(seen) {
    try {
      localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(seen));
    } catch (error) {
      if (!storageWarningShown) {
        console.warn("Không thể lưu lịch sử bài đã thấy:", error);
        storageWarningShown = true;
      }
    }
  }

  function ensureBadgeContainer(card) {
    let container = card.querySelector(":scope > .bimbam-post-insight-badges");
    if (container) return container;
    container = document.createElement("div");
    container.className = "bimbam-post-insight-badges";
    container.setAttribute("data-bimbam-ui", "true");
    card.insertBefore(container, card.firstChild);
    return container;
  }

  function addBadge(container, label, kind) {
    const badge = document.createElement("span");
    badge.className = `bimbam-post-insight-badge bimbam-post-insight-${kind}`;
    badge.textContent = label;
    container.appendChild(badge);
  }

  function markDuplicates(cards) {
    const now = Date.now();
    const seen = loadSeenPosts();
    for (const card of cards) {
      const signature = getPostSignature(card);
      if (!signature) continue;

      const previouslyProcessed = card.dataset.bimbamPostSignature === signature;
      const isRecentDuplicate = Number.isFinite(seen[signature]) &&
        now - seen[signature] < SEEN_TTL_MS;
      card.dataset.bimbamPostSignature = signature;
      if (isRecentDuplicate) {
        card.dataset.bimbamRecentDuplicate = "true";
        const container = ensureBadgeContainer(card);
        if (!container.querySelector(".bimbam-post-insight-duplicate")) {
          addBadge(container, "Đã thấy gần đây", "duplicate");
        }
      } else {
        delete card.dataset.bimbamRecentDuplicate;
        if (!previouslyProcessed || !seen[signature]) seen[signature] = now;
      }
    }

    const entries = Object.entries(seen)
      .sort((left, right) => right[1] - left[1])
      .slice(0, MAX_SEEN_POSTS);
    saveSeenPosts(Object.fromEntries(entries));
  }

  function isDownloadLink(link) {
    try {
      const url = new URL(link.href, window.location.href);
      const extension = url.pathname.split(".").pop()?.toLowerCase();
      if (DOWNLOAD_EXTENSIONS.has(extension)) return true;
      return (
        url.hostname === "drive.google.com" && /\/file\/d\//.test(url.pathname)
      ) || (
        (url.hostname === "dropbox.com" || url.hostname.endsWith(".dropbox.com")) &&
        /\/s(?:cl)?\//.test(url.pathname)
      );
    } catch {
      return false;
    }
  }

  function markDownloadLinks(cards) {
    for (const card of cards) {
      for (const link of card.querySelectorAll('a[href^="http"]')) {
        if (!isDownloadLink(link)) continue;
        const parent = link.parentElement;
        if (!parent || parent.dataset.bimbamDownloadBadge === "true") continue;
        parent.dataset.bimbamDownloadBadge = "true";
        const badge = document.createElement("span");
        badge.className = "bimbam-download-link-badge";
        badge.textContent = "Tệp tải xuống";
        badge.setAttribute("data-bimbam-ui", "true");
        parent.insertBefore(badge, link.nextSibling);
      }
    }
  }

  function clearDuplicateMarks() {
    document.querySelectorAll(".bimbam-post-insight-duplicate").forEach((badge) => badge.remove());
    document.querySelectorAll("[data-bimbam-recent-duplicate]").forEach((card) => {
      delete card.dataset.bimbamRecentDuplicate;
      delete card.dataset.bimbamPostSignature;
    });
    try {
      localStorage.removeItem(SEEN_STORAGE_KEY);
    } catch (error) {
      console.warn("Không thể xóa lịch sử bài đã thấy:", error);
    }
  }

  function clearDownloadMarks() {
    document.querySelectorAll(".bimbam-download-link-badge").forEach((badge) => badge.remove());
    document.querySelectorAll('[data-bimbam-download-badge="true"]').forEach((parent) => {
      delete parent.dataset.bimbamDownloadBadge;
    });
  }

  function processVisiblePosts() {
    scheduledUpdate = 0;
    if (!getSettings().markRecentDuplicates && !getSettings().markDownloadLinks) return;
    const cards = getCards();
    if (getSettings().markRecentDuplicates) markDuplicates(cards);
    else clearDuplicateMarks();
    if (getSettings().markDownloadLinks) markDownloadLinks(cards);
    else clearDownloadMarks();
  }

  function scheduleUpdate() {
    if (scheduledUpdate) window.clearTimeout(scheduledUpdate);
    scheduledUpdate = window.setTimeout(processVisiblePosts, 150);
  }

  function mount() {
    if (!document.body || observer) return;
    if (!getSettings().markRecentDuplicates && !getSettings().markDownloadLinks) return;
    observer = new MutationObserver((records) => {
      if (records.some((record) =>
        [...record.addedNodes].some((node) =>
          node instanceof Element &&
          !node.closest("[data-bimbam-ui]") &&
          (node.matches(MESSAGE_SELECTOR) || node.querySelector(MESSAGE_SELECTOR))
        )
      )) scheduleUpdate();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    processVisiblePosts();
  }

  window.addEventListener("bimbam:state-changed", () => {
    if (!getSettings().markRecentDuplicates && !getSettings().markDownloadLinks) {
      observer?.disconnect();
      observer = null;
      clearDuplicateMarks();
      clearDownloadMarks();
      return;
    }
    if (!observer) mount();
    scheduleUpdate();
  });
  window.addEventListener("pagehide", () => {
    observer?.disconnect();
    observer = null;
  });
  window.addEventListener("pageshow", mount);
  if (document.body) mount();
  else window.addEventListener("DOMContentLoaded", mount, { once: true });
})();
