// Errors from AI providers. `retryable` tells the scheduler whether trying
// again later could help (rate limits, timeouts) or not (bad API key).
export class ProviderError extends Error {
  constructor(message, { retryable = true } = {}) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
  }
}
