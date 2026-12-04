(() => {
  if (window.__BimBamAuthPage) return;
  const CACHE_KEY = "bimbimbambam_signed_update_check_v2";
  const CACHE_TTL = 6 * 60 * 60 * 1000;
  const RELEASES_URL = "https://github.com/ki4807071-dotcom/facebook/releases/latest";

  let banner = null;
  let toast = null;

  function errorDetails(error) {
    const message = error instanceof Error ? error.message : String(error || "");
    return message.trim().slice(0, 240) || "Lỗi không xác định";
  }

  function showToast(message) {
    if (!document.body) return;
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "bimbam-update-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.display = "block";
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      toast.style.display = "none";
    }, 4000);
  }

  async function openReleasePage() {
    let invoked = false;
    try {
      if (window.__TAURI__?.core?.invoke) {
        await window.__TAURI__.core.invoke("open_external_url", { url: RELEASES_URL });
        invoked = true;
      }
    } catch (error) {
      console.warn("Không thể mở trang bằng Tauri Opener:", error);
    }

    if (!invoked) {
      const link = document.createElement("a");
      link.href = RELEASES_URL;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast("Đã mở trang tải trên trình duyệt");
    }
  }

  function showUpdateError(error) {
    if (!document.body) return;
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "bimbam-update-banner";
      document.body.appendChild(banner);
    }

    const title = document.createElement("strong");
    title.textContent = "Không thể cập nhật tự động";
    const details = document.createElement("span");
    details.className = "bimbam-update-notes";
    details.textContent = errorDetails(error);
    const downloadButton = document.createElement("button");
    downloadButton.id = "bimbam-update-download";
    downloadButton.type = "button";
    downloadButton.textContent = "Mở trang tải";
    downloadButton.addEventListener("click", openReleasePage);
    const closeButton = document.createElement("button");
    closeButton.id = "bimbam-update-close";
    closeButton.type = "button";
    closeButton.title = "Đóng";
    closeButton.textContent = "×";
    closeButton.addEventListener("click", () => {
      banner.style.display = "none";
    });

    banner.replaceChildren(title, details, downloadButton, closeButton);
    banner.style.display = "flex";
  }

  function showUpdate(update) {
    if (!document.body) return;
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "bimbam-update-banner";
      banner.setAttribute("role", "dialog");
      banner.setAttribute("aria-modal", "true");
      banner.setAttribute("aria-labelledby", "bimbam-update-title");
      banner.addEventListener("click", (event) => {
        if (event.target === banner) banner.style.display = "none";
      });
      banner.addEventListener("keydown", (event) => {
        if (event.key === "Escape") banner.style.display = "none";
      });
      document.body.appendChild(banner);
    }

    const dialog = document.createElement("section");
    dialog.className = "bimbam-update-dialog";
    const title = document.createElement("strong");
    title.id = "bimbam-update-title";
    title.textContent = `Có bản cập nhật ${update.version}`;
    const notes = document.createElement("span");
    notes.className = "bimbam-update-notes";
    notes.textContent = update.notes || "Phiên bản mới đã sẵn sàng để tải.";
    const actions = document.createElement("div");
    actions.className = "bimbam-update-actions";
    const installButton = document.createElement("button");
    installButton.id = "bimbam-update-download";
    installButton.type = "button";
    installButton.textContent = "Mở trang tải";
    const closeButton = document.createElement("button");
    closeButton.id = "bimbam-update-close";
    closeButton.type = "button";
    closeButton.textContent = "Để sau";

    closeButton.onclick = () => {
      banner.style.display = "none";
    };
    installButton.onclick = async () => {
      await openReleasePage();
    };

    actions.append(installButton, closeButton);
    dialog.append(title, notes, actions);
    banner.replaceChildren(dialog);
    banner.style.display = "flex";
  }

  async function checkForUpdate(force = false) {
    if (!document.body) return;

    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
        if (cached && Date.now() - cached.checkedAt < CACHE_TTL) {
          if (cached.update) {
            showUpdate(cached.update);
          }
          return;
        }
      } catch {}
    }

    try {
      const invoke = window.__TAURI__?.core?.invoke;
      if (!invoke) throw new Error("Ứng dụng chưa sẵn sàng để kiểm tra cập nhật.");
      const release = await invoke("get_latest_release");
      const latest = String(release?.tag_name || release?.name || "").replace(/^v/i, "");
      if (!latest) throw new Error("GitHub không trả về phiên bản mới nhất.");
      const current = String(window.BimBam.appVersion || "0.0.0").replace(/^v/i, "");
      const parts = (value) => value.split(".").map((part) => Number.parseInt(part, 10) || 0);
      const latestParts = parts(latest);
      const currentParts = parts(current);
      const difference = latestParts
        .map((part, index) => part - (currentParts[index] || 0))
        .find((value) => value !== 0);
      const githubUpdate = difference > 0 ? {
        version: latest,
        notes: String(release.body || "").slice(0, 500),
      } : null;
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ checkedAt: Date.now(), update: githubUpdate })
        );
      } catch (error) {
        console.warn("Không thể lưu bộ nhớ đệm kiểm tra cập nhật:", error);
      }

      if (githubUpdate) showUpdate(githubUpdate);
      else if (force) showToast("Ứng dụng đang là bản mới nhất");
    } catch (error) {
      console.error("Không thể kiểm tra cập nhật:", error);
      if (force) showToast(`Không thể kiểm tra cập nhật: ${errorDetails(error)}`);
    }
  }

  window.BimBam.checkForUpdate = checkForUpdate;

  window.addEventListener("DOMContentLoaded", () => {
    window.setTimeout(() => checkForUpdate(false), 1500);
  }, { once: true });

  if (window.__TAURI__?.event?.listen) {
    window.__TAURI__.event.listen("bimbam-check-update", () => {
      checkForUpdate(true);
    });
  }
})();
