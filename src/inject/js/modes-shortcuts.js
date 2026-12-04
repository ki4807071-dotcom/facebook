(() => {
  if (window.__BimBamAuthPage) return;

  const POST_MESSAGE_SELECTOR = [
    '[data-ad-comet-preview="message"]',
    '[data-ad-preview="message"]',
  ].join(",");
  const LONG_POST_LENGTH = 700;
  const LONG_POST_HEIGHT = 280;
  const isFacebookPage = ["facebook.com", "www.facebook.com", "m.facebook.com"].includes(
    window.location.hostname
  );

  function addPostCollapseControl(message) {
    if (!(message instanceof HTMLElement) || message.dataset.bimbamCollapseReady) return;
    const textLength = (message.innerText || message.textContent || "").trim().length;
    if (textLength < LONG_POST_LENGTH || message.scrollHeight < LONG_POST_HEIGHT) return;

    message.dataset.bimbamCollapseReady = "true";
    message.dataset.bimbamPostCollapsed = "false";
    if (!message.id) message.id = `bimbam-post-${Math.random().toString(36).slice(2)}`;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "bimbam-post-collapse-button";
    button.textContent = "Thu gọn bài viết";
    button.setAttribute("aria-controls", message.id);
    button.setAttribute("aria-expanded", "true");
    button.addEventListener("click", () => {
      const collapsed = message.dataset.bimbamPostCollapsed !== "true";
      message.dataset.bimbamPostCollapsed = String(collapsed);
      button.textContent = collapsed ? "Xem toàn bộ bài viết" : "Thu gọn bài viết";
      button.setAttribute("aria-expanded", String(!collapsed));
    });
    message.insertAdjacentElement("afterend", button);
  }

  function inspectPostNode(node) {
    if (!(node instanceof Element)) return;
    if (node.matches(POST_MESSAGE_SELECTOR)) addPostCollapseControl(node);
    node.querySelectorAll(POST_MESSAGE_SELECTOR).forEach(addPostCollapseControl);
    const message = node.closest(POST_MESSAGE_SELECTOR);
    if (message) addPostCollapseControl(message);
  }

  function observeLongPosts() {
    if (!document.body || window.__BimBamPostCollapseObserver) return;
    window.__BimBamPostCollapseObserver = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach(inspectPostNode);
        if (record.target instanceof Element) {
          const message = record.target.closest(POST_MESSAGE_SELECTOR);
          if (message) addPostCollapseControl(message);
        }
      }
    });
    window.__BimBamPostCollapseObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    document.querySelectorAll(POST_MESSAGE_SELECTOR).forEach(addPostCollapseControl);
  }

  if (isFacebookPage) {
    if (document.body) observeLongPosts();
    else window.addEventListener("DOMContentLoaded", observeLongPosts, { once: true });
  }

  window.addEventListener(
    "keydown",
    (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;

      if (event.key === ",") {
        event.preventDefault();
        window.BimBam.toggleSettingsModal?.();
        return;
      }

      if (event.key.toLowerCase() === "k") {
        const searchInput =
          document.querySelector('[role="navigation"] input[type="search"]') ||
          document.querySelector('[role="navigation"] [aria-label*="search" i]') ||
          document.querySelector('[role="navigation"] [aria-label*="tìm kiếm" i]');
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
        return;
      }

      if (event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        window.BimBam.toggleFlag("zen");
        return;
      }

      if (event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        window.BimBam.toggleFlag("miniSidebar");
        return;
      }

      if (event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        window.BimBam.toggleFlag("sigmaMode");
        return;
      }

      if (!event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        window.BimBam.toggleFlag("privacy");
        return;
      }

      if (event.shiftKey && event.key.toLowerCase() === "r") {
        event.preventDefault();
        window.BimBam.toggleFlag("safeMode");
        return;
      }

      if (!event.shiftKey && /^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        const items = document.querySelectorAll('[role="navigation"] [role="listitem"]');
        const target =
          items[index]?.querySelector('a, [role="link"], [tabindex]') || items[index];
        if (target) {
          event.preventDefault();
          target.click();
        }
      }
    },
    true
  );
})();
