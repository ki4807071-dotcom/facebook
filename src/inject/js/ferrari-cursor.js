(() => {
  if (window.__BimBamAuthPage || window.__BimBamFerrariEffectsMounted) return;
  if (!["facebook.com", "www.facebook.com", "m.facebook.com"].includes(window.location.hostname)) {
    return;
  }

  const assets = window.__BimBamEffectAssets;
  if (!assets?.smiley || !assets?.car || !assets?.sound) {
    console.error("Không thể tải ảnh hoặc âm thanh hiệu ứng Ferrari.");
    return;
  }

  window.__BimBamFerrariEffectsMounted = true;
  let car;
  let smiley;
  let memeSound;
  let animation;
  let lastPointer;
  let drag;
  let suppressNextClick = false;

  function getSettings() {
    return window.BimBam?.getState?.() || {};
  }

  function syncEffectsWithSettings() {
    if (!smiley || !car) return;
    const settings = getSettings();
    smiley.hidden = settings.smileyEnabled === false;

    const cursorImage = settings.cursorImage === "smiley" ? assets.smiley : assets.car;
    if (car.src !== cursorImage) car.src = cursorImage;

    if (settings.customCursorEnabled === false) hideCarCursor();
  }

  function activateSmiley() {
    if (animation) animation.cancel();

    const bounds = smiley.getBoundingClientRect();
    const centerX = bounds.left + bounds.width / 2;
    const halfWidth = bounds.width / 2;
    const leftTravel = Math.min(56, Math.max(0, centerX - halfWidth - 16));
    const rightTravel = Math.min(56, Math.max(0, window.innerWidth - centerX - halfWidth - 16));
    const baseTransform = smiley.classList.contains("is-positioned")
      ? "translate(-50%, -50%)"
      : "translateX(-50%)";
    animation = smiley.animate(
      [
        { transform: `${baseTransform} translateX(0) rotate(0deg)` },
        { transform: `${baseTransform} translateX(-${leftTravel}px) rotate(-8deg)` },
        { transform: `${baseTransform} translateX(${rightTravel}px) rotate(8deg)` },
        { transform: `${baseTransform} translateX(0) rotate(0deg)` },
      ],
      { duration: 1700, easing: "ease-in-out" }
    );
    animation.onfinish = () => {
      animation = null;
    };

    memeSound.pause();
    memeSound.currentTime = 0;
    memeSound.play().catch((error) => {
      console.warn("Không thể phát âm thanh meme:", error);
    });
  }

  function startSmileyDrag(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    if (animation) {
      animation.cancel();
      animation = null;
    }

    const bounds = smiley.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      centerX: bounds.left + bounds.width / 2,
      centerY: bounds.top + bounds.height / 2,
      moved: false,
    };
    smiley.setPointerCapture?.(event.pointerId);
  }

  function moveSmiley(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;

    drag.moved = true;
    event.preventDefault();
    smiley.classList.add("is-positioned");
    const halfWidth = smiley.offsetWidth / 2;
    const halfHeight = smiley.offsetHeight / 2;
    const centerX = Math.max(
      halfWidth,
      Math.min(window.innerWidth - halfWidth, drag.centerX + deltaX)
    );
    const centerY = Math.max(
      halfHeight,
      Math.min(window.innerHeight - halfHeight, drag.centerY + deltaY)
    );
    smiley.style.left = `${centerX}px`;
    smiley.style.top = `${centerY}px`;
  }

  function finishSmileyDrag(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    suppressNextClick = drag.moved;
    if (suppressNextClick) {
      window.setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    }
    drag = null;
  }

  function mountEffects() {
    if (!document.body || document.getElementById("bimbam-ferrari-effects")) return;

    const layer = document.createElement("div");
    layer.id = "bimbam-ferrari-effects";
    layer.setAttribute("aria-label", "Hiệu ứng Ferrari");

    smiley = document.createElement("img");
    smiley.id = "bimbam-ferrari-smiley";
    smiley.src = assets.smiley;
    smiley.alt = "Bấm để chạy qua lại và phát âm thanh";
    smiley.title = smiley.alt;
    smiley.setAttribute("role", "button");
    smiley.tabIndex = 0;
    smiley.addEventListener("pointerdown", startSmileyDrag);
    smiley.addEventListener("click", (event) => {
      if (suppressNextClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressNextClick = false;
        return;
      }
      activateSmiley();
    });
    smiley.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activateSmiley();
      }
    });

    car = document.createElement("img");
    car.id = "bimbam-ferrari-cursor";
    car.src = assets.car;
    car.alt = "";
    car.setAttribute("aria-hidden", "true");

    layer.append(smiley, car);
    document.body.appendChild(layer);

    memeSound = new Audio(assets.sound);
    memeSound.preload = "auto";
    memeSound.volume = 0.75;
    syncEffectsWithSettings();
  }

  function updateCarCursor(event) {
    if (event.pointerType === "touch") return;
    if (getSettings().customCursorEnabled === false) {
      hideCarCursor();
      return;
    }
    if (!car) mountEffects();
    if (!car) return;

    const deltaX = lastPointer ? event.clientX - lastPointer.x : 0;
    const deltaY = lastPointer ? event.clientY - lastPointer.y : 0;
    const direction = deltaX < 0 ? -1 : 1;
    const tilt = Math.max(-12, Math.min(12, -deltaY * 0.25 + direction * -3));

    car.style.left = `${event.clientX}px`;
    car.style.top = `${event.clientY}px`;
    car.style.transform =
      `translate(-50%, -50%) rotate(${tilt}deg) scaleX(${direction})`;
    car.classList.add("is-visible");
    document.documentElement.classList.add("bimbam-ferrari-cursor");
    lastPointer = { x: event.clientX, y: event.clientY };
  }

  function hideCarCursor() {
    if (!car) return;
    car.classList.remove("is-visible");
    document.documentElement.classList.remove("bimbam-ferrari-cursor");
    lastPointer = null;
  }

  function initialize() {
    if (!document.body) return;
    mountEffects();
    document.addEventListener("pointermove", updateCarCursor, { passive: true });
    document.addEventListener("pointermove", moveSmiley);
    document.addEventListener("pointerup", finishSmileyDrag);
    document.addEventListener("pointercancel", finishSmileyDrag);
    window.addEventListener("blur", hideCarCursor);
    window.addEventListener("bimbam:state-changed", syncEffectsWithSettings);
  }

  if (document.body) initialize();
  else window.addEventListener("DOMContentLoaded", initialize, { once: true });
})();
