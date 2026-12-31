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

const cleanupPrefix = "lockin:push-cleanup:";
type Cleanup = { token: string } | { account: string; hash: string };
async function hashEndpoint(endpoint: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(endpoint),
  );
  return Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
const cleanupKey = (entry: Cleanup) =>
  cleanupPrefix +
  ("token" in entry ? entry.token : entry.account + ":" + entry.hash);
function queueCleanup(entry: Cleanup) {
  try {
    localStorage.setItem(cleanupKey(entry), JSON.stringify(entry));
  } catch {}
}
function cachedCleanup(account: string): Cleanup | null {
  try {
    return JSON.parse(
      localStorage.getItem("lockin:" + account + ":push-registration") ||
        "null",
    );
  } catch {
    return null;
  }
}
export async function rememberPushRegistration(
  sub: PushSubscription,
  token?: string,
) {
  const account = namespace,
    hash = await hashEndpoint(sub.endpoint);
  if (account !== namespace || !account) return;
  const entry: Cleanup = token ? { token } : { account, hash };
  try {
    localStorage.setItem(deviceKey("push-registration"), JSON.stringify(entry));
  } catch {}
}
let cleanupInFlight: Promise<boolean> | undefined;
export function retryPushCleanup() {
  if (cleanupInFlight) return cleanupInFlight;
  cleanupInFlight = (async () => {
    let complete = true;
    try {
      for (const key of Object.keys(localStorage).filter((k) =>
        k.startsWith(cleanupPrefix),
      )) {
        const entry = JSON.parse(
          localStorage.getItem(key) || "null",
        ) as Cleanup | null;
        if (!entry) continue;
        if (!("token" in entry) && entry.account !== namespace) continue;
        try {
          const response = await ("token" in entry ? fetch : api)("/api/push", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              "token" in entry
                ? { cleanupToken: entry.token }
                : { remove: true, endpointHash: entry.hash },
            ),
            signal: AbortSignal.timeout(3500),
          });
          if (response.ok) localStorage.removeItem(key);
          else complete = false;
        } catch {
          complete = false;
        }
      }
    } catch {
      complete = false;
    }
    return complete;
  })().finally(() => {
    cleanupInFlight = undefined;
  });
  return cleanupInFlight;
}
export async function accountPushStatus(sub: PushSubscription) {
  const account = namespace;
  const hash = await hashEndpoint(sub.endpoint);
  const res = await api("/api/push?endpointHash=" + hash, {
    cache: "no-store",
  });
  if (!res.ok) return false;
  const status = await res.json();
  const active =
    account === namespace &&
    status.namespace === account &&
    status.registered === true;
  if (active) await rememberPushRegistration(sub, status.cleanupToken);
  return active;
}

export async function clearBrowserPush(unregister = false) {
  const account = namespace;
  const cached = unregister ? cachedCleanup(account) : null;
  if (cached) queueCleanup(cached);
  if (!("serviceWorker" in navigator)) {
    if (unregister) await retryPushCleanup();
    return;
  }
  const reg = await navigator.serviceWorker
    .getRegistration()
    .catch(() => undefined);
  if (!reg) {
    if (unregister) await retryPushCleanup();
    return;
  }
  try {
    const sub = await reg.pushManager?.getSubscription();
    if (sub) {
      if (unregister) {
        const pending = cached ?? {
          account,
          hash: await hashEndpoint(sub.endpoint),
        };
        queueCleanup(pending);
        try {
          // Prefer the registration-specific capability; a stale cleanup must
          // never remove a newly registered subscription on a shared browser.
          const response = await api("/api/push", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              "token" in pending
                ? { cleanupToken: pending.token }
                : { endpointHash: pending.hash, remove: true },
            ),
            signal: AbortSignal.timeout(3500),
          });
          if (response.ok) {
            localStorage.removeItem(cleanupKey(pending));
            if (namespace === account)
              localStorage.removeItem(deviceKey("push-registration"));
          }
        } catch {
          /* the durable queue is retried after reconnect */
        }
      }
      await sub.unsubscribe();
    }
  } catch {
    /* A later account must still verify its own subscription. */
  }
  if (unregister) await retryPushCleanup();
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
      if (old) {
        const pending = cachedCleanup(old.namespace);
        if (pending) queueCleanup(pending);
        clearLocalAccount(old.namespace, old.handle);
      }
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
  await retryPushCleanup();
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
