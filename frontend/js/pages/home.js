// Home: the morning sequence.
//   1. Today's Bhagavad Gita sloka (dark frosted glass)
//   2. Tap -> today's bouquet (light floral)
//   3. Tap -> a gentle finish. iOS does not let a web app (or any app) close
//      itself, so the finish screen explains how to leave naturally.
import { api, waitForJob } from "../lib/api.js";
import { load, save } from "../lib/storage.js";
import { esc, toast, withLoading, formatDateTime } from "../lib/ui.js";
import { localDateKey, toDevanagariDigits, verseForDate, isDateKey } from "../lib/verse.js";

let versesPromise;
const loadVerses = () =>
  (versesPromise ??= fetch("/data/gita-verses.json").then((r) => {
    if (!r.ok) throw new Error("Couldn't load the verses.");
    return r.json();
  }));

// The verse for a calendar day (YYYY-MM-DD). The server picks the same verse
// for the morning notification.
export async function verseOn(dateKey = localDateKey()) {
  const data = await loadVerses();
  return { verse: verseForDate(data.verses, dateKey), source: data.source };
}

// #/          -> today's sloka
// #/sloka/<d> -> the sloka for day <d> (opened from the morning notification,
//                so a notification tapped late still shows that morning's verse)
export async function render(root, { navigate, returnRoute, params = [] }) {
  const fixedDay = isDateKey(params[0]) ? params[0] : null;
  root.innerHTML = `<section class="home stage-verse" aria-live="polite">
    <button class="menu-pill glass" type="button" aria-label="Open menu">Menu</button>
    <div class="home-inner"><div class="loading-block"><span class="spinner"></span> Preparing today's sloka…</div></div>
  </section>`;
  const section = root.querySelector(".home");
  const inner = root.querySelector(".home-inner");
  let stage = "verse";
  let dayKey = fixedDay || localDateKey();

  section.querySelector(".menu-pill").addEventListener("click", (e) => {
    e.stopPropagation();
    document.body.classList.toggle("show-tabs");
  });

  async function showVerse() {
    stage = "verse";
    section.className = "home stage-verse";
    let verse, source;
    try {
      ({ verse, source } = await verseOn(dayKey));
    } catch (err) {
      inner.innerHTML = `<div class="card glass error-card"><p>${esc(err.message)}</p><button class="btn" data-action="retry">Try again</button></div>`;
      inner.querySelector("[data-action=retry]").onclick = (e) => { e.stopPropagation(); showVerse(); };
      return;
    }
    const isToday = dayKey === localDateKey();
    const date = new Date(`${dayKey}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    inner.innerHTML = `
      <article class="verse-card glass fade-up">
        <header class="verse-head">
          <p class="eyebrow">${esc(date)}</p>
          <p class="eyebrow subtle">${isToday ? "Today's sloka" : "Sloka of the day"} · ${esc(verse.theme)}</p>
        </header>
        <p class="sanskrit" lang="sa">${esc(verse.sanskrit).replace(/\n/g, "<br>")}<span class="verse-num"> ॥ ${toDevanagariDigits(`${verse.chapter}.${verse.verse}`)} ॥</span></p>
        <p class="translit" lang="sa-Latn">${esc(verse.transliteration).replace(/\n/g, "<br>")}</p>
        <div class="divider" aria-hidden="true"><span></span>❀<span></span></div>
        <p class="meaning">${esc(verse.meaning)}</p>
        <p class="verse-ref">Bhagavad Gita · Chapter ${verse.chapter}, Verse ${verse.verse}</p>
        <p class="source-note">Translation: ${esc(source.translation.replace(/ — public domain$/, ""))}</p>
      </article>
      <button class="btn btn-primary reveal-btn" type="button" data-action="next">Reveal my bouquet</button>
      <p class="tap-hint">or tap anywhere</p>`;
  }

  async function showBouquet() {
    stage = "bouquet";
    section.className = "home stage-bouquet";
    inner.innerHTML = `<div class="loading-block light"><span class="spinner"></span> Gathering your flowers…</div>`;
    let bouquet = null;
    try {
      ({ bouquet } = await api("/bouquets/latest"));
    } catch (err) {
      inner.innerHTML = `<div class="bouquet-empty fade-up"><p class="script-title">Your bouquet</p><p>${esc(err.message)}</p>
        <button class="btn" type="button" data-action="retry">Try again</button>
        <button class="btn btn-quiet" type="button" data-action="next">Continue</button></div>`;
      inner.querySelector("[data-action=retry]").onclick = (e) => { e.stopPropagation(); showBouquet(); };
      return;
    }
    if (!bouquet) {
      inner.innerHTML = `<div class="bouquet-empty fade-up">
        <p class="script-title">Your first bouquet</p>
        <p>No bouquet yet. Upload your inspiration images, or create one now in a gentle default style.</p>
        <button class="btn btn-primary" type="button" data-action="generate">Create a bouquet</button>
        <button class="btn btn-quiet" type="button" data-action="next">Finish</button>
      </div>`;
      inner.querySelector("[data-action=generate]").onclick = (e) => {
        e.stopPropagation();
        withLoading(e.currentTarget, "Arranging…", async () => {
          try {
            const { job } = await api("/bouquets/generate", { method: "POST" });
            await waitForJob(job.id);
            await showBouquet();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      };
      return;
    }
    inner.innerHTML = `
      <figure class="bouquet-hero fade-up">
        <img src="${esc(bouquet.imageUrl)}" alt="${esc(bouquet.name)}: ${esc(bouquet.flowers.join(", "))}" />
      </figure>
      <div class="bouquet-caption fade-up delay">
        <h1 class="script-title">${esc(bouquet.name)}</h1>
        <p class="flowers">${esc(bouquet.flowers.join(" · "))}</p>
        <div class="swatches" aria-label="Colour palette">${bouquet.palette.map((p) => `<span title="${esc(p.name)}" style="background:${esc(p.hex)}"></span>`).join("")}</div>
        <p class="muted small">${esc(formatDateTime(bouquet.createdAt))}</p>
      </div>
      <button class="btn btn-primary" type="button" data-action="next">Finish</button>`;
  }

  function showFinish() {
    stage = "finish";
    section.className = "home stage-finish";
    const back = returnRoute();
    inner.innerHTML = `
      <div class="finish fade-up">
        <p class="finish-lotus" aria-hidden="true">🪷</p>
        <h1 class="finish-title">Have a beautiful day</h1>
        <p class="muted">Your morning moment is complete. To return to what you were doing, swipe up from the bottom of the screen — iPhone doesn't let apps close themselves.</p>
        <div class="finish-actions">
          <button class="btn btn-quiet" type="button" data-action="again">See the sloka again</button>
          <button class="btn" type="button" data-action="garden">Open my bouquets</button>
        </div>
      </div>`;
    inner.querySelector("[data-action=again]").onclick = (e) => { e.stopPropagation(); showVerse(); };
    inner.querySelector("[data-action=garden]").onclick = (e) => {
      e.stopPropagation();
      navigate(back && !["#/", "#/jai"].includes(back) ? back : "#/collection");
    };
    save("lastMorningComplete", localDateKey());
  }

  function advance() {
    if (stage === "verse") showBouquet();
    else if (stage === "bouquet") showFinish();
  }

  const onClick = (e) => {
    if (e.target.closest("[data-action=next]")) return advance();
    if (e.target.closest("button, a, input, select, textarea")) return;
    if (stage !== "finish") advance();
  };
  const onKey = (e) => {
    if ((e.key === "Enter" || e.key === " ") && stage !== "finish" && !e.target.closest("button")) {
      e.preventDefault();
      advance();
    }
  };
  // A new day while the app stays open: show the new verse.
  const onVisible = () => {
    if (!fixedDay && document.visibilityState === "visible" && localDateKey() !== dayKey) {
      dayKey = localDateKey();
      showVerse();
    }
  };
  section.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVisible);
  await showVerse();

  return () => {
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVisible);
    document.body.classList.remove("show-tabs");
  };
}
