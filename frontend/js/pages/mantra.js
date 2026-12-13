// My Mantra: type it, style it, keep it. Saved on this device immediately and
// synced to your account so it survives reinstalling the app.
import { load, save } from "../lib/storage.js";
import { getSettings, updateSettings, cachedSettings } from "../lib/settings.js";
import { esc, toast, withLoading } from "../lib/ui.js";

export const FONT_GROUPS = [
  { label: "Elegant serif", fonts: [["cormorant", "Cormorant Garamond", "'Cormorant Garamond', serif"], ["playfair", "Playfair Display", "'Playfair Display', serif"]] },
  { label: "Handwritten", fonts: [["caveat", "Caveat", "'Caveat', cursive"], ["homemade", "Homemade Apple", "'Homemade Apple', cursive"]] },
  { label: "Script", fonts: [["greatvibes", "Great Vibes", "'Great Vibes', cursive"], ["dancing", "Dancing Script", "'Dancing Script', cursive"]] },
  { label: "Minimalist", fonts: [["jost", "Jost", "'Jost', sans-serif"], ["inter", "Inter", "'Inter', sans-serif"]] },
];
export const FONT_CSS = Object.fromEntries(FONT_GROUPS.flatMap((g) => g.fonts.map(([id, , css]) => [id, css])));
const SWATCHES = ["#f3d7dd", "#fbf6ee", "#d9cdea", "#b9c8b0", "#e8b4bf", "#f0d9a8", "#ffffff", "#c6a6d8"];
const MAX = 600;

const DEFAULT = { text: "", font: "cormorant", size: 34, color: "#f3d7dd", align: "center", lineHeight: 1.5, letterSpacing: 0.02 };

export async function render(root) {
  let mantra = { ...DEFAULT, ...(cachedSettings()?.mantra || {}), ...(load("mantraDraft") || {}) };
  root.innerHTML = `
    <section class="page mantra-page">
      <header class="page-head"><p class="eyebrow">My mantra</p><h1>Words to return to</h1></header>
      <div class="mantra-preview glass" aria-label="Mantra preview"><p class="mantra-text"></p></div>
      <form class="card glass form" novalidate>
        <label class="field"><span>Your mantra <small class="counter"></small></span>
          <textarea name="text" rows="4" maxlength="${MAX}" placeholder="Type your mantra exactly as you'd like to see it…"></textarea></label>
        <label class="field"><span>Font</span><select name="font">${FONT_GROUPS.map((g) => `<optgroup label="${g.label}">${g.fonts.map(([id, name]) => `<option value="${id}">${name}</option>`).join("")}</optgroup>`).join("")}</select></label>
        <label class="field"><span>Size <output name="sizeOut"></output></span><input type="range" name="size" min="16" max="80" step="1" /></label>
        <div class="field"><span>Colour</span>
          <div class="color-row">${SWATCHES.map((c) => `<button type="button" class="swatch-btn" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}
          <input type="color" name="color" aria-label="Custom colour" /></div></div>
        <div class="field"><span>Alignment</span>
          <div class="segmented" role="radiogroup">${["left", "center", "right"].map((a) => `<label><input type="radio" name="align" value="${a}" /><span>${a[0].toUpperCase() + a.slice(1)}</span></label>`).join("")}</div></div>
        <label class="field"><span>Line spacing <output name="lhOut"></output></span><input type="range" name="lineHeight" min="1" max="2.6" step="0.05" /></label>
        <label class="field"><span>Letter spacing <output name="lsOut"></output></span><input type="range" name="letterSpacing" min="-0.05" max="0.4" step="0.01" /></label>
        <div class="btn-row"><button class="btn btn-primary" type="submit">Save mantra</button><button class="btn btn-quiet" type="button" data-action="reset">Reset style</button></div>
        <p class="save-state muted small" aria-live="polite"></p>
      </form>
    </section>`;

  const form = root.querySelector("form");
  const preview = root.querySelector(".mantra-text");
  const counter = root.querySelector(".counter");
  const saveState = root.querySelector(".save-state");

  function fill() {
    form.text.value = mantra.text;
    form.font.value = mantra.font;
    form.size.value = mantra.size;
    form.color.value = mantra.color;
    form.lineHeight.value = mantra.lineHeight;
    form.letterSpacing.value = mantra.letterSpacing;
    form.querySelectorAll("[name=align]").forEach((r) => (r.checked = r.value === mantra.align));
    paint();
  }
  function paint() {
    // textContent + pre-wrap shows the mantra exactly as typed (line breaks, spacing, emoji).
    preview.textContent = mantra.text || "Your mantra will appear here";
    preview.classList.toggle("placeholder", !mantra.text);
    Object.assign(preview.style, {
      fontFamily: FONT_CSS[mantra.font],
      fontSize: `${mantra.size}px`,
      color: mantra.color,
      textAlign: mantra.align,
      lineHeight: String(mantra.lineHeight),
      letterSpacing: `${mantra.letterSpacing}em`,
    });
    form.sizeOut.value = `${mantra.size}px`;
    form.lhOut.value = Number(mantra.lineHeight).toFixed(2);
    form.lsOut.value = `${Number(mantra.letterSpacing).toFixed(2)}em`;
    counter.textContent = `${mantra.text.length}/${MAX}`;
    form.querySelectorAll(".swatch-btn").forEach((b) => b.classList.toggle("active", b.dataset.color === mantra.color));
  }
  function readForm() {
    mantra = {
      text: form.text.value.slice(0, MAX),
      font: form.font.value,
      size: Number(form.size.value),
      color: form.color.value,
      align: form.querySelector("[name=align]:checked")?.value || "center",
      lineHeight: Number(form.lineHeight.value),
      letterSpacing: Number(form.letterSpacing.value),
    };
    save("mantraDraft", mantra);
    saveState.textContent = "Unsaved changes (kept on this device).";
    paint();
  }

  form.addEventListener("input", readForm);
  form.addEventListener("change", readForm);
  form.querySelectorAll(".swatch-btn").forEach((b) =>
    b.addEventListener("click", () => {
      form.color.value = b.dataset.color;
      readForm();
    }),
  );
  form.querySelector("[data-action=reset]").onclick = () => {
    mantra = { ...DEFAULT, text: mantra.text };
    fill();
    readForm();
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (mantra.text.length > MAX) return toast(`Please keep your mantra under ${MAX} characters.`, "error");
    withLoading(form.querySelector("[type=submit]"), "Saving…", async () => {
      try {
        await updateSettings({ mantra });
        save("mantraDraft", null);
        saveState.textContent = "Saved ✓";
        toast("Mantra saved 🌸", "success");
      } catch (err) {
        saveState.textContent = "Saved on this device only — couldn't reach the server. It will be kept here.";
        toast(err.message, "error");
      }
    });
  });

  fill();
  if (load("mantraDraft")) saveState.textContent = "Unsaved changes (kept on this device).";
  // Load the latest saved mantra from the server if there is no local draft.
  if (!load("mantraDraft")) {
    getSettings()
      .then((s) => {
        if (!load("mantraDraft") && s?.mantra) {
          mantra = { ...DEFAULT, ...s.mantra };
          fill();
        }
      })
      .catch(() => {});
  }
}
