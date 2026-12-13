// Collection: gallery of generated bouquets with search, filters, favourites,
// downloads, details and manual generation.
import { api, waitForJob } from "../lib/api.js";
import { downloadBouquet } from "../lib/image.js";
import { esc, toast, withLoading, formatDateTime } from "../lib/ui.js";

const FAMILY_SWATCH = {
  white: "#fbf6ee", blush: "#f4d3d9", pink: "#e8a7b5", red: "#b8485a", peach: "#f2c3a7", yellow: "#f0d98a",
  green: "#a9b9a0", blue: "#a9c0dc", lavender: "#c9b8dd", purple: "#8e6aa8", neutral: "#cfc6bd",
};

export async function render(root, { params, navigate }) {
  const state = { q: "", favourite: false, color: "", sort: "newest" };
  root.innerHTML = `
    <section class="page light-page">
      <header class="page-head row"><div><p class="eyebrow">Collection</p><h1>My bouquets</h1></div>
        <button class="btn btn-primary" type="button" data-action="generate">✿ New bouquet</button></header>
      <p class="gen-status muted small" aria-live="polite" hidden></p>
      <div class="filters card soft">
        <input type="search" class="search" placeholder="Search names, flowers, colours…" aria-label="Search bouquets" maxlength="100" />
        <div class="filter-row">
          <button type="button" class="chip-btn" data-filter="fav" aria-pressed="false">♥ Favourites</button>
          <select class="sort" aria-label="Sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
        </div>
        <div class="color-filter" role="group" aria-label="Filter by colour"></div>
      </div>
      <p class="result-count muted small"></p>
      <div class="gallery" aria-label="Bouquets"></div>
    </section>
    <dialog class="detail"></dialog>`;

  const gallery = root.querySelector(".gallery");
  const countEl = root.querySelector(".result-count");
  const search = root.querySelector(".search");
  const favBtn = root.querySelector("[data-filter=fav]");
  const colorRow = root.querySelector(".color-filter");
  const dialog = root.querySelector("dialog.detail");
  const genStatus = root.querySelector(".gen-status");
  let items = [];
  let families = [];
  let loadSeq = 0;

  async function load() {
    const seq = ++loadSeq;
    gallery.innerHTML = `<div class="loading-block light"><span class="spinner"></span> Loading bouquets…</div>`;
    const qs = new URLSearchParams();
    if (state.q) qs.set("q", state.q);
    if (state.favourite) qs.set("favourite", "true");
    if (state.color) qs.set("color", state.color);
    qs.set("sort", state.sort);
    try {
      const data = await api(`/bouquets?${qs}`);
      if (seq !== loadSeq) return;
      items = data.items;
      families = data.colorFamilies;
      paintColors();
      paint(data.total);
    } catch (err) {
      if (seq !== loadSeq) return;
      gallery.innerHTML = `<div class="card soft error-card"><p>${esc(err.message)}</p><button class="btn" data-retry>Try again</button></div>`;
      gallery.querySelector("[data-retry]").onclick = load;
    }
  }

  function paintColors() {
    colorRow.innerHTML = families
      .map((f) => `<button type="button" class="color-chip ${state.color === f ? "active" : ""}" data-color="${f}" aria-pressed="${state.color === f}" title="${f}" style="--c:${FAMILY_SWATCH[f]}"><span></span>${f}</button>`)
      .join("");
  }

  function paint(total) {
    const filtered = state.q || state.favourite || state.color;
    countEl.textContent = total ? `${total} bouquet${total === 1 ? "" : "s"}` : "";
    if (!items.length) {
      gallery.innerHTML = filtered
        ? `<p class="empty muted">No bouquets match. Try a different search or filter.</p>`
        : `<div class="empty"><p class="script-title">Nothing here yet</p><p class="muted">Tap “New bouquet” to create your first one.</p></div>`;
      return;
    }
    gallery.innerHTML = items.map((b) => `
      <article class="bouquet-card" data-id="${esc(b.id)}" tabindex="0" aria-label="${esc(b.name)}">
        <img src="${esc(b.imageUrl)}" alt="${esc(b.name)}" loading="lazy" />
        <div class="bc-body">
          <h3>${esc(b.name)}</h3>
          <div class="swatches">${b.palette.slice(0, 5).map((p) => `<span style="background:${esc(p.hex)}"></span>`).join("")}</div>
        </div>
        <button class="fav-btn ${b.favourite ? "on" : ""}" type="button" aria-pressed="${b.favourite}" aria-label="${b.favourite ? "Remove from" : "Add to"} favourites">♥</button>
      </article>`).join("");
  }

  async function toggleFav(id, btn) {
    const b = items.find((x) => x.id === id);
    if (!b) return;
    const next = !b.favourite;
    btn.disabled = true;
    try {
      const { bouquet } = await api(`/bouquets/${id}`, { method: "PATCH", body: { favourite: next } });
      Object.assign(b, bouquet);
      btn.classList.toggle("on", next);
      btn.setAttribute("aria-pressed", String(next));
      if (state.favourite && !next) load();
      return bouquet;
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  }

  async function openDetail(id) {
    let b = items.find((x) => x.id === id);
    if (!b) {
      try {
        ({ bouquet: b } = await api(`/bouquets/${id}`));
      } catch (err) {
        toast(err.message, "error");
        return;
      }
    }
    dialog.innerHTML = `
      <div class="detail-inner">
        <button class="icon-btn close" type="button" aria-label="Close">✕</button>
        <img src="${esc(b.imageUrl)}" alt="${esc(b.name)}" />
        <h2 class="script-title">${esc(b.name)}</h2>
        <p>${esc(b.description)}</p>
        <dl class="profile-list">
          <dt>Flowers</dt><dd>${b.flowers.map((f) => `<span class="chip">${esc(f)}</span>`).join("")}</dd>
          <dt>Palette</dt><dd class="palette-names">${b.palette.map((p) => `<span class="chip"><i style="background:${esc(p.hex)}"></i>${esc(p.name || p.hex)}</span>`).join("")}</dd>
          ${b.wrapping ? `<dt>Wrapping</dt><dd>${esc(b.wrapping)}</dd>` : ""}
          <dt>Created</dt><dd>${esc(formatDateTime(b.createdAt))} · ${b.trigger === "auto" ? "automatic" : "manual"}</dd>
        </dl>
        <div class="btn-row">
          <button class="btn fav-toggle" type="button">${b.favourite ? "♥ Favourited" : "♡ Favourite"}</button>
          <button class="btn" type="button" data-action="download">Save image</button>
          <button class="btn btn-danger" type="button" data-action="delete">Delete</button>
        </div>
      </div>`;
    dialog.querySelector(".close").onclick = () => dialog.close();
    dialog.querySelector(".fav-toggle").onclick = async (e) => {
      const btn = e.currentTarget;
      const card = gallery.querySelector(`[data-id="${CSS.escape(b.id)}"] .fav-btn`);
      let updated;
      if (card) updated = await toggleFav(b.id, card);
      else {
        try {
          ({ bouquet: updated } = await api(`/bouquets/${b.id}`, { method: "PATCH", body: { favourite: !b.favourite } }));
        } catch (err) {
          toast(err.message, "error");
        }
      }
      if (updated) {
        b = { ...b, ...updated };
        btn.textContent = b.favourite ? "♥ Favourited" : "♡ Favourite";
      }
    };
    dialog.querySelector("[data-action=download]").onclick = (e) =>
      withLoading(e.currentTarget, "Preparing…", async () => {
        try {
          const how = await downloadBouquet(b);
          if (how === "downloaded") toast("Image saved to your downloads", "success");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    dialog.querySelector("[data-action=delete]").onclick = (e) => {
      if (!confirm(`Delete “${b.name}”? This can't be undone.`)) return;
      withLoading(e.currentTarget, "Deleting…", async () => {
        try {
          await api(`/bouquets/${b.id}`, { method: "DELETE" });
          dialog.close();
          toast("Bouquet deleted", "info");
          load();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    };
    if (!dialog.open) dialog.showModal();
  }

  dialog.addEventListener("close", () => {
    if (location.hash.startsWith("#/collection/")) history.replaceState(null, "", "#/collection");
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  gallery.addEventListener("click", (e) => {
    const fav = e.target.closest(".fav-btn");
    const card = e.target.closest(".bouquet-card");
    if (fav && card) return toggleFav(card.dataset.id, fav);
    if (card) openDetail(card.dataset.id);
  });
  gallery.addEventListener("keydown", (e) => {
    const card = e.target.closest(".bouquet-card");
    if (card && e.key === "Enter" && !e.target.closest("button")) openDetail(card.dataset.id);
  });

  let searchTimer;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = search.value.trim();
      load();
    }, 250);
  });
  favBtn.onclick = () => {
    state.favourite = !state.favourite;
    favBtn.setAttribute("aria-pressed", String(state.favourite));
    favBtn.classList.toggle("active", state.favourite);
    load();
  };
  colorRow.addEventListener("click", (e) => {
    const chip = e.target.closest(".color-chip");
    if (!chip) return;
    state.color = state.color === chip.dataset.color ? "" : chip.dataset.color;
    load();
  });
  root.querySelector(".sort").onchange = (e) => {
    state.sort = e.target.value;
    load();
  };

  const genBtn = root.querySelector("[data-action=generate]");
  async function generate() {
    genStatus.hidden = false;
    genStatus.textContent = "Arranging a new bouquet… this can take up to a minute.";
    try {
      const { job } = await api("/bouquets/generate", { method: "POST" });
      const done = await waitForJob(job.id);
      genStatus.hidden = true;
      toast(`“${done.result.bouquet.name}” is ready 💐`, "success");
      await load();
      openDetail(done.result.bouquet.id);
    } catch (err) {
      genStatus.innerHTML = `${esc(err.message)} <button class="link-btn" type="button" data-action="retry">Retry</button>`;
      genStatus.querySelector("[data-action=retry]").onclick = () => withLoading(genBtn, "Arranging…", generate);
    }
  }
  genBtn.onclick = () => withLoading(genBtn, "Arranging…", generate);

  await load();
  if (params[0]) openDetail(params[0]);
  return () => {
    clearTimeout(searchTimer);
    if (dialog.open) dialog.close();
  };
}
