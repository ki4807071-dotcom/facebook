(() => {
  if (window.__BimBamAuthPage) return;
  const event = window.__TAURI__?.event;
  if (!event?.listen) return;

  const getStableConversationId = () => {
    const candidates = [`${location.pathname}${location.search}`, location.hash];
    for (const value of candidates) {
      const match = String(value).match(/(?:\/t\/|\/e\/|thread_id=)([A-Za-z0-9_-]+)/);
      if (match) return match[1];
    }
    return null;
  };

  const focusComposer = () => {
    const composer =
      document.querySelector('[role="main"] [contenteditable="true"][role="textbox"]') ||
      document.querySelector('[role="main"] [contenteditable="true"]');
    if (!composer) return false;
    composer.focus();
    return document.activeElement === composer;
  };

  const openConversation = (conversationId) => {
    if (!conversationId) return false;
    const target = `/messages/t/${encodeURIComponent(conversationId)}`;
    if (location.pathname === target) return true;
    location.assign(new URL(target, location.origin).href);
    return true;
  };

  const banner = document.createElement("div");
  banner.style.cssText = "position:fixed;top:8px;right:8px;z-index:2147483647;padding:8px 12px;border-radius:8px;background:#1f2937;color:#fff;font:13px system-ui;display:none";
  document.documentElement.appendChild(banner);

  const showError = (message) => {
    banner.dataset.state = "error";
    banner.textContent = `! ${message}`;
    banner.style.display = "block";
    window.setTimeout(() => {
      banner.style.display = "none";
    }, 4000);
  };

  const showPending = (conversationId) => {
    banner.dataset.state = "pending";
    banner.textContent = "";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Open conversation";
    button.onclick = () => {
      if (!openConversation(conversationId)) {
        showError("Conversation no longer available");
        return;
      }
      banner.dataset.state = "pending";
    };
    banner.appendChild(button);
    banner.style.display = "block";
  };

  const waitForConversation = (conversationId, attempts = 20) => {
    if (getStableConversationId() === conversationId && focusComposer()) {
      banner.style.display = "none";
      banner.dataset.state = "ready";
      return;
    }
    if (attempts > 0) {
      window.setTimeout(() => waitForConversation(conversationId, attempts - 1), 250);
    } else {
      showError("Conversation no longer available");
    }
  };

  event.listen("quick-reply://activate", (eventPayload) => {
    const conversationId = String(eventPayload.payload || "").trim();
    if (!conversationId) return;
    if (!openConversation(conversationId)) {
      showError("Conversation no longer available");
      return;
    }
    waitForConversation(conversationId);
  });

  event.listen("quick-reply://pending-banner", (eventPayload) => {
    const conversationId = String(eventPayload.payload || "").trim();
    if (conversationId) showPending(conversationId);
  });
})();
