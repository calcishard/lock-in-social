// Prevent an old tab saving its form into a different account after a sign-out.
let expected = "";
export function bindAccount(handle: string) {
  expected = handle;
}

export async function api(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (expected) headers.set("X-Lock-Account", expected);
  const response = await fetch(path, { ...options, headers });
  if (expected && response.status === 401) location.reload();
  return response;
}

export function deviceKey(name: string) {
  return expected + ":" + name;
}

export function localPins(): Record<string, { lat: number; lon: number }> {
  try {
    return JSON.parse(localStorage.getItem(deviceKey("pins")) || "{}");
  } catch {
    return {};
  }
}

export async function post<T = { message: string }>(
  url: string,
  body: unknown,
) {
  const res = await api("/api/" + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await res.json()) as T & { message?: string };
  if (!res.ok)
    throw Error(reply?.message || "Could not save. Please try again.");
  return reply;
}
