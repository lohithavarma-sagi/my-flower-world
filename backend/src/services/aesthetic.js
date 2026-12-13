// Learns the floral aesthetic from the uploaded inspiration images.
export const MIN_INSPIRATION = 10;
const MAX_ANALYZED = 20;

export async function analyzeAesthetic(ctx) {
  const items = await ctx.store.query("INSPO#");
  if (items.length < MIN_INSPIRATION) {
    const err = new Error(`Upload at least ${MIN_INSPIRATION} inspiration images first (you have ${items.length}).`);
    err.retryable = false;
    throw err;
  }
  // Newest first, capped to keep the request size and cost predictable.
  const chosen = items.slice(-MAX_ANALYZED);
  const images = [];
  for (const item of chosen) {
    const blob = await ctx.blobs.get(item.imageKey);
    if (!blob) continue;
    images.push({ data: blob.body.toString("base64"), mediaType: blob.contentType, palette: item.palette });
  }
  const { text } = await ctx.providers();
  const profile = await text.analyzeAesthetic(images);
  const record = {
    sk: "PROFILE",
    profile,
    imageCount: images.length,
    analyzedAt: new Date().toISOString(),
    provider: text.name,
  };
  await ctx.store.put(record);
  return record;
}
