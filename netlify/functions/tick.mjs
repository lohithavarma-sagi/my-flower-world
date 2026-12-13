// Netlify Scheduled Function, every 15 minutes: reminders, the morning verse
// notification and automatic bouquets. Scheduled functions stop after 30 s,
// and AI generation can take longer, so the work runs in the background worker.
import { callWorker, siteUrlOf } from "../../backend/src/handlers/netlify.js";

export default async (req, context) => {
  const secret = process.env.APP_ACCESS_KEY;
  if (!secret) {
    console.error("tick: APP_ACCESS_KEY is not set");
    return;
  }
  await callWorker(siteUrlOf(req, context), secret, { type: "tick" });
};

export const config = { schedule: "*/15 * * * *" };
