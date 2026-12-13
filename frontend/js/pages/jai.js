// Jai Shree Ram -> Hare Krishna -> back to where you were.
// Opened from the 4-hourly notification (or "Try it now" in Reminders).
export async function render(root, { navigate, returnRoute }) {
  root.innerHTML = `
    <section class="jai" role="button" tabindex="0" aria-label="Tap to continue">
      <p class="jai-text" aria-live="polite">Jai Shree Ram</p>
      <p class="jai-hint">tap</p>
    </section>`;
  const section = root.querySelector(".jai");
  const text = root.querySelector(".jai-text");
  const hint = root.querySelector(".jai-hint");
  let step = 0;
  let busy = false;
  void text.offsetWidth; // reflow so the fade-in transition runs
  text.classList.add("in");

  function swap(next, fn) {
    busy = true;
    text.classList.remove("in");
    setTimeout(() => {
      if (next) text.textContent = next;
      fn?.();
      void text.offsetWidth;
      text.classList.add("in");
      busy = false;
    }, 650);
  }

  function advance() {
    if (busy) return;
    if (step === 0) {
      step = 1;
      swap("Hare Krishna");
      hint.textContent = "tap to return";
    } else if (step === 1) {
      step = 2;
      busy = true;
      section.classList.add("leaving");
      setTimeout(() => {
        const back = returnRoute();
        navigate(back && back !== "#/jai" ? back : "#/", { replace: true });
      }, 700);
    }
  }

  section.addEventListener("click", advance);
  const onKey = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      advance();
    }
  };
  section.addEventListener("keydown", onKey);
  section.focus();
  return () => {};
}
