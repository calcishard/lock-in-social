import { PrivateImage } from "@/app/profile/private-image";
import { api } from "@/app/client";
import { duration } from "@/app/dates";
import { palettes, photoURL } from "@/app/profile/appearance";
import { BadgeShelf } from "@/app/social/badge-shelf";
import type { Person, Viewer, useFriends } from "@/app/social/use-friends";
import {
  ChevronRight,
  Clipboard,
  LockKeyhole,
  Medal,
  Play,
  RefreshCw,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";

export function Friends({
  social,
  courses,
  start,
  openTable,
  running,
  viewer,
}: {
  social: ReturnType<typeof useFriends>;
  courses: string[];
  start: (c: number) => void;
  openTable: (id: string) => void;
  running: boolean;
  viewer: Viewer;
}) {
  const { state, act, refresh, error } = social;
  const [target, view] = useState(""),
    [course, select] = useState(0),
    [info, tell] = useState("");
  const [detail, setDetail] = useState<Person | null>(null);
  const selected = state?.friends.find((f) => f.handle === target);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    void api("/api/friends?handle=" + encodeURIComponent(selected.handle), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => (res.ok ? ((await res.json()) as Person) : null))
      .then((person) => {
        if (!controller.signal.aborted) setDetail(person);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetail(null);
      });
    return () => controller.abort();
  }, [selected]);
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
    target === me.handle
      ? me
      : selected && detail?.handle === target
        ? {
            ...detail,
            ...selected,
            weekly: selected.ranked ? detail.weekly : null,
          }
        : null;
  function open(name: string) {
    setDetail(null);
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
  if (selected && !p)
    return (
      <section className="card">
        <button className="ghost" onClick={() => open("")}>
          All friends
        </button>
        <p>Loading profile…</p>
        <button className="text" onClick={refresh}>
          Refresh
        </button>
      </section>
    );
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
              <PrivateImage
                width={96}
                height={96}
                alt=""
                src={photoURL(p.appearance, "avatar", p.handle)}
              />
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
        {!mine && p.table && !running && (
          <section className="card">
            <button className="primary" onClick={() => openTable(p.table!)}>
              Visit study table
            </button>
          </section>
        )}
        {!mine && !p.table && p.live && !running && (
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
      <div className="actions">
        {social.hasPrevious && (
          <button className="ghost" onClick={social.previous}>
            Previous page
          </button>
        )}
        {state.nextCursor && (
          <button className="ghost" onClick={social.next}>
            Next page
          </button>
        )}
      </div>
      <div className="peopleLayout">
        <div className="stack peopleTools">
          <section className="card formCard">
            <header>
              <h2>
                <UserPlus size={20} /> Add a friend
              </h2>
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
            <button
              className="text previewLink"
              onClick={() => open(me.handle)}
            >
              My profile
            </button>
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              info && <p role="status">{info}</p>
            )}
          </section>
          <details className="card shareFold">
            <summary>
              <LockKeyhole size={17} /> Profile & sharing
            </summary>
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
                Show weekly study time on my profile
              </label>
              <small>
                Only friends can view your profile. Group totals are optional in
                Settings.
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
          </details>
        </div>
        <div className="stack peopleList">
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
                  <PrivateImage
                    width={42}
                    height={42}
                    alt=""
                    src={photoURL(f.appearance, "avatar", f.handle)}
                  />
                  <strong>
                    @{f.handle}
                    <small className={f.live ? "live" : ""}>
                      {f.live ? "● Studying now" : null}
                    </small>
                  </strong>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              ))}
          </section>
        </div>
      </div>
    </>
  );
}
