// A queued push is not proof that the account is still signed in or subscribed.
async function displayPush(event) {
  try {
    const payload = event.data?.json();
    if (!payload?.namespace || typeof payload.body !== "string") return;
    const sub = await self.registration.pushManager.getSubscription();
    if (!sub) return;
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(sub.endpoint),
    );
    const hash = Array.from(new Uint8Array(bytes), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    const res = await fetch("/api/push?endpointHash=" + hash, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return;
    const status = await res.json();
    if (!status.registered || status.namespace !== payload.namespace) return;
    await self.registration.showNotification("Lock In", {
      body: payload.body,
      tag: "lockin",
      icon: "/brand/Sakura/lock-in.svg",
    });
  } catch {
    /* Never expose a prior account's queued notification offline. */
  }
}
self.addEventListener("push", (event) => event.waitUntil(displayPush(event)));
self.addEventListener("message", (event) => {
  if (event.data?.type === "clear-notifications")
    event.waitUntil(
      self.registration
        .getNotifications()
        .then((items) => items.forEach((n) => n.close())),
    );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/"));
});
