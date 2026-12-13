// VAPID keys are a P-256 key pair, base64url encoded (the format web-push uses).
import { generateKeyPairSync } from "node:crypto";

export function generateVapidKeys() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const b = (s) => Buffer.from(s, "base64url");
  return {
    publicKey: Buffer.concat([Buffer.from([4]), b(pub.x), b(pub.y)]).toString("base64url"),
    privateKey: priv.d,
  };
}
