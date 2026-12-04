(() => {
  if (window.__BimBamAuthPage) return;
  const PREFIX = "BBB1.";
  const ITERATIONS = 310_000;
  const MAX_PAYLOAD_BYTES = 1_000_000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let modal = null;
  let mode = "encrypt";

  function bytesToBase64Url(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(value) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Định dạng tin nhắn mã hóa không hợp lệ.");
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }

  async function deriveKey(passphrase, salt) {
    const material = await crypto.subtle.importKey(
      "raw",
      encoder.encode(passphrase.normalize("NFC")),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encrypt(plainText, passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt);
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plainText))
    );
    const payload = new Uint8Array(salt.length + iv.length + ciphertext.length);
    payload.set(salt);
    payload.set(iv, salt.length);
    payload.set(ciphertext, salt.length + iv.length);
    return PREFIX + bytesToBase64Url(payload);
  }

  async function decrypt(encryptedText, passphrase) {
    if (!encryptedText.startsWith(PREFIX)) {
      throw new Error(`Tin nhắn không có tiền tố ${PREFIX} tương thích.`);
    }
    const payload = base64UrlToBytes(encryptedText.slice(PREFIX.length));
    if (payload.length < 44 || payload.length > MAX_PAYLOAD_BYTES) {
      throw new Error("Độ dài tin nhắn mã hóa không hợp lệ.");
    }
    const salt = payload.subarray(0, 16);
    const iv = payload.subarray(16, 28);
    const ciphertext = payload.subarray(28);
    const key = await deriveKey(passphrase, salt);
    try {
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
      return decoder.decode(plaintext);
    } catch {
      throw new Error("Không giải mã được. Hãy kiểm tra mật khẩu và nội dung tin nhắn.");
    }
  }

  function ensureModal() {
    if (modal || !document.body) return;
    modal = document.createElement("div");
    modal.id = "bimbam-message-crypto";
    modal.setAttribute("role", "presentation");
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeModal();
    });
    modal.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        modal.querySelectorAll("button:not(:disabled), input:not(:disabled), textarea:not(:disabled)")
      ).filter((element) => element.offsetParent !== null);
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
    document.body.appendChild(modal);
  }

  function closeModal() {
    if (!modal) return;
    modal.querySelector("#bimbam-crypto-passphrase").value = "";
    modal.querySelector("#bimbam-crypto-input").value = "";
    modal.querySelector("#bimbam-crypto-output").value = "";
    modal.style.display = "none";
  }

  function render() {
    ensureModal();
    if (!modal) return;
    modal.innerHTML = `
      <section class="bimbam-crypto-card" role="dialog" aria-modal="true" aria-labelledby="bimbam-crypto-title">
        <header class="bimbam-crypto-header">
          <div>
            <h2 id="bimbam-crypto-title">Mã hóa tin nhắn</h2>
            <p>AES-GCM 256-bit · xử lý ngay trên thiết bị</p>
          </div>
          <button type="button" class="bimbam-crypto-close" aria-label="Đóng">×</button>
        </header>
        <div class="bimbam-crypto-tabs" role="tablist">
          <button type="button" role="tab" data-mode="encrypt">Mã hóa</button>
          <button type="button" role="tab" data-mode="decrypt">Giải mã</button>
        </div>
        <label class="bimbam-crypto-label" for="bimbam-crypto-passphrase">Mật khẩu chia sẻ (tối thiểu 12 ký tự)</label>
        <input id="bimbam-crypto-passphrase" type="password" minlength="12" maxlength="256" autocomplete="off" placeholder="Không được lưu; hãy chia sẻ riêng với người nhận" />
        <label class="bimbam-crypto-label" for="bimbam-crypto-confirm" id="bimbam-crypto-confirm-label">Nhập lại mật khẩu</label>
        <input id="bimbam-crypto-confirm" type="password" minlength="12" maxlength="256" autocomplete="off" placeholder="Xác nhận mật khẩu để tránh gửi nhầm khóa" />
        <label class="bimbam-crypto-label" for="bimbam-crypto-input" id="bimbam-crypto-input-label"></label>
        <textarea id="bimbam-crypto-input" rows="5" maxlength="1000000"></textarea>
        <div class="bimbam-crypto-actions">
          <button type="button" class="bimbam-crypto-run"></button>
          <button type="button" class="bimbam-crypto-copy" disabled>Sao chép kết quả</button>
        </div>
        <label class="bimbam-crypto-label" for="bimbam-crypto-output">Kết quả</label>
        <textarea id="bimbam-crypto-output" rows="4" readonly></textarea>
        <p class="bimbam-crypto-status" role="status" aria-live="polite"></p>
        <small>Người nhận cần dùng BimBimBamBam và cùng mật khẩu để giải mã. Không gửi mật khẩu cùng tin nhắn.</small>
      </section>
    `;

    modal.querySelector(".bimbam-crypto-close").addEventListener("click", closeModal);
    modal.querySelectorAll("[data-mode]").forEach((tab) => {
      tab.addEventListener("click", () => {
        mode = tab.dataset.mode;
        modal.querySelector("#bimbam-crypto-output").value = "";
        modal.querySelector(".bimbam-crypto-copy").disabled = true;
        modal.querySelector(".bimbam-crypto-status").textContent = "";
        updateMode();
        modal.querySelector("#bimbam-crypto-input").focus();
      });
    });
    modal.querySelector(".bimbam-crypto-run").addEventListener("click", runCrypto);
    modal.querySelector(".bimbam-crypto-copy").addEventListener("click", copyResult);
    updateMode();
  }

  function updateMode() {
    if (!modal) return;
    modal.querySelectorAll("[data-mode]").forEach((tab) => {
      const selected = tab.dataset.mode === mode;
      tab.classList.toggle("is-active", selected);
      tab.setAttribute("aria-selected", String(selected));
    });
    modal.querySelector("#bimbam-crypto-input-label").textContent =
      mode === "encrypt" ? "Nội dung cần mã hóa" : "Tin nhắn BBB1 cần giải mã";
    modal.querySelector(".bimbam-crypto-run").textContent =
      mode === "encrypt" ? "Mã hóa" : "Giải mã";
    modal.querySelector("#bimbam-crypto-input").placeholder =
      mode === "encrypt" ? "Nhập nội dung tin nhắn…" : "Dán tin nhắn bắt đầu bằng BBB1.…";
    modal.querySelector("#bimbam-crypto-title").textContent =
      mode === "encrypt" ? "Mã hóa tin nhắn" : "Giải mã tin nhắn";
    const confirmInput = modal.querySelector("#bimbam-crypto-confirm");
    const confirmLabel = modal.querySelector("#bimbam-crypto-confirm-label");
    confirmInput.style.display = mode === "encrypt" ? "block" : "none";
    confirmLabel.style.display = mode === "encrypt" ? "block" : "none";
    if (mode === "decrypt") confirmInput.value = "";
  }

  async function runCrypto() {
    const passphrase = modal.querySelector("#bimbam-crypto-passphrase").value;
    const confirmation = modal.querySelector("#bimbam-crypto-confirm").value;
    const input = modal.querySelector("#bimbam-crypto-input").value;
    const output = modal.querySelector("#bimbam-crypto-output");
    const button = modal.querySelector(".bimbam-crypto-run");
    const copyButton = modal.querySelector(".bimbam-crypto-copy");
    const status = modal.querySelector(".bimbam-crypto-status");
    status.textContent = "";
    output.value = "";
    copyButton.disabled = true;

    if (passphrase.length < 12) {
      status.textContent = "Hãy dùng mật khẩu chia sẻ dài ít nhất 12 ký tự.";
      return;
    }
    if (mode === "encrypt" && passphrase !== confirmation) {
      status.textContent = "Mật khẩu xác nhận chưa khớp.";
      return;
    }
    if (!input.trim()) {
      status.textContent = "Hãy nhập nội dung trước.";
      return;
    }
    if (!globalThis.crypto?.subtle) {
      status.textContent = "Mã hóa an toàn không khả dụng trong môi trường này.";
      return;
    }

    button.disabled = true;
    try {
      output.value = mode === "encrypt"
        ? await encrypt(input, passphrase)
        : await decrypt(input.trim(), passphrase);
      copyButton.disabled = false;
      status.textContent = mode === "encrypt"
        ? "Đã mã hóa. Sao chép và gửi phần kết quả cho người nhận."
        : "Đã giải mã thành công.";
    } catch (error) {
      status.textContent = String(error?.message || error);
    } finally {
      button.disabled = false;
    }
  }

  async function copyResult() {
    const output = modal.querySelector("#bimbam-crypto-output");
    const status = modal.querySelector(".bimbam-crypto-status");
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = "Đã sao chép kết quả.";
    } catch (error) {
      status.textContent = `Không thể sao chép: ${String(error?.message || error)}`;
    }
  }

  window.BimBam.toggleMessageCrypto = () => {
    ensureModal();
    if (!modal) return;
    if (modal.style.display === "grid") {
      closeModal();
      return;
    }
    mode = "encrypt";
    render();
    modal.style.display = "grid";
    modal.querySelector("#bimbam-crypto-passphrase").focus();
  };

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal?.style.display === "grid") closeModal();
  });

  if (!document.body) {
    window.addEventListener("DOMContentLoaded", ensureModal, { once: true });
  }
})();
