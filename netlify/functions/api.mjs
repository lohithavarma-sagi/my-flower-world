// Netlify Function: the app's API (/api/*) and stored images (/media/*).
import { createApp } from "../../backend/src/app.js";
import { getContext, siteUrlOf } from "../../backend/src/handlers/netlify.js";

let app;

export default async (req, context) => {
  const ctx = await getContext(siteUrlOf(req, context));
  const url = new URL(req.url);

  if (url.pathname.startsWith("/media/")) {
    const blob = await ctx.blobs.get(decodeURIComponent(url.pathname.slice("/media/".length))).catch(() => null);
    if (!blob) return new Response("Not found", { status: 404 });
    return new Response(blob.body, {
      headers: { "content-type": blob.contentType, "cache-control": "public, max-age=31536000, immutable" },
    });
  }

  app ??= createApp(ctx);
  const out = await app({
    method: req.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers: Object.fromEntries(req.headers),
    body: ["POST", "PUT", "PATCH"].includes(req.method) ? await req.text() : "",
  });
  return new Response(out.body, { status: out.status, headers: out.headers });
};

export const config = { path: ["/api/*", "/media/*"] };
