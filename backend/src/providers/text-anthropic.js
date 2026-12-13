// Claude-powered aesthetic analysis and bouquet concepts.
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError } from "./errors.js";

const PROFILE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "flowers", "combinations", "palette", "shapes", "wrapping", "foliage", "textures", "mood"],
  properties: {
    summary: { type: "string" },
    flowers: { type: "array", items: { type: "string" } },
    combinations: { type: "array", items: { type: "array", items: { type: "string" } } },
    palette: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["hex", "name"],
        properties: { hex: { type: "string" }, name: { type: "string" } },
      },
    },
    shapes: { type: "array", items: { type: "string" } },
    wrapping: { type: "array", items: { type: "string" } },
    foliage: { type: "array", items: { type: "string" } },
    textures: { type: "array", items: { type: "string" } },
    mood: { type: "array", items: { type: "string" } },
  },
};

const CONCEPT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "flowers", "description", "palette", "shape", "wrapping", "foliage", "imagePrompt"],
  properties: {
    name: { type: "string" },
    flowers: { type: "array", items: { type: "string" } },
    description: { type: "string" },
    palette: PROFILE_SCHEMA.properties.palette,
    shape: { type: "string" },
    wrapping: { type: "string" },
    foliage: { type: "array", items: { type: "string" } },
    imagePrompt: { type: "string" },
  },
};

// `options.fetch` lets tests stub HTTP without a real key.
export function createAnthropicText(config, options = {}) {
  if (!config.anthropicApiKey) {
    throw new ProviderError("TEXT_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set.", { retryable: false });
  }
  const client = new Anthropic({ apiKey: config.anthropicApiKey, maxRetries: options.maxRetries ?? 3, timeout: 240_000, ...(options.fetch ? { fetch: options.fetch } : {}) });

  async function structured({ system, content, schema, effort }) {
    let response;
    try {
      response = await client.beta.messages.create({
        model: config.anthropicModel,
        max_tokens: 16000,
        system,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort, format: { type: "json_schema", schema } },
        messages: [{ role: "user", content }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new ProviderError("Anthropic rejected the API key. Check ANTHROPIC_API_KEY.", { retryable: false });
      }
      if (err instanceof Anthropic.BadRequestError) {
        throw new ProviderError(`Anthropic rejected the request: ${err.message}`, { retryable: false });
      }
      if (err instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic rate limit reached; will retry.");
      if (err instanceof Anthropic.APIConnectionError) throw new ProviderError("Could not reach Anthropic; will retry.");
      throw new ProviderError(`Anthropic error: ${err.message}`);
    }
    if (response.stop_reason === "refusal") {
      throw new ProviderError("Claude declined this request.", { retryable: false });
    }
    if (response.stop_reason === "max_tokens") throw new ProviderError("Claude's answer was cut off; will retry.");
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError("Claude returned invalid JSON; will retry.");
    }
  }

  return {
    name: "anthropic",
    // images: [{ data: base64, mediaType }]
    async analyzeAesthetic(images) {
      const content = [];
      images.forEach((img, i) => {
        content.push({ type: "text", text: `Inspiration image ${i + 1}:` });
        content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } });
      });
      content.push({
        type: "text",
        text:
          "These are the user's saved bouquet inspiration images. Describe the floral aesthetic they share so an " +
          "artist could design new, original bouquets in the same taste. List recurring flower species (most " +
          "frequent first), flower combinations that appear together, a palette of 5–8 colours as hex codes with " +
          "evocative names, bouquet shapes, wrapping styles, foliage, textures and overall mood. Use concise phrases.",
      });
      return structured({
        system: "You are an experienced florist and art director with a precise eye for colour and composition.",
        content,
        schema: PROFILE_SCHEMA,
        effort: "medium",
      });
    },

    async createConcept({ profile, recent }) {
      const recentText = recent.length
        ? recent.map((b) => `- "${b.name}": ${b.flowers.join(", ")}`).join("\n")
        : "(none yet)";
      return structured({
        system:
          "You are a florist designing one original bouquet at a time for a single person whose taste you know well.",
        content: [
          {
            type: "text",
            text:
              `Their aesthetic profile (JSON):\n${JSON.stringify(profile)}\n\n` +
              `Recent bouquets — do not repeat these names or the same flower combination:\n${recentText}\n\n` +
              "Design one new bouquet that clearly belongs to this taste but is a fresh composition: vary the " +
              "focal flower, shape or accent compared with the recent ones. Give it a short, unique, poetic name " +
              "(2–4 words), list 3–7 flowers, a 1–2 sentence description, a palette of 4–6 hex colours with names, " +
              "and an imagePrompt for an image model: a photorealistic, softly lit, editorial photograph of the " +
              "bouquet on a plain light background, describing flowers, colours, shape, wrapping and foliage. " +
              "The imagePrompt must describe an original arrangement and must not ask to copy any reference image.",
          },
        ],
        schema: CONCEPT_SCHEMA,
        effort: "low",
      });
    },
  };
}
