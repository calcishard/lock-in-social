import { api } from "./client";
import { useRef, useEffect, useState, type CSSProperties } from "react";
import {
  Zap,
  Flame,
  Orbit,
  Send,
  Clock3,
  Crown,
  BookOpen,
  Moon,
  Target,
  Users,
  Medal,
  Trophy,
  Check,
  LockKeyhole,
  Plus,
  X,
  UserPlus,
  Trash2,
  Play,
  Clipboard,
  RefreshCw,
} from "lucide-react";
import { type Appearance, photoURL, palettes } from "./appearance";
import {
  type Data,
  add,
  todayISO,
  defaultTimes,
  duration,
  fmt,
  days,
} from "./model";
import { medals, rarity, milestones } from "./achievements";

export type Viewer = { handle: string };
type Earned = Record<string, string>;
type Person = Viewer & {
  appearance: Appearance;
  bio: string;
  level: number;
  live: boolean;
  weekly: number | null;
  awards: Earned;
};
type Social = {
  me: Person & { share: boolean; ranked: boolean };
  friends: Person[];
  outgoing: string[];
  blocked: string[];
  incoming: string[];
};
async function post(path: string, data: object) {
  const res = await api("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const value = await res.json();
  if (!res.ok) throw Error(value?.message || "Could not save. Try again.");
  return value;
}
export function useFriends(status: string, running: boolean, handle: string) {
  const [state, set] = useState<Social | null>(null),
    [error, fail] = useState(""),
    [reward, unlock] = useState("");
  const request = useRef(0),
    last = useRef<Earned | null>(null);
  async function refresh() {
    const id = ++request.current;
    try {
      const res = await api("/api/friends", { cache: "no-store" });
      if (res.status === 401) {
        location.reload();
        return;
      }
      if (!res.ok) throw Error();
      const v: Social = await res.json();
      if (id !== request.current) return;
      if (v.me.handle !== handle) {
        location.reload();
        return;
      }
      if (last.current) {
        const earned = medals.filter(
          ([k]) => v.me.awards[k] && !last.current![k],
        );
        if (earned.length) unlock(earned.map((m) => m[1]).join(" · "));
      }
      last.current = v.me.awards;
      set(v);
      fail("");
    } catch {
      if (id === request.current) {
        set(null);
        fail("Couldn’t refresh friends. Try again.");
      }
    }
  }
  useEffect(() => {
    if (status === "ready") void refresh();
  }, [status]);
  useEffect(() => {
    const poll = () => {
      if (!document.hidden) void refresh();
    };
    const id = setInterval(poll, 25000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  useEffect(() => {
    if (!state?.me.share || !running) return;
    const beat = (live: boolean) =>
      post("friends", { action: "presence", live }).catch(() => {});
    void beat(true);
    const id = setInterval(() => void beat(true), 30000);
    return () => {
      clearInterval(id);
      void beat(false);
    };
  }, [running, state?.me.share]);
  useEffect(() => {
    if (!reward) return;
    const id = setTimeout(() => unlock(""), 4600);
    return () => clearTimeout(id);
  }, [reward]);
  async function act(action: string, params: object = {}) {
    let message = "";
    try {
      await post("friends", { action, ...params });
    } catch (e) {
      message = (e as Error).message;
    }
    await refresh();
    if (message) {
      fail(message);
      return false;
    }
    return true;
  }
  return { state, act, refresh, error, reward };
}

export function SettingsForm({
  data,
  save,
}: {
  data: Data;
  save: (v: Data) => void;
}) {
  const first = !data.courses.length;
  const [rows, change] = useState(() =>
    first
      ? [{ code: "", name: "" }]
      : data.courses.map((code, i) => ({ code, name: data.names[i] })),
  );
  const [msg, note] = useState("");
  const initialZone = first
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : data.zone;
  const zones = Array.from(
    new Set([initialZone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
  );
  const [start, begin] = useState(data.start || todayISO(initialZone));
  const [end, finish] = useState(data.finish || add(start, 120));
  return (
    <section className="card formCard">
      <header>
        <h2>Courses & term</h2>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            val = (k: string) => String(f.get(k) || "").trim();
          const courses = rows.map((r) => r.code.trim()),
            names = rows.map((r) => r.name.trim());
          if (
            !val("term") ||
            courses.some((c) => !c) ||
            new Set(courses.map((x) => x.toLowerCase())).size !== courses.length
          )
            return note(
              "Choose a term name and a different code for each course.",
            );
          if (days(start, end) < 0 || days(start, end) > 366)
            return note("Pick a term of up to one year.");
          const links: Record<string, string> = {};
          for (const line of val("links")
            .split("\n")
            .filter((v) => v.trim())) {
            const parts = line.match(/^(.+?)\s+(https?:\/\/\S+)$/i);
            if (!parts)
              return note(
                "Use one name and URL per line, like Library https://example.org.",
              );
            links[parts[1]] = parts[2];
          }
          const goal = Number(val("goal"));
          const times = defaultTimes(courses.length, goal).map(
            (v, j) => (data.customTimes && data.times[j]) || v,
          );
          save({
            ...data,
            courses,
            names,
            term: val("term"),
            school: val("school"),
            zone: val("zone"),
            start,
            finish: end,
            goal,
            times,
            links,
            daily: undefined,
          });
          note("Planner updated.");
        }}
      >
        <div className="pair">
          <label>
            Term name
            <input
              required
              maxLength={60}
              name="term"
              defaultValue={data.term}
              placeholder="e.g. Spring term"
            />
          </label>
          <label>
            School (optional)
            <input
              maxLength={100}
              name="school"
              defaultValue={data.school}
              placeholder="Your school"
            />
          </label>
        </div>
        <div className="pair">
          <label>
            First day
            <input
              required
              type="date"
              value={start}
              onChange={(e) => {
                const d = e.target.value;
                begin(d);
                if (d && first) finish(add(d, 120));
              }}
            />
          </label>
          <label>
            Last day, including exams
            <input
              required
              type="date"
              value={end}
              min={start}
              onChange={(e) => finish(e.target.value)}
            />
          </label>
        </div>
        <div className="pair">
          <label>
            Time zone
            <select name="zone" defaultValue={initialZone}>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <label>
            Daily minutes per course
            <input
              name="goal"
              type="number"
              required
              min="5"
              max="240"
              defaultValue={data.goal}
            />
          </label>
        </div>
        <h3>Courses</h3>
        {rows.map((r, j) => (
          <div key={j} className="courseInputs">
            <input
              placeholder="Code or subject"
              aria-label={"Course " + (j + 1)}
              required
              value={r.code}
              maxLength={40}
              onChange={(e) =>
                change(
                  rows.map((a, k) =>
                    j === k ? { ...a, code: e.target.value } : a,
                  ),
                )
              }
            />
            <input
              aria-label={"Title " + (j + 1)}
              placeholder="Course title (optional)"
              maxLength={100}
              value={r.name}
              onChange={(e) =>
                change(
                  rows.map((a, k) =>
                    j === k ? { ...a, name: e.target.value } : a,
                  ),
                )
              }
            />
            {j >= data.courses.length && rows.length > 1 && (
              <button
                type="button"
                className="icon"
                aria-label="Remove new course"
                onClick={() => change(rows.filter((_, k) => j !== k))}
              >
                <X size={18} />
              </button>
            )}
          </div>
        ))}
        {rows.length < 16 && (
          <button
            type="button"
            className="text"
            onClick={() => change([...rows, { code: "", name: "" }])}
          >
            <Plus size={16} />
            Add course
          </button>
        )}
        {!first && (
          <small>
            Renaming keeps the work and history in that row. Add a new row for a
            different subject.
          </small>
        )}
        <details>
          <summary>Quick links</summary>
          <label>
            One name and URL per line
            <textarea
              name="links"
              placeholder="Library https://example.org"
              defaultValue={Object.entries(data.links)
                .map(([n, u]) => n + " " + u)
                .join("\n")}
            />
          </label>
        </details>
        <button className="primary">
          {first ? "Open my planner" : "Save planner settings"}
        </button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </section>
  );
}
export function Account({ viewer }: { viewer: Viewer }) {
  const [msg, set] = useState("");
  return (
    <section className="card">
      <header>
        <h2>@{viewer.handle}</h2>
        <button
          className="ghost"
          onClick={async () => {
            try {
              await post("logout", {});
              location.reload();
            } catch {
              set("Please retry signing out.");
            }
          }}
        >
          Sign out
        </button>
      </header>
      <details>
        <summary>Connect a compatible MCP client</summary>
        <p>
          Point your client at {location.origin}/mcp. A personal bearer token
          grants access to your planner and sync tools. Keep it private.
          Creating a token replaces your previous one.
        </p>
        <div className="actions">
          {["create", "revoke"].map((action) => (
            <button
              className="ghost"
              key={action}
              onClick={async () => {
                if (
                  !confirm(
                    action === "create"
                      ? "Create a new planner token and invalidate the old one?"
                      : "Disconnect your planner token?",
                  )
                )
                  return;
                try {
                  const result = await post("token", { action });
                  set(result.key || "Token revoked.");
                } catch {
                  set("Please try again.");
                }
              }}
            >
              {action === "create" ? "Create token" : "Revoke token"}
            </button>
          ))}
        </div>
      </details>
      {msg && (
        <div className="actions">
          <code style={{ overflowWrap: "anywhere" }}>{msg}</code>
          <button className="text" onClick={() => set("")}>
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}
const emblems = {
  bolt: Zap,
  clock: Clock3,
  flame: Flame,
  send: Send,
  book: BookOpen,
  moon: Moon,
  crown: Crown,
  orbit: Orbit,
  target: Target,
};
type Badge = (typeof medals)[number];
function Jewel({ badge, locked = false }: { badge: Badge; locked?: boolean }) {
  const Icon = emblems[badge[6]];
  return (
    <span
      className={"jewel rarity" + badge[5] + (locked ? " locked" : "")}
      aria-hidden="true"
    >
      <span>
        <Icon size={27} strokeWidth={2.2} />
      </span>
      <b>{"✦".repeat(badge[5] + 1)}</b>
    </span>
  );
}
export function BadgeShelf({
  awards,
  data,
  today,
  open,
  full = false,
  friend = false,
}: {
  awards: Earned;
  data?: Data;
  today?: string;
  open?: () => void;
  full?: boolean;
  friend?: boolean;
}) {
  const [selected, pick] = useState<Badge | null>(null);
  const earned = medals
    .filter(([id]) => awards[id])
    .sort((a, b) => awards[b[0]].localeCompare(awards[a[0]]) || b[5] - a[5]);
  const progress =
    full && data && today ? milestones(data, today).metrics : null;
  return (
    <section className="card badgeShelf">
      <header>
        <h2>
          <Medal size={21} /> {full ? "Medal collection" : "Achievements"}{" "}
          <small>
            {earned.length} / {medals.length}
          </small>
        </h2>
        {open && (
          <button className="text" onClick={open}>
            View all
          </button>
        )}
      </header>
      {!earned.length && !full && (
        <div className="noMedal">
          {!friend && <Jewel badge={medals[0]} locked />}
          <p>
            {friend
              ? "No medals earned yet."
              : "Log 5 minutes to unlock First spark."}
          </p>
        </div>
      )}
      {full && (
        <p>
          Tap a medal for its requirements. Only earned medals appear on your
          profile.
        </p>
      )}
      {full && (
        <div className="badgeGrid">
          {medals.map((m) => (
            <button
              key={m[0]}
              className={"badgeCard " + (awards[m[0]] ? "earned" : "")}
              onClick={() => pick(m)}
            >
              <Jewel badge={m} locked={!awards[m[0]]} />
              <strong>{m[1]}</strong>
              <small>
                {awards[m[0]] ? "Earned · " + fmt(awards[m[0]]) : rarity[m[5]]}
              </small>
              {!awards[m[0]] && progress && (
                <progress max={m[4]} value={Math.min(m[4], progress[m[3]])} />
              )}
            </button>
          ))}
        </div>
      )}
      {!full && !!earned.length && (
        <div className="badgeLine">
          {earned.map((m) => (
            <button
              key={m[0]}
              aria-label={m[1]}
              title={m[1]}
              onClick={() => pick(m)}
            >
              <Jewel badge={m} />
            </button>
          ))}
        </div>
      )}
      {selected && (
        <MedalDetail
          badge={selected}
          date={awards[selected[0]]}
          value={progress?.[selected[3]]}
          close={() => pick(null)}
        />
      )}
    </section>
  );
}
function MedalDetail({
  badge,
  date,
  value,
  close,
}: {
  badge: Badge;
  date?: string;
  value?: number;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const format = (n: number) =>
    ["minutes", "bestDay"].includes(badge[3]) ? duration(n) : String(n);
  return (
    <dialog
      className="medalDetail"
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <button className="icon" aria-label="Close medal" onClick={close}>
          <X />
        </button>
        <Jewel badge={badge} locked={!date} />
        <h2>{badge[1]}</h2>
        <small>{rarity[badge[5]]}</small>
        <p>{badge[2]}</p>
        <strong>
          {date
            ? "Earned " +
              fmt(date, { month: "long", day: "numeric", year: "numeric" })
            : format(value || 0) + " / " + format(badge[4])}
        </strong>
      </div>
    </dialog>
  );
}
export function Friends({
  social,
  courses,
  start,
  running,
  viewer,
}: {
  social: ReturnType<typeof useFriends>;
  courses: string[];
  start: (c: number) => void;
  running: boolean;
  viewer: Viewer;
}) {
  const { state, act, refresh, error } = social;
  const [target, view] = useState(""),
    [course, select] = useState(0),
    [info, tell] = useState("");
  if (!state)
    return (
      <section className="card">
        <p>{error || "Loading friends…"}</p>
        <button className="text" onClick={refresh}>
          Refresh
        </button>
      </section>
    );
  const { friends, incoming, outgoing, me } = state;
  const p =
    target === me.handle ? me : friends.find((f) => f.handle === target);
  const board = [...friends, me]
    .filter((f) => f.weekly !== null)
    .sort((a, b) => b.weekly! - a.weekly! || a.handle.localeCompare(b.handle));
  function open(name: string) {
    view(name);
    tell("");
    window.scrollTo(0, 0);
  }
  async function update(action: string, params: object, message: string) {
    tell("");
    if (await act(action, params)) tell(message);
  }
  function block(handle: string) {
    if (
      confirm(
        "Block @" +
          handle +
          "? This removes your connection and prevents new friend requests.",
      )
    )
      void update("block", { handle }, "Account blocked.");
  }
  if (p) {
    const mine = p.handle === viewer.handle;
    return (
      <>
        <div className="actions">
          <button className="ghost" onClick={() => open("")}>
            All friends
          </button>
          {!mine && (
            <button className="text" onClick={() => block(p.handle)}>
              Block
            </button>
          )}
          {!mine && (
            <button
              className="text"
              onClick={async () => {
                if (
                  confirm(
                    "Remove @" +
                      p.handle +
                      "? You’ll both lose access to each other’s profile.",
                  )
                )
                  await update(
                    "remove",
                    { handle: p.handle },
                    "Friend removed.",
                  );
              }}
            >
              Remove friend
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div
          className="visitor"
          style={
            {
              "--highlight": palettes[p.appearance.theme],
              "--accent": palettes[p.appearance.theme],
            } as CSSProperties
          }
        >
          <section className="playerPanel">
            <div
              className="campusCover"
              style={{
                backgroundImage:
                  'url("' + photoURL(p.appearance, "banner", p.handle) + '")',
                backgroundPositionY: p.appearance.position + "%",
              }}
            />
            <div className="identity">
              <img alt="" src={photoURL(p.appearance, "avatar", p.handle)} />
              <div className="idName">
                <strong>@{p.handle}</strong>
                <small>{p.live ? "● Studying now" : "Friends only"}</small>
              </div>
              <b className="friendLevel">Level {p.level}</b>
            </div>
            <div className="visitorBio">
              {p.bio && <p>{p.bio}</p>}
              <div className="actions">
                <span>
                  <Medal size={18} />
                  {Object.keys(p.awards).length} medals
                </span>
                {p.weekly !== null && (
                  <span>
                    <Trophy size={18} />
                    {duration(p.weekly)} this week
                  </span>
                )}
              </div>
            </div>
          </section>
          <BadgeShelf awards={p.awards} friend />
        </div>
        {!mine && p.live && !running && (
          <section className="card">
            <h2>Study alongside @{p.handle}</h2>
            <p>Start your own timer. Your subject stays private.</p>
            <div className="actions">
              <select
                aria-label="Your course"
                value={course}
                onChange={(e) => select(+e.target.value)}
              >
                {courses.map((c, k) => (
                  <option key={c} value={k}>
                    {c}
                  </option>
                ))}
              </select>
              <button className="primary" onClick={() => start(course)}>
                <Play size={16} />
                Start studying
              </button>
            </div>
          </section>
        )}
      </>
    );
  }
  return (
    <>
      <section className="card formCard">
        <header>
          <h2>
            <UserPlus size={20} /> Add a friend
          </h2>
          <button className="text" onClick={() => open(me.handle)}>
            Preview my profile
          </button>
        </header>
        <form
          className="friendSearch"
          onSubmit={(e) => {
            e.preventDefault();
            const el = e.currentTarget;
            const handle = new FormData(el).get("handle");
            void update("request", { handle }, "Friend request sent.");
            el.reset();
          }}
        >
          <input
            name="handle"
            aria-label="Friend username"
            placeholder="@username"
            required
            maxLength={25}
            autoCapitalize="none"
            autoComplete="off"
          />
          <button className="primary">Send request</button>
        </form>
        <button
          className="text myHandle"
          onClick={() =>
            navigator.clipboard
              .writeText("@" + me.handle)
              .then(() => tell("Username copied."))
              .catch(() => tell("Share @" + me.handle))
          }
        >
          <Clipboard size={15} /> @{me.handle}
        </button>
        <p className="hint">
          Share your username with friends. Until you accept, they can only see
          your username.
        </p>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          info && <p role="status">{info}</p>
        )}
      </section>
      <div className="grid">
        <div className="stack">
          {(incoming.length > 0 || outgoing.length > 0) && (
            <section className="card">
              <h2>Requests</h2>
              {[...incoming, ...outgoing].map((handle) => (
                <div className="friendRow" key={handle}>
                  <strong>@{handle}</strong>
                  {incoming.includes(handle) ? (
                    <>
                      <button
                        className="primary"
                        onClick={() =>
                          update("accept", { handle }, "You’re now friends.")
                        }
                      >
                        Accept
                      </button>
                      <button
                        className="text"
                        onClick={() =>
                          update("decline", { handle }, "Request declined.")
                        }
                      >
                        Decline
                      </button>
                      <button className="text" onClick={() => block(handle)}>
                        Block
                      </button>
                    </>
                  ) : (
                    <>
                      <small>Sent</small>
                      <button
                        className="text"
                        onClick={() =>
                          update("cancel", { handle }, "Request cancelled.")
                        }
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              ))}
            </section>
          )}
          <section className="card">
            <header>
              <h2>
                <Users size={20} /> Friends · {friends.length}
              </h2>
              <button
                aria-label="Refresh friends"
                className="icon"
                onClick={refresh}
              >
                <RefreshCw size={17} />
              </button>
            </header>
            {!friends.length && (
              <p className="hint">
                Accepted friends will appear here. Tap a friend to see their
                profile and medals.
              </p>
            )}
            {[...friends]
              .sort((a, b) => Number(b.live) - Number(a.live))
              .map((f) => (
                <button
                  className="friendRow"
                  key={f.handle}
                  onClick={() => open(f.handle)}
                >
                  <img
                    alt=""
                    src={photoURL(f.appearance, "avatar", f.handle)}
                  />
                  <strong>
                    @{f.handle}
                    <small className={f.live ? "live" : ""}>
                      {f.live ? "● Studying now" : "Level " + f.level}
                    </small>
                  </strong>
                  <span>
                    <Medal size={17} />
                    {Object.keys(f.awards).length}
                  </span>
                </button>
              ))}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <header>
              <h2>
                <Trophy size={20} /> This week
              </h2>
            </header>
            <p className="hint">
              Friends who opted in. Each person earns up to 4 hours per day,
              resetting Monday in their time zone.
            </p>
            {board.map((f, i) => (
              <button
                key={f.handle}
                className="friendRow"
                onClick={() => open(f.handle)}
              >
                <b>#{i + 1}</b>
                <strong>
                  {f.handle === me.handle ? "You" : "@" + f.handle}
                </strong>
                <span>{duration(f.weekly!)}</span>
              </button>
            ))}
            {!board.length && (
              <small>Opt in below to get the board started.</small>
            )}
          </section>
          <section className="card">
            <header>
              <h2>
                <LockKeyhole size={19} /> Sharing
              </h2>
            </header>
            <form
              key={me.bio + me.share + me.ranked}
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                void update(
                  "settings",
                  {
                    bio: fields.get("bio"),
                    share: fields.has("share"),
                    ranked: fields.has("ranked"),
                  },
                  "Sharing preferences saved.",
                );
              }}
            >
              <label>
                Bio
                <textarea
                  name="bio"
                  rows={2}
                  maxLength={160}
                  defaultValue={me.bio}
                  placeholder="A little about you"
                />
              </label>
              <label className="checkline">
                <input type="checkbox" name="share" defaultChecked={me.share} />
                Show when my timer is running
              </label>
              <label className="checkline">
                <input
                  type="checkbox"
                  name="ranked"
                  defaultChecked={me.ranked}
                />
                Show my weekly total on friends’ boards
              </label>
              <small>
                Friends see your bio, photos, theme, level and earned medals.
                Your planner and locations stay private.
              </small>
              <button className="ghost">Save sharing settings</button>
            </form>
            {!!state.blocked?.length && (
              <details>
                <summary>Blocked accounts ({state.blocked.length})</summary>
                {state.blocked.map((handle) => (
                  <div className="friendRow" key={handle}>
                    <strong>@{handle}</strong>
                    <button
                      className="text"
                      onClick={() =>
                        update(
                          "unblock",
                          { handle },
                          "Unblocked. A new request is needed to become friends.",
                        )
                      }
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </details>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
