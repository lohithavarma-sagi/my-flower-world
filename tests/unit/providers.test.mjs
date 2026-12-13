// Real AI providers against stubbed HTTP: checks the requests we send and how
// responses and errors are handled, without API keys or cost.
import test from "node:test";
import assert from "node:assert/strict";
import { createAnthropicText } from "../../backend/src/providers/text-anthropic.js";
import { createOpenAIImage } from "../../backend/src/providers/image-openai.js";

const profile = { summary: "s", flowers: ["peonies", "sweet peas"], combinations: [], palette: [{ hex: "#f4d3d9", name: "Blush" }], shapes: [], wrapping: [], foliage: [], textures: [], mood: [] };

function anthropicStub(reply, status = 200) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
  };
  return { calls, fetch };
}
const message = (text, stop_reason = "end_turn") => ({
  id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason, stop_sequence: null,
  content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 10 },
});

test("anthropic: aesthetic analysis request shape and parsing", async () => {
  const stub = anthropicStub(message(JSON.stringify(profile)));
  const text = createAnthropicText({ anthropicApiKey: "sk-test", anthropicModel: "claude-opus-5-5" }, { fetch: stub.fetch, maxRetries: 0 });
  const out = await text.analyzeAesthetic([{ data: "aGk=", mediaType: "image/jpeg" }, { data: "aGk=", mediaType: "image/png" }]);
  assert.deepEqual(out, profile);
  const { url, body } = stub.calls[0];
  assert.match(url, /\/v1\/messages/);
  assert.equal(body.model, "claude-opus-5-5");
  assert.equal(body.fallbacks, "default");
  assert.equal(body.output_config.format.type, "json_schema");
  assert.equal(body.output_config.effort, "medium");
  assert.equal(body.messages[0].content.filter((c) => c.type === "image").length, 2);
  assert.ok(!("thinking" in body) && !("temperature" in body));
});

test("anthropic: concept includes recent bouquets to avoid repeats", async () => {
  const concept = { name: "Dawn Hymn", flowers: ["peonies"], description: "d", palette: profile.palette, shape: "dome", wrapping: "paper", foliage: [], imagePrompt: "p" };
  const stub = anthropicStub(message(JSON.stringify(concept)));
  const text = createAnthropicText({ anthropicApiKey: "sk-test", anthropicModel: "claude-opus-5-5" }, { fetch: stub.fetch, maxRetries: 0 });
  const out = await text.createConcept({ profile, recent: [{ name: "Velvet Promise", flowers: ["roses"] }] });
  assert.equal(out.name, "Dawn Hymn");
  assert.match(stub.calls[0].body.messages[0].content[0].text, /Velvet Promise/);
});

test("anthropic: refusal, bad key and invalid JSON become clear errors", async () => {
  const cfg = { anthropicApiKey: "sk-test", anthropicModel: "claude-opus-5-5" };
  const refusal = createAnthropicText(cfg, { fetch: anthropicStub(message("", "refusal")).fetch, maxRetries: 0 });
  await assert.rejects(refusal.analyzeAesthetic([]), (e) => /declined/.test(e.message) && e.retryable === false);
  const badKey = createAnthropicText(cfg, { fetch: anthropicStub({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401).fetch, maxRetries: 0 });
  await assert.rejects(badKey.analyzeAesthetic([]), (e) => /API key/.test(e.message) && e.retryable === false);
  const junk = createAnthropicText(cfg, { fetch: anthropicStub(message("not json")).fetch, maxRetries: 0 });
  await assert.rejects(junk.analyzeAesthetic([]), (e) => /invalid JSON/.test(e.message) && e.retryable === true);
  assert.throws(() => createAnthropicText({ anthropicApiKey: "" }), /ANTHROPIC_API_KEY/);
});

test("openai: uses edits with reference images, generations without", async (t) => {
  const calls = [];
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200 });
  });
  const img = createOpenAIImage({ openaiApiKey: "sk-test", openaiImageModel: "gpt-image-1", openaiImageQuality: "medium" });
  const concept = { imagePrompt: "A bouquet" };
  const a = await img.generate({ concept, references: [{ buffer: Buffer.from("x"), contentType: "image/jpeg" }, { buffer: Buffer.from("y"), contentType: "image/jpeg" }] });
  assert.equal(a.contentType, "image/png");
  assert.match(calls[0].url, /images\/edits$/);
  const form = calls[0].init.body;
  assert.equal(form.getAll("image[]").length, 2);
  assert.equal(form.get("model"), "gpt-image-1");
  assert.match(form.get("prompt"), /do not reproduce/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer sk-test");
  await img.generate({ concept, references: [] });
  assert.match(calls[1].url, /images\/generations$/);
  assert.equal(JSON.parse(calls[1].init.body).size, "1024x1536");
});

test("openai: errors are classified", async (t) => {
  const img = createOpenAIImage({ openaiApiKey: "sk-test", openaiImageModel: "gpt-image-1", openaiImageQuality: "medium" });
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: { message: "Incorrect API key" } }), { status: 401 }));
  await assert.rejects(img.generate({ concept: { imagePrompt: "x" } }), (e) => e.retryable === false && /API key/.test(e.message));
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: { message: "busy" } }), { status: 503 }));
  await assert.rejects(img.generate({ concept: { imagePrompt: "x" } }), (e) => e.retryable === true);
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network"); });
  await assert.rejects(img.generate({ concept: { imagePrompt: "x" } }), (e) => /reach OpenAI/.test(e.message));
});
