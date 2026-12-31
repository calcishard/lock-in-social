import {
  api,
  accountPushStatus,
  retryPushCleanup,
  rememberPushRegistration,
  clearBrowserPush,
  deviceKey,
  localPins,
  post,
} from "@/app/client";
import { type Data } from "@/app/model";
import { locKey } from "@/app/planner/location";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";

export function Privacy({
  data,
  read,
  auto,
  toggle,
}: {
  data: Data;
  read: () => void;
  auto: boolean;
  toggle: () => void;
}) {
  const { courses } = data;
  const [message, set] = useState(""),
    [enabled, on] = useState(false);
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        const active = !!sub && (await accountPushStatus(sub));
        if (live) on(active);
      } catch {
        if (live) on(false);
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => {
      live = false;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function notifications() {
    try {
      if (
        !(
          "Notification" in window &&
          "serviceWorker" in navigator &&
          "PushManager" in window
        )
      )
        throw Error(
          "Web Push is unavailable here. On iPhone, add Lock In to your Home Screen, then open it there.",
        );
      if (!enabled && (await Notification.requestPermission()) !== "granted")
        throw Error("Allow notifications in browser settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if (enabled) await clearBrowserPush(true);
      else {
        if (!(await retryPushCleanup()))
          throw Error(
            "Previous notification cleanup is still pending. Try again when online.",
          );
        const existing = await reg.pushManager.getSubscription();
        if (existing && !(await accountPushStatus(existing)))
          await existing.unsubscribe();
        const res = await api("/api/push");
        if (!res.ok) throw Error("Could not register this device.");
        const { key } = await res.json();
        const sub =
          (await reg.pushManager.getSubscription()) ||
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        const { cleanupToken } = await post<{ cleanupToken: string }>("push", {
          sub,
          remove: false,
        });
        await rememberPushRegistration(sub, cleanupToken);
      }
      on(!enabled);
      set(enabled ? "Notifications off." : "Medal notifications enabled.");
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <>
      <section className="card">
        <header style={{ flexWrap: "wrap" }}>
          <h2>Attendance</h2>
        </header>
        <p className="hint">
          During class, save a classroom pin once for that series. Check-ins
          require a location fix accurate to 40 m or better and within 40 m of
          the pin. Indoor GPS can be unreliable. An unverified class stays
          unconfirmed.
        </p>

        <label className="checkline">
          <input type="checkbox" checked={auto} onChange={toggle} />
          Automatic check-in on this device
        </label>
        <small>
          Only while this page is visible during class. New pins stay in this
          browser. Only a successful check-in and time are saved to your
          account. This is a personal log.
        </small>
        {Array.from(
          new Set([...Object.keys(localPins()), ...(data.rooms || [])]),
        ).map((room) => {
          const i = data.items.find((x) => locKey(x) === room);
          return (
            <div className="entry full" key={room}>
              {i
                ? courses[i.c] + " · " + i.title + " · " + i.room
                : "Saved room"}
              <button
                className="text"
                onClick={async () => {
                  const pins = localPins();
                  delete pins[room];
                  localStorage.setItem(deviceKey("pins"), JSON.stringify(pins));
                  await post("location", { action: "forget", room });
                  read();
                }}
              >
                Forget{" "}
                {(data.rooms || []).includes(room)
                  ? "legacy server pin and local pin"
                  : "pin"}
              </button>
            </div>
          );
        })}
      </section>
      <section className="card">
        <h2>Notifications</h2>
        <p className="hint">
          Get a notification when you earn a medal. On iPhone, open Lock In from
          your Home Screen.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => notifications()}>
            <Bell size={17} />
            {enabled ? "Disconnect device" : "Enable push"}
          </button>
        </div>
        <small role="status">{message}</small>
      </section>
    </>
  );
}
