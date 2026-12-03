(() => {
  const isTauriAppPage =
    (window.location.protocol === "tauri:" && window.location.host === "localhost") ||
    (window.location.protocol === "http:" &&
      window.location.hostname.endsWith(".localhost"));
  window.__BimBamAuthPage = isTauriAppPage;
  if (!isTauriAppPage) return;

  function mountGate() {
    if (!document.body || document.getElementById("bimbam-auth-gate")) return;

    const gate = document.createElement("main");
    gate.id = "bimbam-auth-gate";
    gate.innerHTML = `
      <form class="bimbam-auth-card" id="bimbam-auth-form">
        <div class="bimbam-auth-mark">M</div>
        <h1>BimBimBamBam</h1>
        <p class="bimbam-auth-subtitle" id="bimbam-auth-prompt">Bước 1/2 · Nhập mật khẩu</p>
        <label class="bimbam-auth-label" for="bimbam-auth-credential" id="bimbam-auth-label">Mật khẩu</label>
        <input id="bimbam-auth-credential" type="password" inputmode="numeric" autocomplete="off" minlength="6" maxlength="6" pattern="[0-9]{6}" required />
        <button class="bimbam-auth-submit" type="submit" id="bimbam-auth-submit">Mở khóa</button>
        <p class="bimbam-auth-error" id="bimbam-auth-error" role="alert" aria-live="polite"></p>
        <small>Màn khóa cục bộ, không thay thế bảo vệ tài khoản Windows.</small>
      </form>
    `;
    document.body.replaceChildren(gate);

    const form = gate.querySelector("#bimbam-auth-form");
    const input = gate.querySelector("#bimbam-auth-credential");
    const prompt = gate.querySelector("#bimbam-auth-prompt");
    const label = gate.querySelector("#bimbam-auth-label");
    const submit = gate.querySelector("#bimbam-auth-submit");
    const error = gate.querySelector("#bimbam-auth-error");
    let step = "password";
    let busy = false;

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      const credential = input.value.trim();
      if (!credential) return;
      if (!window.__TAURI__?.core?.invoke) {
        error.textContent = "Ứng dụng chưa sẵn sàng. Hãy thử khởi động lại.";
        return;
      }

      busy = true;
      submit.disabled = true;
      error.textContent = "";
      try {
        await window.__TAURI__.core.invoke("unlock_app", {
          credential,
          step,
        });
        if (step === "password") {
          step = "question";
          prompt.textContent = "Bước 2/2 · Trả lời câu hỏi bảo mật";
          label.textContent = "Người yêu của người tạo ứng dụng tên gì?";
          input.type = "text";
          input.inputMode = "text";
          input.autocomplete = "off";
          input.removeAttribute("minlength");
          input.removeAttribute("pattern");
          input.maxLength = 128;
          input.value = "";
          submit.textContent = "Xác nhận câu trả lời";
          input.focus();
        } else {
          gate.classList.add("is-welcoming");
          gate.innerHTML = `
            <section class="bimbam-welcome" role="status" aria-live="polite">
              <div class="bimbam-welcome-orb"><span>M</span></div>
              <p>Xin chào</p>
              <h1>Chào mừng bạn trở lại</h1>
              <div class="bimbam-welcome-progress"><span></span></div>
            </section>
          `;
          const welcomeDuration = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
            ? 150
            : 1350;
          await new Promise((resolve) => window.setTimeout(resolve, welcomeDuration));
          await window.__TAURI__.core.invoke("finish_unlock");
        }
      } catch (unlockError) {
        const welcomeError = gate.querySelector(".bimbam-welcome");
        if (welcomeError) {
          welcomeError.innerHTML = `
            <div class="bimbam-auth-mark">!</div>
            <h1>Không thể mở ứng dụng</h1>
            <p class="bimbam-auth-error"></p>
            <button type="button" class="bimbam-auth-retry">Thử mở lại</button>
          `;
          welcomeError.querySelector(".bimbam-auth-error").textContent =
            String(unlockError?.message || unlockError);
          const retry = welcomeError.querySelector(".bimbam-auth-retry");
          retry.addEventListener("click", async () => {
            retry.disabled = true;
            try {
              await window.__TAURI__.core.invoke("finish_unlock");
            } catch (retryError) {
              welcomeError.querySelector(".bimbam-auth-error").textContent =
                String(retryError?.message || retryError);
              retry.disabled = false;
            }
          });
          return;
        }
        error.textContent = String(unlockError?.message || unlockError);
        input.value = "";
        input.focus();
      } finally {
        busy = false;
        submit.disabled = false;
      }
    });

    input.focus();
  }

  if (document.body) mountGate();
  else window.addEventListener("DOMContentLoaded", mountGate, { once: true });
})();
