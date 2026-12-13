// Binary storage for images.
//   local -> backend/.data/media/<key>, served by the dev server at /media/<key>
//   aws   -> private S3 bucket, served through CloudFront at /media/<key>
//   netlify -> Netlify Blobs, served by the api function at /media/<key>
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { createNetlifyBlobs } from "./netlify-storage.js";

const SAFE_KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/i;

function assertKey(key) {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error(`Unsafe blob key: ${key}`);
}

export function createBlobs(config) {
  if (config.storage === "netlify") return createNetlifyBlobs(config);
  const url = (key) => `${config.mediaBaseUrl.replace(/\/$/, "")}/${key}`;
  if (config.storage !== "aws") {
    const root = path.join(config.dataDir, "media");
    return {
      url,
      async put(key, buffer, contentType) {
        assertKey(key);
        const file = path.join(root, key);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, buffer);
        await writeFile(file + ".type", contentType);
        return url(key);
      },
      async get(key) {
        assertKey(key);
        const file = path.join(root, key);
        try {
          return { body: await readFile(file), contentType: await readFile(file + ".type", "utf8") };
        } catch (err) {
          if (err.code === "ENOENT") return null;
          throw err;
        }
      },
      async delete(key) {
        assertKey(key);
        const file = path.join(root, key);
        await unlink(file).catch(() => {});
        await unlink(file + ".type").catch(() => {});
      },
    };
  }

  // Objects live under "media/" so CloudFront can serve /media/<key> straight from the bucket.
  const s3Key = (key) => `media/${key}`;
  let s3p;
  const s3 = () =>
    (s3p ??= import("@aws-sdk/client-s3").then((m) => ({ m, client: new m.S3Client({}) })));
  return {
    url,
    async put(key, buffer, contentType) {
      assertKey(key);
      const { m, client } = await s3();
      await client.send(
        new m.PutObjectCommand({
          Bucket: config.mediaBucket,
          Key: s3Key(key),
          Body: buffer,
          ContentType: contentType,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
      return url(key);
    },
    async get(key) {
      assertKey(key);
      const { m, client } = await s3();
      try {
        const out = await client.send(new m.GetObjectCommand({ Bucket: config.mediaBucket, Key: s3Key(key) }));
        return { body: Buffer.from(await out.Body.transformToByteArray()), contentType: out.ContentType };
      } catch (err) {
        if (err.name === "NoSuchKey") return null;
        throw err;
      }
    },
    async delete(key) {
      assertKey(key);
      const { m, client } = await s3();
      await client.send(new m.DeleteObjectCommand({ Bucket: config.mediaBucket, Key: s3Key(key) }));
    },
  };
}
