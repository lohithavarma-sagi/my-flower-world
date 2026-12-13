// The scheduler tick. EventBridge Scheduler runs it every 15 minutes on AWS;
// the local dev server runs it every minute. It decides, from settings and
// state, whether to send a reminder, the morning sloka nudge, or to
// generate a bouquet. It is safe to run more often than needed.
import { withDefaults } from "../lib/settings.js";
import { generationDue, morningDue, reminderDue, retryDelayMs, localParts } from "../lib/schedule.js";
import { generateBouquet } from "./bouquets.js";
import { friendlyError } from "./jobs.js";

export async function runTick(ctx, now = new Date()) {
  const settings = withDefaults((await ctx.store.get("SETTINGS"))?.settings);
  const state = (await ctx.store.get("STATE")) || { sk: "STATE" };
  const done = [];

  if (reminderDue({ settings, state, now })) {
    const res = await ctx.push.notifyAll({
      title: "Jai Shree Ram",
      body: "Tap for a quiet moment 🙏",
      url: "/#/jai",
      tag: "jai-shree-ram",
    });
    state.lastReminderAt = now.toISOString();
    done.push({ reminder: res });
  }

  if (morningDue({ settings, state, now })) {
    const res = await ctx.push.notifyAll({
      title: "Your sloka for today 🌅",
      body: "A verse from the Bhagavad Gita is waiting for you.",
      url: "/#/",
      tag: "morning-sloka",
    });
    state.lastMorningDate = localParts(now, settings.timezone).date;
    done.push({ morning: res });
  }

  if (generationDue({ settings, state, now })) {
    try {
      const bouquet = await generateBouquet(ctx, { trigger: "auto" });
      state.lastGeneratedAt = now.toISOString();
      state.generationFailures = 0;
      delete state.nextRetryAt;
      delete state.lastGenerationError;
      if (settings.notifyOnBouquet) {
        await ctx.push.notifyAll({
          title: "A new bouquet is ready 💐",
          body: bouquet.name,
          url: `/#/collection/${bouquet.id}`,
          tag: "bouquet-ready",
        });
      }
      done.push({ generated: bouquet.id });
    } catch (err) {
      state.generationFailures = (state.generationFailures || 0) + 1;
      state.lastGenerationError = { message: friendlyError(err), at: now.toISOString(), retryable: err.retryable !== false };
      // Non-retryable errors (e.g. a bad API key) wait for the next full interval.
      const delay = err.retryable === false
        ? settings.generation.intervalHours * 3600_000
        : retryDelayMs(state.generationFailures);
      state.nextRetryAt = new Date(now.getTime() + delay).toISOString();
      done.push({ generationError: state.lastGenerationError.message });
    }
  }

  if (done.length) await ctx.store.put(state);
  return done;
}
