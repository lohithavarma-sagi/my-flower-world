// Key-value storage with a single-table layout (see docs/DATABASE.md).
// Every item has a sort key `sk`; the partition key is fixed to the one user.
//   local -> JSON file on disk (development and tests)
//   aws   -> DynamoDB table (PK = "USER#me", SK = sk)
//   netlify -> Netlify Blobs (see lib/netlify-storage.js)
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { createNetlifyStore } from "./netlify-storage.js";

export const PK = "USER#me";

export function createStore(config) {
  if (config.storage === "netlify") return createNetlifyStore();
  return config.storage === "aws" ? createDynamoStore(config) : createFileStore(config);
}

function createFileStore(config) {
  const file = path.join(config.dataDir, "db.json");
  let cache = null;
  let chain = Promise.resolve();

  async function load() {
    if (cache) return cache;
    try {
      cache = JSON.parse(await readFile(file, "utf8"));
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
      cache = {};
    }
    return cache;
  }
  async function persist() {
    await mkdir(config.dataDir, { recursive: true });
    const tmp = file + ".tmp";
    await writeFile(tmp, JSON.stringify(cache, null, 2));
    await rename(tmp, file);
  }
  // Serialise writes so concurrent requests never corrupt the file.
  const locked = (fn) => (chain = chain.then(fn, fn));

  return {
    async get(sk) {
      const db = await load();
      return db[sk] ? structuredClone(db[sk]) : null;
    },
    put(item) {
      if (!item.sk) throw new Error("item.sk is required");
      return locked(async () => {
        const db = await load();
        db[item.sk] = structuredClone(item);
        await persist();
        return item;
      });
    },
    delete(sk) {
      return locked(async () => {
        const db = await load();
        delete db[sk];
        await persist();
      });
    },
    async query(prefix) {
      const db = await load();
      return Object.keys(db)
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((k) => structuredClone(db[k]));
    },
  };
}

function createDynamoStore(config) {
  let docPromise;
  const doc = () =>
    (docPromise ??= (async () => {
      const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
      const lib = await import("@aws-sdk/lib-dynamodb");
      return {
        lib,
        client: lib.DynamoDBDocumentClient.from(new DynamoDBClient({}), {
          marshallOptions: { removeUndefinedValues: true },
        }),
      };
    })());
  const strip = (it) => {
    if (!it) return null;
    const { PK: _pk, SK: _sk, ...rest } = it;
    return rest;
  };

  return {
    async get(sk) {
      const { lib, client } = await doc();
      const out = await client.send(new lib.GetCommand({ TableName: config.tableName, Key: { PK, SK: sk } }));
      return strip(out.Item);
    },
    async put(item) {
      if (!item.sk) throw new Error("item.sk is required");
      const { lib, client } = await doc();
      await client.send(new lib.PutCommand({ TableName: config.tableName, Item: { PK, SK: item.sk, ...item } }));
      return item;
    },
    async delete(sk) {
      const { lib, client } = await doc();
      await client.send(new lib.DeleteCommand({ TableName: config.tableName, Key: { PK, SK: sk } }));
    },
    async query(prefix) {
      const { lib, client } = await doc();
      const items = [];
      let ExclusiveStartKey;
      do {
        const out = await client.send(
          new lib.QueryCommand({
            TableName: config.tableName,
            KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
            ExpressionAttributeValues: { ":pk": PK, ":p": prefix },
            ExclusiveStartKey,
          }),
        );
        items.push(...(out.Items || []).map(strip));
        ExclusiveStartKey = out.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
  };
}
