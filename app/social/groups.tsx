import { PrivateImage } from "@/app/profile/private-image";
import { api } from "@/app/client";
import { add, duration, fmt } from "@/app/dates";
import { photoURL } from "@/app/profile/appearance";
import { type useFriends } from "@/app/social/use-friends";
import {
  Armchair,
  Check,
  ChevronLeft,
  ChevronRight,
  Mail,
  Plus,
  Settings2,
  Trophy,
  UserPlus,
  Users,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type Group = {
  id: string;
  title: string;
  host: string;
  status: "joined" | "invited";
  size: number;
};
type Row = {
  hidden?: boolean;
  handle: string;
  minutes: number[];
  total: number;
};
type Detail = Group & { people: Row[]; pending: string[]; start: string };
const consent =
  "Members can opt into group statistics in Settings. Shared time is capped at four hours a day for this week and last week.";
type Social = ReturnType<typeof useFriends>;
export default function Groups({
  social,
  table,
}: {
  social: Social;
  table: (id: string) => void;
}) {
  const [id, select] = useState(""),
    [previous, week] = useState(false),
    [list, setList] = useState<Group[] | null>(null),
    [detail, setDetail] = useState<Detail | null>(null);
  const [creating, create] = useState(false),
    [manage, settings] = useState(false),
    [busy, working] = useState(false),
    [error, fail] = useState(""),
    [note, say] = useState("");
  const serial = useRef(0);
  const self = social.state?.me.handle;
  const contacts = social.state
    ? [social.state.me, ...social.state.friends]
    : [];
  const read = useCallback(async () => {
    const ticket = ++serial.current;
    try {
      const r = await api(
        "/api/groups" +
          (id
            ? "?id=" +
              encodeURIComponent(id) +
              "&week=" +
              (previous ? "previous" : "current")
            : ""),
        { cache: "no-store" },
      );
      if (!r.ok)
        throw Error(
          r.status === 404
            ? "You no longer have access to this group."
            : "Couldn’t refresh groups.",
        );
      const data = (await r.json()) as Detail & { groups: Group[] };
      if (serial.current !== ticket) return;
      if (id) setDetail(data);
      else setList(data.groups);
    } catch (e) {
      if (serial.current === ticket) {
        fail((e as Error).message);
        setDetail(null);
      }
    }
  }, [id, previous]);
  useEffect(() => {
    const initial = setTimeout(() => void read(), 0);
    const retry = () => {
      if (!document.hidden) void read();
    };
    const invalidate = () => {
      serial.current++;
    };
    const poll = setInterval(retry, 15000);
    window.addEventListener("focus", retry);
    return () => {
      invalidate();
      clearTimeout(initial);
      clearInterval(poll);
      window.removeEventListener("focus", retry);
    };
  }, [read]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => say(""), 3500);
    return () => clearTimeout(t);
  }, [note]);
  function open(key: string, edit = false) {
    serial.current++;
    setDetail(null);
    setList(null);
    create(false);
    settings(edit);
    week(false);
    select(key);
    fail("");
    say("");
  }
  async function act(
    action: string,
    fields: Record<string, string> = {},
    message = "",
  ) {
    if (busy) return;
    working(true);
    fail("");
    say("");
    try {
      const res = await api("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, ...fields }),
      });
      const result = (await res.json()) as { id?: string; message?: string };
      if (!res.ok) throw Error(result.message || "Couldn’t save this change.");
      if (action === "create" && result.id) open(result.id, true);
      else if (action === "join") open(fields.id);
      else if (action === "leave" || action === "delete") open("");
      else await read();
      if (action === "join" || action === "decline") void social.refresh();
      say(message);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  const alerts = error ? (
    <div className="alert" role="alert">
      {error}
      <button
        className="text"
        onClick={() => {
          fail("");
          void read();
        }}
      >
        Refresh
      </button>
    </div>
  ) : note ? (
    <p className="teamNote" role="status">
      {note}
    </p>
  ) : null;
  function face(name: string) {
    const p = contacts.find((f) => f.handle === name);
    return p ? (
      <PrivateImage
        width={40}
        height={40}
        alt=""
        src={photoURL(p.appearance, "avatar", name)}
      />
    ) : (
      <span className="teamInitial">{name[0].toUpperCase()}</span>
    );
  }
  if (!id) {
    const mine = list?.filter((g) => g.status === "joined"),
      requests = list?.filter((g) => g.status === "invited");
    return (
      <div className="teams">
        {alerts}
        <section className="card">
          <header>
            <h2>
              <UsersRound size={20} /> My groups
            </h2>
            <button className="primary" onClick={() => create(!creating)}>
              {creating ? (
                "Cancel"
              ) : (
                <>
                  <Plus size={17} />
                  Create group
                </>
              )}
            </button>
          </header>
          {creating && (
            <form
              className="createGroup"
              onSubmit={(e) => {
                e.preventDefault();
                void act("create", {
                  title: String(new FormData(e.currentTarget).get("title")),
                });
              }}
            >
              <label>
                Group name
                <input
                  autoFocus
                  required
                  maxLength={48}
                  name="title"
                  placeholder="e.g. Library regulars"
                />
              </label>
              <small>{consent}</small>
              <button className="primary" disabled={busy}>
                Create and invite friends
              </button>
            </form>
          )}
          {!mine && !error && <p>Loading groups…</p>}
          {!creating && mine?.length === 0 && (
            <p className="hint">
              Create a group or join one below to compare study time.
            </p>
          )}
          {mine?.map((g) => (
            <button
              key={g.id}
              className="teamRow teamPick"
              onClick={() => open(g.id)}
            >
              <span className="groupIcon">
                <Users size={21} />
              </span>
              <strong>
                {g.title}
                <small>
                  {g.size} {g.size === 1 ? "member" : "members"} ·{" "}
                  {g.host === self ? "You host" : "Hosted by @" + g.host}
                </small>
              </strong>
              <ChevronRight size={18} />
            </button>
          ))}
        </section>
        {!!requests?.length && (
          <section className="card">
            <header>
              <h2>
                <Mail size={18} /> Invitations
              </h2>
            </header>
            {requests.map((g) => (
              <div className="teamRow" key={g.id}>
                {face(g.host)}
                <strong>
                  {g.title}
                  <small>
                    Invited by @{g.host} · {g.size} members
                  </small>
                </strong>
                <div className="teamActions">
                  <button
                    className="text"
                    disabled={busy}
                    onClick={() =>
                      act("decline", { id: g.id }, "Invitation declined.")
                    }
                  >
                    Decline
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => act("join", { id: g.id })}
                  >
                    Join
                  </button>
                </div>
              </div>
            ))}
            <small>{consent}</small>
          </section>
        )}
      </div>
    );
  }
  const back = (
    <button className="text teamBack" disabled={busy} onClick={() => open("")}>
      <ChevronLeft size={18} />
      All groups
    </button>
  );
  if (!detail || !self)
    return (
      <section className="card">
        {back}
        {alerts ||
          (social.error ? (
            <button className="text" onClick={social.refresh}>
              Refresh group members
            </button>
          ) : (
            <p>Loading group…</p>
          ))}
      </section>
    );
  const d = detail,
    host = d.host === self;
  const choices = social.state!.friends.filter(
    (f) =>
      !d.pending.includes(f.handle) &&
      !d.people.some((p) => p.handle === f.handle),
  );
  const totals = Array.from({ length: 7 }, (_, i) =>
    d.people.reduce((sum, p) => sum + p.minutes[i], 0),
  );
  const sum = totals.reduce((a, b) => a + b, 0),
    peak = Math.max(...totals, 1);
  return (
    <div className="teams">
      <section className="card teamHeading">
        {back}
        <header>
          <div>
            <h2>{d.title}</h2>
            <small>
              {d.people.length} {d.people.length === 1 ? "member" : "members"} ·{" "}
              {host ? "You host" : "Hosted by @" + d.host}
            </small>
          </div>
          <button className="primary" onClick={() => table(id)}>
            <Armchair size={17} />
            Study room
          </button>
          <button className="ghost" onClick={() => settings(!manage)}>
            {manage ? (
              <>
                <Check size={16} />
                Done
              </>
            ) : host ? (
              <>
                <UserPlus size={17} />
                Invite & manage
              </>
            ) : (
              <>
                <Settings2 size={16} />
                Manage
              </>
            )}
          </button>
        </header>
        {alerts}
        {manage && (
          <div className="teamManage">
            {host && (
              <>
                <h3>Invite friends</h3>
                <div className="actions">
                  {social.hasPrevious && (
                    <button className="ghost" onClick={social.previous}>
                      Previous page
                    </button>
                  )}
                  {social.state?.nextCursor && (
                    <button className="ghost" onClick={social.next}>
                      Next page
                    </button>
                  )}
                </div>
                {choices.map((f) => (
                  <div key={f.handle} className="teamRow">
                    {face(f.handle)}
                    <strong>@{f.handle}</strong>
                    <button
                      className="ghost"
                      disabled={busy}
                      onClick={() =>
                        act("invite", { handle: f.handle }, "Invitation sent.")
                      }
                    >
                      Invite
                    </button>
                  </div>
                ))}
                {!choices.length && (
                  <p className="hint">No more friends to invite.</p>
                )}
                {d.pending.map((handle) => (
                  <div className="teamRow" key={handle}>
                    {face(handle)}
                    <strong>
                      @{handle}
                      <small>Invite pending</small>
                    </strong>
                    <button
                      className="text"
                      disabled={busy}
                      onClick={() =>
                        act("cancel", { handle }, "Invitation cancelled.")
                      }
                    >
                      Cancel
                    </button>
                  </div>
                ))}
                {d.people.length > 1 && <h3>Members</h3>}
                {d.people
                  .filter((p) => p.handle !== self)
                  .map(({ handle }) => (
                    <div className="teamRow" key={handle}>
                      {face(handle)}
                      <strong>@{handle}</strong>
                      <button
                        className="text"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Remove @" + handle + " from " + d.title + "?",
                            )
                          )
                            void act("remove", { handle }, "Member removed.");
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
              </>
            )}
            <button
              className="text dangerLink"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    (host
                      ? "Delete this group for everyone"
                      : "Leave this group") +
                      "? Your personal study records will stay saved.",
                  )
                )
                  void act(
                    host ? "delete" : "leave",
                    {},
                    host ? "Group deleted." : "You left the group.",
                  );
              }}
            >
              {host ? "Delete group" : "Leave group"}
            </button>
          </div>
        )}
      </section>
      <div className="teamTabs" role="group" aria-label="Study week">
        {["This week", "Last week"].map((label, i) => (
          <button
            key={label}
            aria-pressed={previous === !!i}
            onClick={() => {
              if (previous !== !!i) {
                setDetail(null);
                week(!!i);
              }
            }}
          >
            {label}
          </button>
        ))}
        <small>
          {fmt(d.start)} – {fmt(add(d.start, 6))}
        </small>
      </div>
      <div className="grid equal teamGrid">
        <section className="card">
          <h2>
            <Trophy size={19} />
            Leaderboard
          </h2>
          {!d.people.some((p) => !p.hidden) && <p>No shared hours yet.</p>}
          {d.people.some((p) => p.handle === self && p.hidden) && (
            <p>
              Your hours are private. To join the ranking, turn on group totals
              in Settings.
            </p>
          )}
          {d.people
            .filter((p) => !p.hidden)
            .map((p) => (
              <div
                key={p.handle}
                className={
                  "teamRow ranking" + (p.handle === self ? " own" : "")
                }
              >
                <span className="place">
                  {d.people
                    .filter((x) => !x.hidden)
                    .findIndex((row) => row.total === p.total) + 1}
                </span>
                {face(p.handle)}
                <strong>{p.handle === self ? "You" : "@" + p.handle}</strong>
                <b>{duration(p.total)}</b>
              </div>
            ))}
        </section>
        <section className="card teamChart">
          <header>
            <h2>Group study time</h2>
            <strong>{duration(sum)}</strong>
          </header>
          <div className="dailyBars" aria-label="Daily group totals">
            {totals.map((minutes, i) => (
              <div
                key={i}
                title={fmt(add(d.start, i)) + " · " + duration(minutes)}
              >
                <div className="dayTrack">
                  <div
                    style={{
                      height: minutes
                        ? Math.max(2, (minutes / peak) * 100) + "%"
                        : "0%",
                    }}
                  >
                    <span>
                      {minutes
                        ? minutes < 60
                          ? minutes + "m"
                          : +(minutes / 60).toFixed(1) + "h"
                        : ""}
                    </span>
                  </div>
                </div>
                <small>{fmt(add(d.start, i), { weekday: "short" })}</small>
              </div>
            ))}
          </div>
          <small>
            Up to 4 hours per person per day. A new week starts Monday.
          </small>
        </section>
      </div>
    </div>
  );
}
