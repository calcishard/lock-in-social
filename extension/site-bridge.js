// Executed on the user's real Lock In origin, not from a cloud server.
// It uses the ordinary signed-in Site session without reading credentials.
export async function siteRequest(action, body, handle) {
  const headers = { "Content-Type": "application/json" };
  if (handle) headers["X-Lock-Account"] = handle;
  try {
    const appearance = action === "appearance";
    const read = action === "get" || appearance;
    const params = new URLSearchParams();
    if (action === "get") {
      if (body?.device) params.set("device", body.device);
      if (body?.authorize) params.set("authorize", "1");
      if (body?.source) params.set("source", body.source);
      if (body?.scanId) params.set("scanId", body.scanId);
      if (body?.contract) params.set("contract", body.contract);
      if (body?.origin) params.set("origin", body.origin);
    }
    const response = await fetch(
      appearance
        ? "/api/appearance"
        : "/api/companion" + (params.size ? "?" + params : ""),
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
