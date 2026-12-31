import { del, get, list, put } from "@vercel/blob";

// Only server routes use private object storage. Never return a blob URL to a client.
export function photoStorage() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  return {
    async get(key: string) {
      const result = await get(key, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200) return null;
      const body = result.stream;
      return { body, arrayBuffer: () => new Response(body).arrayBuffer() };
    },
    async put(key: string, bytes: ArrayBuffer) {
      await put(key, bytes, {
        access: "private",
        contentType: "image/jpeg",
        addRandomSuffix: false,
      });
    },
    async delete(keys: string[]) {
      if (keys.length) await del(keys);
    },
    async list(options: { prefix: string; limit: number }) {
      const result = await list(options);
      return {
        objects: result.blobs.map((blob) => ({ key: blob.pathname })),
        truncated: result.hasMore,
      };
    },
  };
}
