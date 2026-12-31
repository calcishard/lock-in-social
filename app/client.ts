// Prevent an old tab saving its form into a different account after a sign-out.
let expected = "",
  namespace = "",
  semester = "";
const activeKey = "lockin:active-account";
export function bindAccount(handle: string, account = handle) {
  if (namespace !== account) semester = "";
  expected = handle;
  namespace = account;
}

export async function api(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (expected) headers.set("X-Lock-Account", expected);
  if (namespace && namespace !== expected)
    headers.set("X-Lock-Namespace", namespace);
  // A 401 is not a reason to destroy an unacknowledged local draft.
  return fetch(path, { ...options, headers });
}

export function bindSemester(id?: string) {
  semester = id || "";
}
export function deviceKey(name: string) {
  return (
    "lockin:" + namespace + ":" + name + (name === "pins" ? ":" + semester : "")
  );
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

export async function accountPushStatus(sub: PushSubscription) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(sub.endpoint),
  );
  const hash = Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  const res = await api("/api/push?endpointHash=" + hash, {
    cache: "no-store",
  });
  if (!res.ok) return false;
  const status = await res.json();
  return status.namespace === namespace && status.registered === true;
}

export async function clearBrowserPush(unregister = false) {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker
    .getRegistration()
    .catch(() => undefined);
  if (!reg) return;
  try {
    const sub = await reg.pushManager?.getSubscription();
    if (sub) {
      if (unregister)
        await api("/api/push", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sub, remove: true }),
          signal: AbortSignal.timeout(3500),
        }).catch(() => {});
      await sub.unsubscribe();
    }
  } catch {
    /* A later account must still verify its own subscription. */
  }
  try {
    for (const n of await reg.getNotifications()) n.close();
  } catch {}
  reg.active?.postMessage({ type: "clear-notifications" });
}

export function clearLocalAccount(account = namespace, handle = expected) {
  try {
    for (const k of Object.keys(localStorage))
      if (
        k.startsWith("lockin:" + account + ":") ||
        (handle && k.startsWith(handle + ":"))
      )
        localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage))
      if (
        k.startsWith("lockin:" + account + ":") ||
        (handle && k.startsWith(handle + ":"))
      )
        sessionStorage.removeItem(k);
    if (
      JSON.parse(localStorage.getItem(activeKey) || "null")?.namespace ===
      account
    )
      localStorage.removeItem(activeKey);
  } catch {}
}
export async function prepareBrowserAccount(handle: string, account: string) {
  bindAccount(handle, account);
  try {
    const old = JSON.parse(localStorage.getItem(activeKey) || "null");
    if (old?.namespace !== account) {
      if (old) clearLocalAccount(old.namespace, old.handle);
      // Legacy local state used a handle only; it cannot prove account ownership.
      if (handle) clearLocalAccount(account, handle);
      await clearBrowserPush();
    }
    localStorage.setItem(
      activeKey,
      JSON.stringify({ namespace: account, handle }),
    );
  } catch {
    await clearBrowserPush();
  }
}
export async function signOutCleanup() {
  if (!namespace) {
    try {
      const active = JSON.parse(localStorage.getItem(activeKey) || "null");
      if (active?.namespace) bindAccount(active.handle || "", active.namespace);
    } catch {}
  }
  await clearBrowserPush(true);
  clearLocalAccount();
}

export function browserAccountChanged(event: StorageEvent, account: string) {
  if (event.key !== activeKey) return false;
  try {
    return JSON.parse(event.newValue || "null")?.namespace !== account;
  } catch {
    return true;
  }
}
