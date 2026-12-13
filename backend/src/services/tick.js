// The scheduler tick. Netlify runs it every 5 minutes, EventBridge Scheduler
// every 15 on AWS, the local dev server every minute. It decides, from settings and
// state, whether to send a reminder, the morning sloka nudge, or to
// generate a bouquet. It is safe to run more often than needed.
import { withDefaults } from "../lib/settings.js";
import { generationDue, morningDue, reminderSlotDue, retryDelayMs } from "../lib/schedule.js";
import { jaiPayload, morningPayload, DELIVERY } from "./notifications.js";
import { generateBouquet } from "./bouquets.js";
import { friendlyError } from "./jobs.js";

export async function runTick(ctx, now = new Date()) {
  const settings = withDefaults((await ctx.store.get("SETTINGS"))?.settings);
  const state = (await ctx.store.get("STATE")) || { sk: "STATE" };
  // Notification records live in their own item, so a long bouquet run that
  // saves STATE at the end can never overwrite them.
  const notes = (await ctx.store.get("NOTIFY")) || {
    sk: "NOTIFY",
    lastReminderSlot: state.lastReminderSlot,
    lastReminderAt: state.lastReminderAt,
    lastMorningDate: state.lastMorningDate,
  };
  const done = [];

  // Notifications are recorded as sent *before* they go out. If this run is
  // retried or overlaps another, a reminder can be missed at worst, but never
  // sent twice.
  const reminder = reminderSlotDue({ settings, state: notes, now });
  if (reminder) {
    notes.lastReminderSlot = reminder.key;
    notes.lastReminderAt = now.toISOString();
    await ctx.store.put(notes);
    const res = await ctx.push.notifyAll(jaiPayload(reminder.key), DELIVERY.jai);
    done.push({ reminder: reminder.key, ...res });
  }

  const morning = morningDue({ settings, state: notes, now });
  if (morning) {
    notes.lastMorningDate = morning.date;
    await ctx.store.put(notes);
    const payload = morningPayload(morning.date);
    const res = await ctx.push.notifyAll(payload, DELIVERY.morning);
    done.push({ morning: morning.date, verse: payload.verseId, ...res });
  }

  // A bouquet run is marked as started, so a run that overlaps it (real AI
  // images can take minutes) doesn't start a second one.
  const running = state.generatingSince && now.getTime() - Date.parse(state.generatingSince) < 15 * 60_000;
  if (!running && generationDue({ settings, state, now })) {
    state.generatingSince = now.toISOString();
    await ctx.store.put(state);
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
        }, DELIVERY.bouquet);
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
    } finally {
      delete state.generatingSince;
    }
  }

  if (done.length) await ctx.store.put(state);
  return done;
}
