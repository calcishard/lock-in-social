// Executed on the user's real Lock In origin, not from a cloud server.
// It uses the ordinary signed-in Site session without reading credentials.
export async function siteRequest(action, body, handle) {
  const headers = { "Content-Type": "application/json" };
  if (handle) headers["X-Lock-Account"] = handle;
  try {
    const appearance = action === "appearance";
    const read = action === "get" || appearance;
    const response = await fetch(
      appearance
        ? "/api/appearance"
        : "/api/companion" +
            (action === "get" && body?.device
              ? "?device=" +
                encodeURIComponent(body.device) +
                (body.authorize ? "&authorize=1" : "")
              : ""),
      {
        method: read ? "GET" : "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
        redirect: "error",
        headers,
        ...(read ? {} : { body: JSON.stringify({ action, ...body }) }),
      },
    );
    const payload = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      payload: appearance ? { theme: payload?.theme } : payload,
    };
  } catch {
    return { ok: false, status: 0, payload: null };
  }
}
