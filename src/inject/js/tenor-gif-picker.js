(() => {
  if (window.__BimBamAuthPage || location.hostname !== "tenor.com") return;

  const STYLE_ID = "bimbam-tenor-gif-picker-style";

  function showError(error) {
    console.error("Could not send Tenor GIF:", error);
    window.BimBam?.showToast?.(
      String(error?.message || error || "Không thể gửi GIF này. Hãy thử lại.")
    );
  }

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .bimbam-tenor-send-button {
        position: absolute;
        right: 10px;
        bottom: 10px;
        z-index: 20;
        padding: 8px 12px;
        border: 0;
        border-radius: 999px;
        background: #6c5ce7;
        color: #fff;
        font: 600 13px system-ui, sans-serif;
        cursor: pointer;
        box-shadow: 0 2px 12px #0008;
      }
      .bimbam-tenor-send-button:hover { background: #5143c7; }
      .bimbam-tenor-send-button:disabled { opacity: .65; cursor: wait; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function addSendButtons() {
    addStyle();
    document.querySelectorAll('a[href*="/view/"]').forEach((link) => {
      if (!(link instanceof HTMLAnchorElement) || link.querySelector(".bimbam-tenor-send-button")) return;
      let url;
      try {
        url = new URL(link.href);
      } catch {
        return;
      }
      if (url.protocol !== "https:" || url.hostname !== "tenor.com" || !url.pathname.startsWith("/view/")) {
        return;
      }
      if (!link.querySelector("img")) return;

      const button = document.createElement("button");
      button.type = "button";
      button.className = "bimbam-tenor-send-button";
      button.textContent = "Gửi GIF";
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.disabled = true;
        try {
          const invoke = window.__TAURI__?.core?.invoke;
          if (!invoke) throw new Error("Ứng dụng chưa sẵn sàng.");
          await invoke("select_tenor_gif", { gifUrl: url.href });
        } catch (error) {
          button.disabled = false;
          showError(error);
        }
      });

      if (getComputedStyle(link).position === "static") {
        link.style.position = "relative";
      }
      link.appendChild(button);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addSendButtons, { once: true });
  } else {
    addSendButtons();
  }

  new MutationObserver(addSendButtons).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
})();
