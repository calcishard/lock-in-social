// Push can arrive with no planner tab open. Use the saved theme, never an unsaved preview.
async function notificationIcon() {
  try {
    const res = await fetch("/api/appearance", {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const { theme } = await res.json();
      if (typeof theme === "string" && /^[A-Za-z]+$/.test(theme))
        return "/brand/" + theme + "/lock-in.svg";
    }
  } catch {}
  return "/brand/Sakura/lock-in.svg";
}
self.addEventListener("push", (event) => {
  const body = event.data?.text() || "Open today’s plan";
  event.waitUntil(
    notificationIcon().then((icon) =>
      self.registration.showNotification("Lock In", {
        body,
        tag: "lockin",
        icon,
      }),
    ),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/"));
});
