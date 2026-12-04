(() => {
  if (window.__BimBamAuthPage) return;
  const STORAGE_KEY = "bimbimbambam_state_v1";
  const CLEAN_DEFAULT_MIGRATION_KEY = "bimbimbambam_migration_clean_default_v1";

  const DEFAULT_STATE = {
    noAnim: true,
    lowGpu: true,
    contain: true,
    clean: false,
    zen: false,
    focusMode: false,
    typingFocus: false,
    characterCount: true,
    saveDraftsLocally: false,
    feedFilterEnabled: false,
    feedFilterHideNonmatches: false,
    feedFilterMode: "dim",
    feedFilterDefaultType: "all",
    feedFilterBlockedKeywords: "",
    markRecentDuplicates: false,
    markDownloadLinks: false,
    miniSidebar: false,
    privacy: false,
    autoBlurOnUnfocus: false,
    sigmaMode: false,
    theme: "default",
    safeMode: false,
    autoMemoryTrim: true,
    memoryThresholdMb: 1024,
    dynamicIsland: true,
    ramThresholdPercent: 80,
    islandPosition: "top",
    islandSize: "medium",
    autoHideLandscape: true,
    batterySaver: true,
    whitelist: "",
    autoReadMessages: false,
    autoReplyMessages: false,
    autoReactMessages: false,
    autoMessageWhitelist: "",
    autoReplyText: "Xin chào! Mình đã nhận được tin nhắn.",
    autoReaction: "👍",
    autoActionDurationMinutes: 1,
    autoActionUntil: 0,
    autoSaveSettings: true,
  };

  window.BimBam = window.BimBam || {};
  window.BimBam.settingsIconSvg = `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33h-.08a1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  `;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const state = raw ? { ...DEFAULT_STATE, ...JSON.parse(raw) } : { ...DEFAULT_STATE };
      if (localStorage.getItem(CLEAN_DEFAULT_MIGRATION_KEY) !== "done") {
        state.clean = false;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        localStorage.setItem(CLEAN_DEFAULT_MIGRATION_KEY, "done");
      }
      return state;
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState(nextState) {
    try {
      if (nextState.autoSaveSettings === false) return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      window.dispatchEvent(new CustomEvent("bimbam:settings-saved", {
        detail: { savedAt: Date.now() },
      }));
    } catch {}
  }

  let currentState = loadState();

  function syncDomClasses() {
    const html = document.documentElement;
    const managedClasses = [
      "bimbam-no-anim",
      "bimbam-low-gpu",
      "bimbam-contain",
      "bimbam-clean",
      "bimbam-zen",
      "bimbam-focus-mode",
      "bimbam-mini-sidebar",
      "bimbam-privacy",
      "bimbam-sigma",
      "bimbam-theme-oled",
      "bimbam-theme-slate",
    ];
    html.classList.remove(...managedClasses);

    if (currentState.safeMode) return;

    if (currentState.noAnim) html.classList.add("bimbam-no-anim");
    if (currentState.lowGpu) html.classList.add("bimbam-low-gpu");
    if (currentState.contain) html.classList.add("bimbam-contain");
    if (currentState.clean) html.classList.add("bimbam-clean");
    if (currentState.zen) html.classList.add("bimbam-zen");
    if (
      currentState.focusMode &&
      ["facebook.com", "www.facebook.com", "m.facebook.com"].includes(window.location.hostname)
    ) {
      html.classList.add("bimbam-focus-mode");
    }
    if (currentState.miniSidebar) html.classList.add("bimbam-mini-sidebar");
    if (currentState.privacy) html.classList.add("bimbam-privacy");
    if (currentState.sigmaMode) html.classList.add("bimbam-sigma");
    if (currentState.theme === "oled") html.classList.add("bimbam-theme-oled");
    if (currentState.theme === "slate") html.classList.add("bimbam-theme-slate");
  }

  window.BimBam.getState = () => ({ ...currentState });

  window.BimBam.setState = (patch) => {
    const enablingAutoAction = Boolean(
      patch.autoReadMessages === true ||
      patch.autoReplyMessages === true ||
      patch.autoReactMessages === true
    );
    if (enablingAutoAction) {
      const duration = Number(patch.autoActionDurationMinutes || currentState.autoActionDurationMinutes || 1);
      patch = {
        ...patch,
        autoActionUntil: Date.now() + Math.max(1, Math.min(60, duration)) * 60 * 1000,
      };
    }
    currentState = { ...currentState, ...patch };
    saveState(currentState);
    syncDomClasses();
    window.dispatchEvent(new CustomEvent("bimbam:state-changed", { detail: currentState }));
  };

  window.BimBam.toggleFlag = (key) => {
    window.BimBam.setState({ [key]: !currentState[key] });
  };

  window.BimBam.resetState = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    currentState = { ...DEFAULT_STATE };
    syncDomClasses();
    window.dispatchEvent(new CustomEvent("bimbam:state-changed", { detail: currentState }));
  };

  function focusComposerSoon() {
    setTimeout(() => {
      const composer =
        document.querySelector('[role="main"] [contenteditable="true"][role="textbox"]') ||
        document.querySelector('[role="main"] [contenteditable="true"]');
      if (composer) composer.focus();
    }, 120);
  }

  document.addEventListener("click", (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest('[role="navigation"] [role="listitem"]')
    ) {
      focusComposerSoon();
    }
  });

  if (document.documentElement) {
    syncDomClasses();
  }
  window.addEventListener("DOMContentLoaded", syncDomClasses, { once: true });
  window.setInterval(() => {
    if (
      currentState.autoActionUntil &&
      Date.now() >= currentState.autoActionUntil &&
      (currentState.autoReadMessages || currentState.autoReplyMessages || currentState.autoReactMessages)
    ) {
      window.BimBam.setState({
        autoReadMessages: false,
        autoReplyMessages: false,
        autoReactMessages: false,
        autoActionUntil: 0,
      });
    }
  }, 1000);
})();
