(() => {
  if (window.__BimBamAuthPage || window.__BimBamComposerUtilitiesMounted) return;
  if (!["facebook.com", "www.facebook.com", "m.facebook.com"].includes(window.location.hostname)) {
    return;
  }

  const DRAFT_PREFIX = "bimbam_composer_draft_v1:";
  const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_DRAFT_LENGTH = 20_000;
  const LONG_TEXT_WARNING = 5_000;
  const EDITOR_SELECTOR = [
    '[contenteditable="true"][role="textbox"]',
    'textarea:not([aria-label*="search" i])',
  ].join(",");
  let activeEditor = null;
  let counter;
  let draftControls;
  let draftStatus;
  const pendingDraftSaves = new Map();

  window.__BimBamComposerUtilitiesMounted = true;

  function getSettings() {
    return window.BimBam?.getState?.() || {};
  }

  function isComposer(target) {
    return target instanceof HTMLElement &&
      target.matches(EDITOR_SELECTOR) &&
      !target.closest("#bimbam-settings-modal, #bimbam-ferrari-effects, [data-bimbam-ui]");
  }

  function getText(editor) {
    return String("value" in editor ? editor.value : editor.innerText || editor.textContent || "");
  }

  function countCharacters(text) {
    return Array.from(text).length;
  }

  function hashText(value) {
    let hash = 0x811c9dc5;
    for (const character of value) {
      hash ^= character.codePointAt(0);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  function getDraftKey(editor) {
    const article = editor.closest('[role="article"]');
    const permalink = article?.querySelector(
      'a[href*="/posts/"], a[href*="/permalink/"], a[href*="/photo"], a[href*="/videos/"], a[href*="/reel/"], a[href*="story_fbid"], a[href*="fbid="]'
    )?.href;
    const label = editor.getAttribute("aria-label") || editor.getAttribute("data-placeholder") || "";
    const message = article?.querySelector(
      '[data-ad-comet-preview="message"], [data-ad-preview="message"]'
    );
    const articleContext = String(message?.innerText || message?.textContent || "").trim().slice(0, 240);
    const context = [
      window.location.pathname,
      window.location.search,
      permalink ? new URL(permalink, window.location.href).pathname + new URL(permalink, window.location.href).search : "",
      label,
      articleContext,
    ].join("\n");
    return `${DRAFT_PREFIX}${hashText(context)}`;
  }

  function ensureControls() {
    if (!document.body) return;
    if (!counter) {
      counter = document.createElement("div");
      counter.id = "bimbam-composer-counter";
      counter.setAttribute("aria-live", "polite");
      counter.setAttribute("data-bimbam-ui", "true");
      document.body.appendChild(counter);
    }
    if (!draftControls) {
      draftControls = document.createElement("div");
      draftControls.id = "bimbam-composer-draft";
      draftControls.setAttribute("data-bimbam-ui", "true");

      const restoreButton = document.createElement("button");
      restoreButton.type = "button";
      restoreButton.textContent = "Khôi phục nháp";
      restoreButton.addEventListener("click", restoreDraft);

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "Xóa nháp";
      deleteButton.addEventListener("click", deleteDraft);

      draftStatus = document.createElement("span");
      draftStatus.setAttribute("role", "status");
      draftControls.append(restoreButton, deleteButton, draftStatus);
      document.body.appendChild(draftControls);
    }
  }

  function positionControls(editor) {
    const bounds = editor.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 180, bounds.right - 172));
    const top = Math.max(8, Math.min(window.innerHeight - 42, bounds.bottom - 34));
    counter.style.left = `${left}px`;
    counter.style.top = `${top}px`;
    draftControls.style.left = `${left}px`;
    draftControls.style.top = `${Math.max(8, top - 42)}px`;
  }

  function updateCounter(editor) {
    ensureControls();
    if (!counter || !getSettings().characterCount) {
      if (counter) counter.hidden = true;
      return;
    }

    const count = countCharacters(getText(editor));
    counter.textContent = count > LONG_TEXT_WARNING
      ? `${count.toLocaleString("vi-VN")} ký tự · Có thể bị cắt gọn`
      : `${count.toLocaleString("vi-VN")} ký tự`;
    counter.classList.toggle("is-long", count > LONG_TEXT_WARNING);
    counter.hidden = false;
    positionControls(editor);
  }

  function readDraft(editor) {
    try {
      const key = getDraftKey(editor);
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (
        typeof draft?.text !== "string" ||
        typeof draft?.savedAt !== "number" ||
        Date.now() - draft.savedAt > DRAFT_TTL_MS
      ) {
        localStorage.removeItem(key);
        return null;
      }
      return { key, text: draft.text };
    } catch (error) {
      console.warn("Không thể đọc nháp đã lưu:", error);
      if (draftControls) {
        draftControls.hidden = false;
        draftStatus.textContent = "Không thể đọc nháp đã lưu.";
      }
      return null;
    }
  }

  function showDraftControls(editor) {
    ensureControls();
    if (!draftControls) return;
    if (!getSettings().saveDraftsLocally || getText(editor).trim()) {
      draftControls.hidden = true;
      return;
    }

    draftStatus.textContent = "";
    const draft = readDraft(editor);
    draftControls.dataset.error = "";
    if (!draft) {
      draftControls.hidden = Boolean(draftStatus.textContent);
      return;
    }
    draftControls.hidden = false;
    draftControls.dataset.draftKey = draft.key;
    draftControls.dataset.draftText = draft.text;
    positionControls(editor);
  }

  function saveDraft(editor) {
    if (!getSettings().saveDraftsLocally) return;
    const text = getText(editor);
    const key = getDraftKey(editor);

    if (!text.trim()) {
      const timer = pendingDraftSaves.get(key);
      if (timer) window.clearTimeout(timer);
      pendingDraftSaves.delete(key);
      try {
        localStorage.removeItem(key);
        showDraftControls(editor);
      } catch (error) {
        console.warn("Không thể xóa nháp cục bộ:", error);
      }
      return;
    }

    if (countCharacters(text) > MAX_DRAFT_LENGTH) {
      if (draftControls) draftControls.hidden = true;
      console.warn("Không lưu nháp dài hơn 20.000 ký tự để tránh chiếm dụng bộ nhớ.");
      return;
    }

    const previousTimer = pendingDraftSaves.get(key);
    if (previousTimer) window.clearTimeout(previousTimer);
    pendingDraftSaves.set(key, window.setTimeout(() => {
      persistDraft(key, text);
      pendingDraftSaves.delete(key);
    }, 350));
  }

  function persistDraft(key, text) {
    try {
      localStorage.setItem(key, JSON.stringify({ text, savedAt: Date.now() }));
      if (draftControls) draftControls.hidden = true;
    } catch (error) {
      console.warn("Không thể lưu nháp cục bộ:", error);
      if (draftControls) {
        draftControls.hidden = false;
        draftControls.dataset.draftKey = "";
        draftControls.dataset.draftText = "";
        draftStatus.textContent = "Không thể lưu nháp trên thiết bị.";
      }
    }
  }

  function flushPendingDrafts() {
    for (const [key, timer] of pendingDraftSaves) {
      window.clearTimeout(timer);
      pendingDraftSaves.delete(key);
    }
    if (activeEditor && getSettings().saveDraftsLocally) {
      const text = getText(activeEditor);
      if (text.trim() && countCharacters(text) <= MAX_DRAFT_LENGTH) {
        persistDraft(getDraftKey(activeEditor), text);
      }
    }
  }

  function clearSavedDrafts() {
    try {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(DRAFT_PREFIX)) localStorage.removeItem(key);
      }
    } catch (error) {
      console.warn("Không thể xóa các nháp cục bộ:", error);
    }
  }

  function restoreDraft() {
    if (!activeEditor || !getSettings().saveDraftsLocally || getText(activeEditor).trim()) return;
    const text = draftControls?.dataset.draftText;
    if (!text) return;

    activeEditor.focus();
    if ("value" in activeEditor) {
      const descriptor = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(activeEditor),
        "value"
      );
      descriptor?.set ? descriptor.set.call(activeEditor, text) : (activeEditor.value = text);
    } else {
      activeEditor.focus();
      const inserted = document.execCommand?.("insertText", false, text);
      if (!inserted) {
        activeEditor.replaceChildren(document.createTextNode(text));
        activeEditor.dispatchEvent(new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text,
        }));
      }
    }
    if ("value" in activeEditor) {
      activeEditor.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: text,
      }));
    }
    draftControls.hidden = true;
    updateCounter(activeEditor);
  }

  function deleteDraft() {
    const key = draftControls?.dataset.draftKey;
    if (!key) return;
    try {
      localStorage.removeItem(key);
      draftControls.hidden = true;
    } catch (error) {
      console.warn("Không thể xóa nháp cục bộ:", error);
    }
  }

  function setTypingFocus(enabled) {
    const active = enabled &&
      getSettings().typingFocus &&
      !getSettings().safeMode;
    document.documentElement.classList.toggle("bimbam-typing-focus", active);
  }

  function onFocusIn(event) {
    if (!isComposer(event.target)) return;
    activeEditor = event.target;
    updateCounter(activeEditor);
    showDraftControls(activeEditor);
    setTypingFocus(true);
  }

  function onFocusOut(event) {
    if (!isComposer(event.target)) return;
    window.setTimeout(() => {
      if (isComposer(document.activeElement)) {
        activeEditor = document.activeElement;
        updateCounter(activeEditor);
        showDraftControls(activeEditor);
        setTypingFocus(true);
        return;
      }
      activeEditor = null;
      if (counter) counter.hidden = true;
      if (draftControls) draftControls.hidden = true;
      setTypingFocus(false);
    }, 0);
  }

  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("input", (event) => {
    if (!isComposer(event.target)) return;
    activeEditor = event.target;
    updateCounter(activeEditor);
    saveDraft(activeEditor);
  }, true);
  document.addEventListener("scroll", () => {
    if (activeEditor) positionControls(activeEditor);
  }, { capture: true, passive: true });
  window.addEventListener("resize", () => {
    if (activeEditor) positionControls(activeEditor);
  }, { passive: true });
  window.addEventListener("bimbam:state-changed", () => {
    if (!getSettings().saveDraftsLocally) {
      for (const timer of pendingDraftSaves.values()) window.clearTimeout(timer);
      pendingDraftSaves.clear();
      clearSavedDrafts();
    }
    if (activeEditor) {
      updateCounter(activeEditor);
      showDraftControls(activeEditor);
      setTypingFocus(true);
    } else {
      setTypingFocus(false);
    }
  });
  window.addEventListener("pagehide", flushPendingDrafts);
  window.addEventListener("beforeunload", flushPendingDrafts);
})();
