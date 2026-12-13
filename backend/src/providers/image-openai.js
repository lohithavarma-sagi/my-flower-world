// OpenAI image generation (gpt-image-1 family). When reference images are
// available they are sent to the images "edits" endpoint as loose style
// references; the prompt asks for an original arrangement, never a copy.
import { ProviderError } from "./errors.js";

const API = "https://api.openai.com/v1";

export function createOpenAIImage(config) {
  if (!config.openaiApiKey) {
    throw new ProviderError("IMAGE_PROVIDER=openai but OPENAI_API_KEY is not set.", { retryable: false });
  }

  async function call(path, body, isForm) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 240_000);
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.openaiApiKey}`,
          ...(isForm ? {} : { "Content-Type": "application/json" }),
        },
        body: isForm ? body : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw new ProviderError(
        err.name === "AbortError" ? "Image generation timed out; will retry." : "Could not reach OpenAI; will retry.",
      );
    } finally {
      clearTimeout(timer);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json.error?.message || res.statusText;
      if (res.status === 401 || res.status === 403)
        throw new ProviderError(`OpenAI rejected the API key: ${msg}`, { retryable: false });
      if (res.status === 400) throw new ProviderError(`OpenAI rejected the request: ${msg}`, { retryable: false });
      throw new ProviderError(`OpenAI error ${res.status}: ${msg}`);
    }
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError("OpenAI returned no image; will retry.");
    return Buffer.from(b64, "base64");
  }

  return {
    name: "openai",
    // references: [{ buffer, contentType }]
    async generate({ concept, references = [] }) {
      const prompt =
        `${concept.imagePrompt}\n\nCreate an original bouquet photograph. ` +
        (references.length
          ? "The attached images only show the person's general taste in flowers, colours and wrapping; " +
            "do not reproduce any of them — compose a new arrangement."
          : "");
      let buffer;
      if (references.length) {
        const form = new FormData();
        form.append("model", config.openaiImageModel);
        form.append("prompt", prompt);
        form.append("size", "1024x1536");
        form.append("quality", config.openaiImageQuality);
        references.forEach((r, i) =>
          form.append("image[]", new Blob([r.buffer], { type: r.contentType }), `reference-${i}.jpg`),
        );
        buffer = await call("/images/edits", form, true);
      } else {
        buffer = await call("/images/generations", {
          model: config.openaiImageModel,
          prompt,
          size: "1024x1536",
          quality: config.openaiImageQuality,
        });
      }
      return { buffer, contentType: "image/png", ext: "png" };
    },
  };
}
