(() => {
  if (window.__BimBamAuthPage) return;

  let modal = null;
  let fab = null;
  let activeSection = "general";

  const SECTIONS = [
    { id: "general", label: "Tổng quan", icon: "⌂" },
    { id: "appearance", label: "Giao diện", icon: "◐" },
    { id: "privacy", label: "Riêng tư", icon: "◈" },
    { id: "performance", label: "Hiệu năng", icon: "ϟ" },
    { id: "messaging", label: "Tin nhắn", icon: "✉" },
    { id: "system", label: "Hệ thống", icon: "⚙" },
  ];

  const TOGGLES = {
    appearance: [
      { key: "noAnim", label: "Tắt chuyển động", hint: "Giảm animation và transition." },
      { key: "lowGpu", label: "Giảm hiệu ứng đồ họa", hint: "Hạn chế shadow và blur nặng." },
      { key: "contain", label: "Tối ưu cuộn chat dài", hint: "Cô lập vùng render khi cuộn." },
      { key: "clean", label: "Dọn giao diện Messenger", hint: "Ẩn Stories và banner thừa." },
      { key: "focusMode", label: "Focus Mode", hint: "Ẩn cột phụ, quảng cáo và gợi ý khi đọc bài." },
      { key: "typingFocus", label: "Không làm phiền khi đang gõ", hint: "Tạm ẩn thông báo nổi và cột phụ khi soạn bài hoặc tin nhắn." },
      { key: "characterCount", label: "Đếm ký tự khi soạn", hint: "Hiện số ký tự; đánh dấu nội dung trên 5.000 ký tự là rất dài." },
      { key: "saveDraftsLocally", label: "Lưu nháp trên thiết bị", hint: "Tự lưu bản nháp tối đa 7 ngày. Tắt tùy chọn này để xóa các nháp đã lưu." },
      { key: "feedFilterEnabled", label: "Bộ lọc bài viết trên Bảng tin", hint: "Hiện bảng lọc/tìm kiếm cho bài đang tải trên Facebook." },
      { key: "feedFilterHideNonmatches", label: "Ẩn bài không khớp mặc định", hint: "Khi bật, bài không khớp sẽ bị ẩn thay vì chỉ làm mờ." },
      { key: "markRecentDuplicates", label: "Đánh dấu bài đã thấy", hint: "Đối chiếu cục bộ trong 7 ngày; chỉ lưu mã băm và thời gian, không lưu nội dung bài." },
      { key: "markDownloadLinks", label: "Đánh dấu liên kết tải xuống", hint: "Gắn nhãn tệp và liên kết tài liệu bên ngoài trong bài viết." },
      { key: "miniSidebar", label: "Mini Sidebar", hint: "Thu gọn thanh bên · Ctrl/Cmd + Shift + M." },
      { key: "zen", label: "Zen Mode", hint: "Tập trung vào cuộc trò chuyện · Ctrl/Cmd + Shift + F." },
      { key: "sigmaMode", label: "Sigma Effects", hint: "Bật hiệu ứng con trỏ và ambient." },
      { key: "dynamicIsland", label: "Dynamic Island", hint: "Hiện thanh công cụ nhanh." },
      { key: "autoHideLandscape", label: "Tự ẩn khi xoay ngang", hint: "Thu gọn thanh công cụ trên màn hình ngang." },
    ],
    privacy: [
      { key: "privacy", label: "Làm mờ nội dung", hint: "Làm mờ tên và nội dung trò chuyện." },
      { key: "autoBlurOnUnfocus", label: "Tự làm mờ khi chuyển cửa sổ", hint: "Khôi phục trạng thái trước khi cửa sổ mất focus." },
    ],
    performance: [
      { key: "autoMemoryTrim", label: "Tối ưu RAM ứng dụng", hint: "Chỉ giải phóng working set của chính ứng dụng." },
      { key: "batterySaver", label: "Tiết kiệm pin", hint: "Giảm hiệu ứng khi pin dưới 20%." },
      { key: "autoSaveSettings", label: "Tự lưu cài đặt", hint: "Lưu các tùy chọn trong hồ sơ trình duyệt trên thiết bị." },
      { key: "safeMode", label: "Safe Mode", hint: "Tắt các tùy chỉnh giao diện · Ctrl/Cmd + Shift + R." },
    ],
    messaging: [
      { key: "autoReadMessages", label: "Tự xem tin nhắn", hint: "Chỉ áp dụng với người có trong whitelist." },
      { key: "autoReplyMessages", label: "Tự trả lời", hint: "Chỉ áp dụng với người có trong whitelist." },
      { key: "autoReactMessages", label: "Tự thả cảm xúc", hint: "Chỉ áp dụng với người có trong whitelist." },
    ],
  };

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
  }

  function sectionIntro(title, description) {
    return `<header class="bimbam-settings-intro"><h2>${title}</h2><p>${description}</p></header>`;
  }

  function toggleRows(state, group) {
    return TOGGLES[group].map(({ key, label, hint }) => `
      <label class="bimbam-setting-row">
        <span class="bimbam-setting-copy">
          <strong>${label}</strong>
          <small>${hint}</small>
        </span>
        <input class="bimbam-switch" type="checkbox" data-setting="${key}" ${state[key] ? "checked" : ""} />
      </label>
    `).join("");
  }

  function selectField(id, label, value, options) {
    return `
      <label class="bimbam-field">
        <span>${label}</span>
        <select id="${id}">
          ${options.map(([optionValue, optionLabel]) =>
            `<option value="${optionValue}" ${value === optionValue ? "selected" : ""}>${optionLabel}</option>`
          ).join("")}
        </select>
      </label>
    `;
  }

  function numberField(id, label, value, min, max, suffix = "") {
    return `
      <label class="bimbam-field">
        <span>${label}</span>
        <span class="bimbam-number-control">
          <input id="${id}" type="number" value="${escapeHtml(value)}" min="${min}" max="${max}" step="1" />
          ${suffix ? `<small>${suffix}</small>` : ""}
        </span>
      </label>
    `;
  }

  function textField(id, label, value, placeholder) {
    return `
      <label class="bimbam-field bimbam-field-stack">
        <span>${label}</span>
        <textarea id="${id}" rows="3" placeholder="${placeholder}">${escapeHtml(value)}</textarea>
      </label>
    `;
  }

  function renderModalContent() {
    if (!modal) return;
    const state = window.BimBam.getState();
    const panes = `
      <section class="bimbam-settings-pane" data-pane="general">
        ${sectionIntro("Tổng quan", "Quản lý cài đặt chung của BimBimBam.")}
        <div class="bimbam-settings-card">
          <div class="bimbam-settings-profile">
            <div class="bimbam-settings-logo">M</div>
            <div><strong>BimBimBamBam</strong><small>Phiên bản ${escapeHtml(window.BimBam.appVersion || "—")}</small></div>
          </div>
          <div class="bimbam-settings-save">
            <span class="bimbam-save-dot"></span>
            <span id="bimbam-settings-save-status">Cài đặt được tự lưu trên thiết bị</span>
          </div>
        </div>
        <div class="bimbam-settings-card">
          ${sectionIntro("Giao diện thanh công cụ", "Chọn vị trí và kích thước Dynamic Island.")}
          <div class="bimbam-settings-grid">
            ${selectField("bimbam-island-position", "Vị trí", state.islandPosition, [["top", "Phía trên"], ["bottom", "Phía dưới"]])}
            ${selectField("bimbam-island-size", "Kích thước", state.islandSize, [["small", "Nhỏ"], ["medium", "Vừa"], ["large", "Lớn"]])}
          </div>
        </div>
        <div class="bimbam-settings-card">
          ${sectionIntro("Sao lưu và khôi phục", "Quản lý dữ liệu cài đặt và nháp cục bộ của tiện ích.")}
          <div class="bimbam-settings-actions">
            <div><strong>Xóa nháp đã lưu</strong><small>Chỉ xóa nháp soạn bài/tin nhắn lưu trong trình duyệt.</small></div>
            <button id="bimbam-clear-drafts" class="bimbam-secondary-button" type="button">Xóa nháp</button>
          </div>
          <div class="bimbam-settings-actions">
            <div><strong>Khôi phục mặc định</strong><small>Đưa mọi tùy chọn về trạng thái ban đầu.</small></div>
            <button id="bimbam-reset-settings" class="bimbam-secondary-button" type="button">Khôi phục</button>
          </div>
        </div>
      </section>

      <section class="bimbam-settings-pane" data-pane="appearance" hidden>
        ${sectionIntro("Giao diện", "Tùy chỉnh Messenger, Focus Mode và thanh công cụ theo cách bạn làm việc.")}
        <div class="bimbam-settings-card">
          ${selectField("bimbam-theme-select", "Chủ đề", state.theme, [["default", "Mặc định"], ["oled", "OLED đen"], ["slate", "Slate tối giản"]])}
          ${selectField("bimbam-feed-filter-mode", "Cách xử lý bài không khớp", state.feedFilterMode, [["dim", "Làm mờ nhẹ"], ["hidden", "Ẩn bài"]])}
          ${selectField("bimbam-feed-filter-default-type", "Loại bài mặc định", state.feedFilterDefaultType, [["all", "Mọi loại nội dung"], ["video", "Có video"], ["image", "Có ảnh"], ["link", "Có liên kết ngoài"]])}
          ${textField("bimbam-feed-filter-blocked", "Từ khóa chặn, phân cách bằng dấu phẩy", state.feedFilterBlockedKeywords, "ví dụ: quảng cáo, clickbait, giveaway")}
          ${toggleRows(state, "appearance")}
        </div>
      </section>

      <section class="bimbam-settings-pane" data-pane="privacy" hidden>
        ${sectionIntro("Riêng tư", "Kiểm soát nội dung hiển thị và tự động hóa tin nhắn.")}
        <div class="bimbam-settings-card">
          ${toggleRows(state, "privacy")}
          ${textField("bimbam-whitelist", "Whitelist theo dõi", state.whitelist, "Tên miền hoặc tiến trình, phân cách bằng dấu phẩy")}
        </div>
        <div class="bimbam-settings-note">Mẹo: di chuột lên nội dung bị làm mờ để xem tạm thời.</div>
      </section>

      <section class="bimbam-settings-pane" data-pane="performance" hidden>
        ${sectionIntro("Hiệu năng", "Các thay đổi bộ nhớ chỉ tác động lên tiến trình ứng dụng.")}
        <div class="bimbam-settings-card">
          ${toggleRows(state, "performance")}
          <div class="bimbam-settings-grid">
            ${numberField("bimbam-memory-threshold", "Ngưỡng RAM trống", state.memoryThresholdMb, 256, 32768, "MB")}
            ${numberField("bimbam-ram-percent", "Ngưỡng cảnh báo", state.ramThresholdPercent, 50, 95, "%")}
          </div>
        </div>
      </section>

      <section class="bimbam-settings-pane" data-pane="messaging" hidden>
        ${sectionIntro("Tin nhắn", "Tự động hóa có giới hạn thời gian và chỉ áp dụng với whitelist.")}
        <div class="bimbam-settings-card">
          ${toggleRows(state, "messaging")}
          ${textField("bimbam-message-whitelist", "Whitelist tin nhắn", state.autoMessageWhitelist, "Tên người hoặc trang, phân cách bằng dấu phẩy")}
          <div class="bimbam-settings-grid">
            <label class="bimbam-field bimbam-field-stack">
              <span>Nội dung tự trả lời</span>
              <input id="bimbam-auto-reply" type="text" value="${escapeHtml(state.autoReplyText)}" />
            </label>
            <label class="bimbam-field">
              <span>Cảm xúc tự thả</span>
              <select id="bimbam-auto-reaction">
                ${["👍", "❤️", "😂", "😮", "😢", "😠"].map((emoji) =>
                  `<option value="${emoji}" ${state.autoReaction === emoji ? "selected" : ""}>${emoji}</option>`
                ).join("")}
              </select>
            </label>
          </div>
          ${numberField("bimbam-auto-duration", "Thời gian tự động hóa", state.autoActionDurationMinutes, 1, 60, "phút")}
        </div>
        <div class="bimbam-settings-warning">Tính năng tự đọc, tự trả lời và tự thả cảm xúc có thể tạo hành động trên Messenger. Chỉ bật khi bạn chủ động muốn sử dụng.</div>
      </section>

      <section class="bimbam-settings-pane" data-pane="system" hidden>
        ${sectionIntro("Hệ thống", "Cập nhật ứng dụng và tùy chọn khởi động.")}
        <div class="bimbam-settings-card">
          <label class="bimbam-setting-row">
            <span class="bimbam-setting-copy"><strong>Tự mở Bảng tin khi khởi động</strong><small>Hiện ô tạo bài viết như ảnh ngay khi mở ứng dụng.</small></span>
            <input id="bimbam-auto-open-feed" class="bimbam-switch" type="checkbox" />
          </label>
          <p id="bimbam-auto-open-feed-status" class="bimbam-inline-status"></p>
          <label class="bimbam-setting-row">
            <span class="bimbam-setting-copy"><strong>Khởi động cùng hệ thống</strong><small>Mở BimBimBamBam khi đăng nhập máy tính.</small></span>
            <input id="bimbam-autostart" class="bimbam-switch" type="checkbox" />
          </label>
          <p id="bimbam-autostart-status" class="bimbam-inline-status"></p>
        </div>
        <div class="bimbam-settings-card bimbam-settings-actions">
          <div><strong>Cập nhật ứng dụng</strong><small>Kiểm tra phiên bản mới nhất.</small></div>
          <button id="bimbam-check-update" class="bimbam-secondary-button" type="button">Kiểm tra cập nhật</button>
        </div>
        <div class="bimbam-settings-note">Tùy chọn được lưu trong hồ sơ ứng dụng trên thiết bị này.</div>
      </section>
    `;

    modal.innerHTML = `
      <div class="bimbam-settings-panel" role="dialog" aria-modal="true" aria-labelledby="bimbam-settings-title">
        <header class="bimbam-settings-header">
          <div class="bimbam-settings-heading">
            <div class="bimbam-settings-logo">M</div>
            <div><h1 id="bimbam-settings-title">Cài đặt</h1><p>Tùy chỉnh trải nghiệm Messenger</p></div>
          </div>
          <button class="bimbam-settings-close" type="button" aria-label="Đóng cài đặt">×</button>
        </header>
        <div class="bimbam-settings-layout">
          <nav class="bimbam-settings-nav" aria-label="Nhóm cài đặt">
            ${SECTIONS.map(({ id, label, icon }) => `
              <button type="button" class="bimbam-settings-nav-item" data-section="${id}" aria-selected="${id === activeSection}">
                <span aria-hidden="true">${icon}</span><span>${label}</span>
              </button>
            `).join("")}
          </nav>
          <main class="bimbam-settings-content">${panes}</main>
        </div>
        <footer class="bimbam-settings-footer">
          <span>Thay đổi được tự lưu</span>
          <button class="bimbam-secondary-button bimbam-settings-done" type="button">Xong</button>
        </footer>
      </div>
    `;

    modal.querySelector(".bimbam-settings-close").onclick = closeSettings;
    modal.querySelector(".bimbam-settings-done").onclick = closeSettings;
    modal.querySelectorAll("[data-section]").forEach((button) => {
      button.onclick = () => selectSection(button.dataset.section);
    });
    modal.querySelector("#bimbam-theme-select").onchange = (event) => {
      window.BimBam.setState({ theme: event.target.value });
    };
    const clearDraftsButton = modal.querySelector("#bimbam-clear-drafts");
    if (clearDraftsButton) {
      clearDraftsButton.onclick = () => {
        let deleted = 0;
        try {
          for (let index = localStorage.length - 1; index >= 0; index -= 1) {
            const key = localStorage.key(index);
            if (key?.startsWith("bimbam_composer_draft_v1:")) {
              localStorage.removeItem(key);
              deleted += 1;
            }
          }
          window.BimBam.showToast?.(
            deleted ? `Đã xóa ${deleted} nháp cục bộ.` : "Không có nháp cục bộ để xóa."
          );
        } catch (error) {
          window.BimBam.showToast?.("Không thể xóa nháp cục bộ.");
          console.error("Could not clear local drafts:", error);
        }
      };
    }
    const resetButton = modal.querySelector("#bimbam-reset-settings");
    if (resetButton) {
      resetButton.onclick = () => {
        if (!window.confirm("Khôi phục mọi cài đặt BimBimBamBam về mặc định?")) return;
        window.BimBam.resetState?.();
        renderModalContent();
        window.BimBam.showToast?.("Đã khôi phục cài đặt mặc định.");
      };
    }
    modal.querySelector("#bimbam-feed-filter-mode").onchange = (event) => {
      window.BimBam.setState({ feedFilterMode: event.target.value });
    };
    modal.querySelector("#bimbam-feed-filter-default-type").onchange = (event) => {
      window.BimBam.setState({ feedFilterDefaultType: event.target.value });
    };
    modal.querySelector("#bimbam-feed-filter-blocked").onchange = (event) => {
      window.BimBam.setState({ feedFilterBlockedKeywords: event.target.value.trim() });
    };
    modal.querySelector("#bimbam-island-position").onchange = (event) => {
      window.BimBam.setState({ islandPosition: event.target.value });
    };
    modal.querySelector("#bimbam-island-size").onchange = (event) => {
      window.BimBam.setState({ islandSize: event.target.value });
    };
    modal.querySelector("#bimbam-ram-percent").onchange = (event) => {
      updateNumberSetting(event, "ramThresholdPercent", state.ramThresholdPercent, 50, 95, "Ngưỡng cảnh báo phải từ 50 đến 95%.");
    };
    modal.querySelector("#bimbam-memory-threshold").onchange = (event) => {
      updateNumberSetting(event, "memoryThresholdMb", state.memoryThresholdMb, 256, 32768, "Ngưỡng RAM phải từ 256 đến 32768 MB.");
    };
    modal.querySelector("#bimbam-auto-duration").onchange = (event) => {
      updateNumberSetting(event, "autoActionDurationMinutes", state.autoActionDurationMinutes, 1, 60, "Thời gian phải từ 1 đến 60 phút.");
    };
    modal.querySelector("#bimbam-whitelist").onchange = (event) => {
      window.BimBam.setState({ whitelist: event.target.value.trim() });
    };
    modal.querySelector("#bimbam-message-whitelist").onchange = (event) => {
      window.BimBam.setState({ autoMessageWhitelist: event.target.value.trim() });
    };
    modal.querySelector("#bimbam-auto-reply").onchange = (event) => {
      window.BimBam.setState({ autoReplyText: event.target.value.trim() });
    };
    modal.querySelector("#bimbam-auto-reaction").onchange = (event) => {
      window.BimBam.setState({ autoReaction: event.target.value });
    };
    modal.querySelectorAll("[data-setting]").forEach((input) => {
      input.onchange = () => window.BimBam.setState({ [input.dataset.setting]: input.checked });
    });

    const updateButton = modal.querySelector("#bimbam-check-update");
    updateButton.onclick = () => {
      if (typeof window.BimBam.checkForUpdate !== "function") {
        window.BimBam.showToast?.("Không thể tải chức năng kiểm tra cập nhật.");
        return;
      }
      window.BimBam.checkForUpdate(true);
    };
    configureAutoOpenFeed();
    configureAutostart();
    selectSection(activeSection);
    updateSaveStatus();
  }

  function updateNumberSetting(event, key, previousValue, min, max, message) {
    const value = Number(event.target.value);
    if (!Number.isInteger(value) || value < min || value > max) {
      event.target.value = String(previousValue);
      window.BimBam.showToast?.(message);
      return;
    }
    window.BimBam.setState({ [key]: value });
  }

  function selectSection(sectionId) {
    if (!SECTIONS.some(({ id }) => id === sectionId)) return;
    activeSection = sectionId;
    modal?.querySelectorAll("[data-section]").forEach((button) => {
      button.setAttribute("aria-selected", String(button.dataset.section === sectionId));
    });
    modal?.querySelectorAll("[data-pane]").forEach((pane) => {
      pane.hidden = pane.dataset.pane !== sectionId;
    });
  }

  function configureAutostart() {
    const input = modal?.querySelector("#bimbam-autostart");
    const status = modal?.querySelector("#bimbam-autostart-status");
    const invoke = window.__TAURI__?.core?.invoke;
    if (!input || !status) return;
    if (!invoke) {
      input.disabled = true;
      status.textContent = "Tùy chọn này chỉ có trong ứng dụng desktop.";
      return;
    }

    input.disabled = true;
    status.textContent = "Đang tải trạng thái…";
    invoke("get_autostart_enabled")
      .then((enabled) => {
        if (!input.isConnected) return;
        input.checked = enabled;
        input.disabled = false;
        status.textContent = enabled ? "Đang bật." : "Đang tắt.";
      })
      .catch((error) => {
        if (!input.isConnected) return;
        input.disabled = true;
        status.textContent = "Không thể đọc cài đặt khởi động.";
        console.error("Could not read autostart setting:", error);
      });

    input.onchange = async () => {
      const enabled = input.checked;
      input.disabled = true;
      status.textContent = "Đang lưu…";
      try {
        await invoke("set_autostart_enabled", { enabled });
        status.textContent = enabled ? "Đã bật khởi động cùng hệ thống." : "Đã tắt khởi động cùng hệ thống.";
      } catch (error) {
        input.checked = !enabled;
        status.textContent = "Không thể lưu cài đặt khởi động.";
        console.error("Could not update autostart setting:", error);
      } finally {
        input.disabled = false;
      }
    };
  }

  function configureAutoOpenFeed() {
    const input = modal?.querySelector("#bimbam-auto-open-feed");
    const status = modal?.querySelector("#bimbam-auto-open-feed-status");
    const invoke = window.__TAURI__?.core?.invoke;
    if (!input || !status) return;
    if (!invoke) {
      input.disabled = true;
      status.textContent = "Tùy chọn này chỉ có trong ứng dụng desktop.";
      return;
    }

    input.disabled = true;
    status.textContent = "Đang tải trạng thái…";
    invoke("get_auto_open_feed")
      .then((enabled) => {
        if (!input.isConnected) return;
        input.checked = enabled;
        input.disabled = false;
        status.textContent = enabled
          ? "Đang bật. Ứng dụng sẽ mở Bảng tin sau khi xác thực."
          : "Đang tắt. Ứng dụng sẽ mở Messenger sau khi xác thực.";
      })
      .catch((error) => {
        if (!input.isConnected) return;
        input.disabled = true;
        status.textContent = "Không thể đọc cài đặt trang khởi động.";
        console.error("Could not read startup page setting:", error);
      });

    input.onchange = async () => {
      const enabled = input.checked;
      input.disabled = true;
      status.textContent = "Đang lưu…";
      try {
        await invoke("set_auto_open_feed", { enabled });
        status.textContent = enabled
          ? "Đã bật. Bảng tin sẽ mở vào lần khởi động ứng dụng tiếp theo."
          : "Đã tắt. Messenger sẽ mở vào lần khởi động ứng dụng tiếp theo.";
      } catch (error) {
        input.checked = !enabled;
        status.textContent = "Không thể lưu cài đặt trang khởi động.";
        console.error("Could not update startup page setting:", error);
      } finally {
        input.disabled = false;
      }
    };
  }

  function updateSaveStatus(savedAt = Date.now()) {
    const status = modal?.querySelector("#bimbam-settings-save-status");
    if (!status) return;
    status.textContent = `Đã tự lưu lúc ${new Date(savedAt).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  }

  function closeSettings() {
    if (modal) modal.style.display = "none";
  }

  function ensureUI() {
    if (!document.body) return;
    if (!fab) {
      fab = document.createElement("button");
      fab.id = "bimbam-settings-fab";
      fab.type = "button";
      fab.innerHTML = window.BimBam.settingsIconSvg;
      fab.title = "Mở cài đặt (Ctrl/Cmd + ,)";
      fab.setAttribute("aria-label", "Mở cài đặt");
      fab.onclick = () => window.BimBam.toggleSettingsModal();
      document.body.appendChild(fab);
    }
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "bimbam-settings-modal";
      modal.addEventListener("click", (event) => {
        if (event.target === modal) closeSettings();
      });
      modal.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeSettings();
      });
      document.body.appendChild(modal);
    }
  }

  window.BimBam.toggleSettingsModal = () => {
    ensureUI();
    if (!modal) return;
    if (modal.style.display === "flex") {
      closeSettings();
      return;
    }
    renderModalContent();
    modal.style.display = "flex";
  };

  window.addEventListener("DOMContentLoaded", ensureUI, { once: true });
  window.addEventListener("bimbam:state-changed", () => {
    if (modal?.style.display === "flex") renderModalContent();
  });
  window.addEventListener("bimbam:settings-saved", (event) => {
    if (modal?.style.display === "flex") updateSaveStatus(event.detail?.savedAt);
  });
})();
