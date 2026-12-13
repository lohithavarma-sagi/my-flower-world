// API client: same-origin /api, optional access key, friendly errors, job polling.
import { load } from "./storage.js";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = { Accept: "application/json" };
  const key = load("accessKey", "");
  if (key) headers["x-app-key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(navigator.onLine === false ? "You're offline. Please reconnect and try again." : "Couldn't reach the server. Please try again.", 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const err = new ApiError(data?.error || `Request failed (${res.status}).`, res.status);
    if (res.status === 401) window.dispatchEvent(new CustomEvent("mfw:unauthorised", { detail: { key } }));
    throw err;
  }
  return data;
}

// Polls a background job until it is done or fails.
export async function waitForJob(jobId, { interval = 1500, timeout = 6 * 60_000, onUpdate } = {}) {
  const started = Date.now();
  for (;;) {
    const { job } = await api(`/jobs/${jobId}`);
    onUpdate?.(job);
    if (job.status === "done") return job;
    if (job.status === "error") throw new ApiError(job.error || "The job failed.", 500);
    if (Date.now() - started > timeout) throw new ApiError("This is taking longer than expected. It will keep going — check back soon.", 504);
    await new Promise((r) => setTimeout(r, interval));
  }
}
