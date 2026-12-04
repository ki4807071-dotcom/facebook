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

  function activateSmiley() {
    if (animation) animation.cancel();

    const travel = Math.max(0, (window.innerWidth - smiley.offsetWidth - 32) / 2);
    animation = smiley.animate(
      [
        { transform: "translateX(-50%) translateX(0) rotate(0deg)" },
        { transform: `translateX(-50%) translateX(-${travel}px) rotate(-12deg)` },
        { transform: `translateX(-50%) translateX(${travel}px) rotate(12deg)` },
        { transform: "translateX(-50%) translateX(0) rotate(0deg)" },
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
    smiley.addEventListener("click", activateSmiley);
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
  }

  function updateCarCursor(event) {
    if (event.pointerType === "touch") return;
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
    window.addEventListener("blur", hideCarCursor);
  }

  if (document.body) initialize();
  else window.addEventListener("DOMContentLoaded", initialize, { once: true });
})();
