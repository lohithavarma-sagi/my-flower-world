// AWS Lambda entry point for API Gateway (HTTP API, payload format 2.0).
import { createContext } from "../context.js";
import { createApp } from "../app.js";

let appPromise;
const getApp = () => (appPromise ??= createContext().then(createApp));

export async function handler(event) {
  const app = await getApp();
  const body = event.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body
    : "";
  const res = await app({
    method: event.requestContext?.http?.method || "GET",
    path: event.rawPath || "/",
    query: event.queryStringParameters || {},
    headers: event.headers || {},
    body,
  });
  return { statusCode: res.status, headers: res.headers, body: res.body };
}
