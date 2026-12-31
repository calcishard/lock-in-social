// Bound the actual UTF-8 body, even when Content-Length is absent or inaccurate.
export async function boundedJson(
  req: Request,
  limit: number,
): Promise<{ ok: true; value: unknown } | { ok: false; status: number }> {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > limit) return { ok: false, status: 413 };
  if (!req.body) return { ok: false, status: 400 };
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  const parts: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return { ok: true, value: JSON.parse(parts.join("")) };
  } catch {
    return { ok: false, status: 400 };
  } finally {
    reader.releaseLock();
  }
}
