import { deviceKey, localPins, post } from "@/app/client";
import { clock, localTime, todayISO } from "@/app/dates";
import { type Data } from "@/app/model";
import { inRange, validReading } from "@/app/planner/attendance";
import { inClass, locKey } from "@/app/planner/location";
import { useLocationReading } from "@/app/planner/location-check";
import { MapPin } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

export function CheckIn({
  data,
  read,
  auto,
  ready,
}: {
  data: Data;
  read: () => void;
  auto: boolean;
  ready: boolean;
}) {
  const { courses } = data;
  const [, tick] = useState(0),
    [working, busy] = useState(false),
    [message, set] = useState(""),
    last = useRef(0);
  const date = todayISO(data.zone);
  const time = localTime(data.zone);
  const current = data.items.find(
    (i) => inClass(i, date, time) && i.status !== "Attended",
  );
  const { measure, display } = useLocationReading(current?.id);
  const pinned = current && localPins()[locKey(current)];
  async function locate() {
    if (
      !current ||
      !ready ||
      working ||
      !inClass(current, todayISO(data.zone), localTime(data.zone)) ||
      document.hidden
    )
      return;
    busy(true);
    set("");
    last.current = Date.now();
    try {
      const fix = await measure();
      if (
        document.hidden ||
        !inClass(current, todayISO(data.zone), localTime(data.zone))
      )
        return;
      if (!validReading(fix, Date.now()))
        throw Error("Try again with precise location enabled.");
      if (!pinned) {
        localStorage.setItem(
          deviceKey("pins"),
          JSON.stringify({
            ...localPins(),
            [locKey(current)]: { lat: fix.lat, lon: fix.lon },
          }),
        );
        set("Saved on this device. Check in when ready.");
        return;
      }
      if (!inRange(fix, pinned)) throw Error("Outside the 40 m room radius.");
      const result = await post("location", {
        item: current.id,
        action: "attend",
        matched: true,
      });
      set(result.message);
      read();
    } catch (e) {
      set((e as Error).message || "Allow precise location, then try again.");
    } finally {
      busy(false);
    }
  }
  // Room and friend updates can render this component faster than the clock.
  // Keep one timer alive and let it read the latest class and permission.
  const check = useEffectEvent(() => {
    if (document.hidden) return;
    tick((n) => n + 1);
    if (auto && pinned && Date.now() - last.current > 60000) locate();
  });
  useEffect(() => {
    const id = setInterval(() => check(), 12000);
    const wake = () => check();
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  useEffect(() => {
    set("");
    last.current = 0;
  }, [current?.id]);
  if (!current) return null;
  return (
    <section className="card checkin">
      <header>
        <h2>
          <MapPin size={18} /> {courses[current.c]} · {current.title}
        </h2>
        <strong>In session</strong>
      </header>
      <p>
        {current.room || "Classroom"} · {clock(current.time)} –{" "}
        {clock(current.end || "")}
      </p>
      <small>
        {pinned
          ? "Check-in requires a fresh location within 40 metres."
          : "Stand in the classroom and save its location once. The pin stays on this device."}
      </small>
      <div className="actions">
        <button
          className="primary"
          disabled={working || !ready}
          onClick={locate}
        >
          {pinned ? "Check location & attend" : "Save classroom location"}
        </button>
      </div>
      {display}
      <p role="status">{message}</p>
    </section>
  );
}
