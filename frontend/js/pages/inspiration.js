// Inspiration: upload Pinterest images (save them to Photos first), manage
// them, and let the AI learn your floral aesthetic.
import { api, waitForJob } from "../lib/api.js";
import { prepareImage, validateUpload } from "../lib/image.js";
import { esc, toast, withLoading, formatDateTime } from "../lib/ui.js";

export async function render(root) {
  root.innerHTML = `
    <section class="page light-page">
      <header class="page-head"><p class="eyebrow">Inspiration</p><h1>My floral taste</h1>
        <p class="muted">Save bouquet pins from Pinterest to your Photos, then add at least 10 here. The AI learns the flowers, colours, shapes, wrapping and mood you love — and creates <em>new</em> bouquets, never copies.</p></header>
      <div class="card soft upload-card">
        <label class="btn btn-primary upload-btn">
          <input type="file" accept="image/*" multiple hidden />Add images
        </label>
        <p class="upload-progress muted small" aria-live="polite"></p>
        <div class="count-row"><span class="count-label"></span><div class="meter"><span></span></div></div>
      </div>
      <div class="card soft profile-card"></div>
      <div class="inspo-grid" aria-label="Inspiration images"></div>
    </section>`;

  const grid = root.querySelector(".inspo-grid");
  const input = root.querySelector("input[type=file]");
  const progress = root.querySelector(".upload-progress");
  const countLabel = root.querySelector(".count-label");
  const meter = root.querySelector(".meter span");
  const profileCard = root.querySelector(".profile-card");
  let items = [];
  let minimum = 10;
  let maximum = 60;

  function paintCount() {
    const n = items.length;
    countLabel.textContent = n >= minimum ? `${n} images · ready to learn` : `${n} of ${minimum} images`;
    meter.style.width = `${Math.min(100, (n / minimum) * 100)}%`;
  }

  function paintGrid() {
    grid.innerHTML = items.length
      ? items.map((it) => `
        <figure class="inspo-item" data-id="${esc(it.id)}">
          <img src="${esc(it.imageUrl)}" alt="Inspiration image${it.name ? `: ${esc(it.name)}` : ""}" loading="lazy" />
          <div class="mini-swatches">${(it.palette || []).slice(0, 5).map((h) => `<span style="background:${esc(h)}"></span>`).join("")}</div>
          <button class="icon-btn remove" type="button" aria-label="Remove image">✕</button>
        </figure>`).join("")
      : `<p class="empty muted">No inspiration yet. Add your favourite bouquet pictures to begin.</p>`;
    paintCount();
  }

  async function paintProfile() {
    let profile = null;
    try {
      ({ profile } = await api("/profile"));
    } catch (err) {
      profileCard.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
      return;
    }
    const enough = items.length >= minimum;
    const p = profile?.profile;
    profileCard.innerHTML = `
      <div class="profile-head"><h2>My aesthetic</h2>
        <button class="btn ${p ? "" : "btn-primary"}" type="button" data-action="analyze" ${enough ? "" : "disabled"}>${p ? "Re-learn my aesthetic" : "Learn my aesthetic"}</button></div>
      ${!enough ? `<p class="muted small">Add ${minimum - items.length} more image${minimum - items.length === 1 ? "" : "s"} to unlock this.</p>` : ""}
      ${p ? `
        <p>${esc(p.summary)}</p>
        <div class="swatches large">${p.palette.map((c) => `<span title="${esc(c.name)}" style="background:${esc(c.hex)}"></span>`).join("")}</div>
        <dl class="profile-list">
          ${row("Flowers", p.flowers)}${row("Shapes", p.shapes)}${row("Wrapping", p.wrapping)}${row("Foliage", p.foliage)}${row("Textures", p.textures)}${row("Mood", p.mood)}
        </dl>
        <p class="muted small">Learned from ${profile.imageCount} images · ${esc(formatDateTime(profile.analyzedAt))}${profile.provider === "mock" ? " · colour-based estimate (offline mode)" : ""}</p>` : `<p class="muted">Once learned, every new bouquet follows your taste.</p>`}`;
    profileCard.querySelector("[data-action=analyze]").onclick = (e) =>
      withLoading(e.currentTarget, "Learning…", async () => {
        try {
          const { job } = await api("/profile/analyze", { method: "POST" });
          await waitForJob(job.id, { interval: 2000 });
          toast("Your aesthetic has been learned 🌷", "success");
          await paintProfile();
        } catch (err) {
          toast(err.message, "error", 6000);
        }
      });
  }
  const row = (label, list) => (list?.length ? `<dt>${label}</dt><dd>${list.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}</dd>` : "");

  async function refresh() {
    try {
      const data = await api("/inspiration");
      items = data.items;
      minimum = data.minimum;
      maximum = data.maximum;
      paintGrid();
    } catch (err) {
      grid.innerHTML = `<div class="card soft error-card"><p>${esc(err.message)}</p><button class="btn" data-retry>Try again</button></div>`;
      grid.querySelector("[data-retry]").onclick = refresh;
    }
    await paintProfile();
  }

  input.addEventListener("change", async () => {
    const files = [...input.files];
    input.value = "";
    if (!files.length) return;
    if (items.length + files.length > maximum) {
      toast(`You can keep up to ${maximum} images. ${maximum - items.length} more allowed.`, "error");
      return;
    }
    let ok = 0;
    const failed = [];
    for (const [i, file] of files.entries()) {
      progress.textContent = `Uploading ${i + 1} of ${files.length}…`;
      const problem = validateUpload(file);
      if (problem) {
        failed.push(problem);
        continue;
      }
      try {
        const img = await prepareImage(file);
        const { item } = await api("/inspiration", {
          method: "POST",
          body: { image: img.base64, contentType: img.contentType, palette: img.palette, width: img.width, height: img.height, name: file.name },
        });
        items.unshift(item);
        ok++;
        paintGrid();
      } catch (err) {
        failed.push(`${file.name}: ${err.message}`);
      }
    }
    progress.textContent = "";
    if (ok) toast(`Added ${ok} image${ok > 1 ? "s" : ""} 🌸`, "success");
    if (failed.length) toast(failed.slice(0, 3).join(" · "), "error", 7000);
    await paintProfile();
  });

  grid.addEventListener("click", async (e) => {
    const btn = e.target.closest(".remove");
    if (!btn) return;
    const fig = btn.closest(".inspo-item");
    if (!confirm("Remove this inspiration image?")) return;
    btn.disabled = true;
    try {
      await api(`/inspiration/${fig.dataset.id}`, { method: "DELETE" });
      items = items.filter((it) => it.id !== fig.dataset.id);
      paintGrid();
      await paintProfile();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, "error");
    }
  });

  await refresh();
}
