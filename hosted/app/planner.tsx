import { add, fmt, todayISO, weekStart } from "@/app/dates";
import { Assignments } from "@/app/planner/assignments";
import { CheckIn } from "@/app/planner/check-in";
import { ClassList } from "@/app/planner/classes";
import { Course } from "@/app/planner/course";
import { ExamPlan } from "@/app/planner/exam-plan";
import { Grades } from "@/app/planner/grades";
import { Practice } from "@/app/planner/practice";
import { Progress } from "@/app/planner/progress";
import { stats } from "@/app/planner/progress-math";
import { Schedule } from "@/app/planner/schedule";
import { indexPlanner } from "@/app/planner/selectors";
import { Running, seconds, type Active } from "@/app/planner/timer";
import { Timetable } from "@/app/planner/timetable";
import { Upcoming } from "@/app/planner/upcoming";
import { usePlannerDialogs } from "@/app/planner/use-dialogs";
import { usePlanner } from "@/app/planner/use-planner";
import { Wins } from "@/app/planner/wins";
import { Workload } from "@/app/planner/workload";
import { useAppearance } from "@/app/profile/profile-editor";
import { Profile } from "@/app/profile/study-profile";
import { Centre, useView } from "@/app/settings/preferences";
import { Privacy } from "@/app/settings/privacy";
import { Account, SettingsForm } from "@/app/settings/semester-form";
import { Logo } from "@/app/shell/logo";
import { listenForMenuSwipe } from "@/app/shell/menu-swipe";
import type { Navigate, Page } from "@/app/shell/navigation";
import { Navigation } from "@/app/shell/navigation";
import { Button, ds } from "@/app/shell/ui";
import { BadgeShelf } from "@/app/social/badge-shelf";
import { Friends } from "@/app/social/friends";
import Groups from "@/app/social/groups";
import { ReturnToTable, StudyRoom } from "@/app/social/rooms/rooms";
import { useStudyRoom } from "@/app/social/rooms/use-study-room";
import { useFriends, type Viewer } from "@/app/social/use-friends";
import { Importer } from "@/app/sync/importer";
import { Feeds } from "@/app/sync/subscriptions";
import { SyncBoard } from "@/app/sync/sync-board";
import { useCalendarRefresh } from "@/app/sync/use-calendar-refresh";
import { Check, ChevronLeft, ChevronRight, Medal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export default function Planner({ viewer }: { viewer: Viewer }) {
  const { data, state, save, flush, read, reload } = usePlanner();
  const { courses, zone, goal } = data;
  useView(viewer.handle);
  const storageKey = (name: string) => viewer.handle + ":" + name;
  const appearance = useAppearance();
  const [coverVisible, setCoverVisible] = useState(true);
  useEffect(() => {
    try {
      setCoverVisible(
        localStorage.getItem(storageKey("lockin_cover_visible")) !== "false",
      );
    } catch {}
  }, []);
  function toggleCover() {
    const visible = !coverVisible;
    setCoverVisible(visible);
    try {
      localStorage.setItem(storageKey("lockin_cover_visible"), String(visible));
    } catch {
      // The choice still survives page switches when storage is unavailable.
    }
  }
  const [auto, setAuto] = useState(false),
    [reward, cheer] = useState(0);
  const prior = useRef<number | null>(null);
  useEffect(() => {
    try {
      setAuto(localStorage.getItem(storageKey("auto-attend")) === "true");
    } catch {}
  }, []);
  const {
    exams,
    upcoming,
    classes: classesByDate,
  } = useMemo(() => indexPlanner(data.items), [data.items]);
  const classes = (d: string) => classesByDate.get(d) ?? [];
  const [today, setToday] = useState(""),
    [day, setDay] = useState(""),
    [page, setPage] = useState<Page>("overview"),
    [menu, setMenu] = useState(false),
    [timer, setTimer] = useState<Active | null>(null),
    [notice, say] = useState("");
  const {
    modal,
    show,
    open,
    create,
    replace,
    settings,
    review,
    session,
    updateLog,
    dialog,
  } = usePlannerDialogs({
    data,
    save,
    today,
    day,
    page,
    setMenu,
    appearance,
    upcoming,
    notice,
    say,
  });

  useCalendarRefresh(read, say);
  const { xp, streak } = useMemo(
    () => stats(data, today || todayISO(zone)),
    [data, today, zone],
  );
  useEffect(() => {
    if (state !== "ready") return;
    if (prior.current !== null && xp > prior.current) cheer(xp - prior.current);
    prior.current = xp;
  }, [state, xp]);
  useEffect(() => {
    if (!reward) return;
    const id = setTimeout(() => cheer(0), 2600);
    return () => clearTimeout(id);
  }, [reward]);
  useEffect(() => {
    if (!menu || modal) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [menu, modal]);
  useEffect(() => {
    if (!modal) return listenForMenuSwipe(menu, setMenu);
  }, [menu, modal, page]);
  useEffect(() => {
    if (!courses.length) return;
    const check = () => {
      const d = todayISO(zone);
      setToday(d);
      setDay((p) => p || d);
    };
    check();
    const it = setInterval(check, 30000);
    try {
      setTimer(
        JSON.parse(localStorage.getItem(storageKey("lockin_timer")) || "null"),
      );
    } catch {}
    return () => clearInterval(it);
  }, [zone, courses.length]);
  useEffect(() => {
    if (notice) {
      const timeout = setTimeout(() => say(""), 2800);
      return () => clearTimeout(timeout);
    }
  }, [notice]);
  const room = useStudyRoom(!!courses.length, page === "rooms", async () => {
    await read();
    await social.refresh();
  });
  const social = useFriends(
    state,
    !!timer?.start || !!room.mine?.running,
    viewer.handle,
  );
  if (!courses.length && state === "ready")
    return (
      <main>
        <div className="setup">
          <Logo size={76} />
          <small>Step 2 of 2</small>
          <h1>Plan your first week</h1>
          <p>
            Enter a term and at least one subject. Add calendar files later from
            Import & sync.
          </p>
          <SettingsForm data={data} save={save} />
          <Centre handle={viewer.handle} ready={true} setup />
          <Account viewer={viewer} />
        </div>
      </main>
    );
  if (
    (!today && state !== "offline") ||
    state === "loading" ||
    state === "offline"
  )
    return (
      <div className="loading">
        <Logo size={56} label="Lock In!" />
        {state === "offline" ? (
          <>
            Couldn’t load your semester.
            <Button kind="primary" onClick={read}>
              Try again
            </Button>
          </>
        ) : (
          "Loading your planner…"
        )}
      </div>
    );
  const selected = typeof page === "number" ? page : 0;
  const items = data.items;
  const go: Navigate = (p) => {
    setPage(p);
    setDay(
      (p === "timetable" || p === "daily") && today < data.start
        ? data.start
        : today,
    );
    setMenu(false);
    show("");
    window.scrollTo(0, 0);
  };
  function changeTimer(a: Active | null) {
    setTimer(a);
    try {
      localStorage.setItem(storageKey("lockin_timer"), JSON.stringify(a));
    } catch {}
  }
  function stop() {
    if (timer)
      session(timer.c, timer.day, Math.max(0, Math.round(seconds(timer) / 60)));
    changeTimer(null);
  }
  function start(c: number, d: string) {
    if (room.mine) {
      go("rooms");
      return;
    }
    if (!room.ready) {
      say("Checking your study timer…");
      void room.refresh();
      return;
    }
    if (timer) {
      say("Finish your current timer first.");
      return;
    }
    changeTimer({ day: d, c, start: Date.now(), elapsed: 0 });
  }
  const selectedWeek = weekStart(day);
  function datePicker(weekly = false) {
    return (
      <div className="picker">
        <Button
          title="Previous"
          kind="icon"
          onClick={() => setDay(add(day, weekly ? -7 : -1))}
        >
          <ChevronLeft />
        </Button>
        <label>
          {weekly
            ? fmt(selectedWeek) + " – " + fmt(add(selectedWeek, 6))
            : fmt(day, ds)}
          <input
            aria-label="Jump to date"
            type="date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </label>
        <Button
          title="Next"
          kind="icon"
          onClick={() => setDay(add(day, weekly ? 7 : 1))}
        >
          <ChevronRight />
        </Button>
        <Button kind="soft" onClick={() => setDay(today)}>
          Today
        </Button>
      </div>
    );
  }
  const scheduleProps = {
    data,
    timer,
    go,
    settings,
    stop,
    start,
    session,
    updateLog,
  };
  const classProps = { data, today, open, create };
  const examProps = { data, today, exams, create, open, review };
  const upcomingPanel = (
    <Upcoming
      upcoming={upcoming}
      courses={courses}
      today={today}
      open={open}
      expand={() => show("events")}
    />
  );
  const progressProps = { data, day, today, go, session };
  return (
    <>
      <Navigation
        page={page}
        go={go}
        profile={appearance.profile}
        menu={menu}
        setMenu={setMenu}
        pendingFriends={social.state?.incoming.length ?? 0}
        pendingGroups={social.state?.invites ?? 0}
        settings={settings}
        create={create}
        handle={viewer.handle}
        data={data}
        today={today}
        selectedWeek={selectedWeek}
      >
        {["error", "conflict"].includes(state) && (
          <div className="alert">
            {state === "error"
              ? "Changes haven’t saved yet."
              : "Another device updated this plan. Reload to discard local edits."}
            <Button kind="ghost" onClick={state === "error" ? flush : reload}>
              {state === "error" ? "Retry" : "Reload"}
            </Button>
          </div>
        )}

        <div id="work" tabIndex={-1} />
        {page === "overview" && !!data.conflicts?.length && (
          <div className="alert" role="status">
            {data.conflicts.length} date changes need review{" "}
            <button className="ghost" onClick={() => go("imports")}>
              Review dates
            </button>
          </div>
        )}
        <CheckIn
          data={data}
          read={read}
          auto={auto}
          ready={state === "ready" && !modal}
        />
        {page === "rooms" && (
          <StudyRoom
            room={room}
            social={social}
            courses={courses}
            appearance={appearance.profile}
            solo={!!timer}
            plannerReady={state === "ready"}
            groups={() => go("groups")}
          />
        )}
        {page === "groups" && (
          <Groups
            social={social}
            table={(id) => {
              room.choose("g:" + id);
              go("rooms");
            }}
          />
        )}
        {page === "friends" && (
          <Friends
            social={social}
            courses={courses}
            start={(c) => start(c, today)}
            openTable={(id) => {
              room.choose(id);
              go("rooms");
            }}
            running={!!timer || !!room.mine}
            viewer={viewer}
          />
        )}
        {page === "achievements" && (
          <BadgeShelf
            awards={social.state?.me.awards || {}}
            data={data}
            today={today}
            full
          />
        )}
        {page === "grades" && (
          <Grades
            data={data}
            open={open}
            create={(c) => create("Requirement", c)}
          />
        )}
        {page === "practice" && <Practice data={data} save={save} />}
        {page === "imports" && (
          <>
            <SyncBoard data={data} save={save} key={data.sync || "empty"} />
            <details className="card">
              <summary>Connect or refresh a calendar</summary>
              <Feeds read={read} />
            </details>
            <Importer data={data} save={save} />
          </>
        )}
        {page === "settings" && (
          <>
            <Centre
              handle={viewer.handle}
              go={go}
              refresh={social.refresh}
              ready={state === "ready" && !room.mine && !timer}
            />
            {(timer || room.mine) && (
              <p>
                Finish your current timer before exporting or deleting your
                account.
              </p>
            )}
            <section className="card">
              <header>
                <h2>Appearance</h2>
                <Button kind="ghost" onClick={() => show("appearance")}>
                  Edit profile
                </Button>
              </header>
              <p>{appearance.profile.theme} · Banner and profile picture</p>
            </section>
            <section className="card">
              <header>
                <h2>Study schedule</h2>
                <Button kind="ghost" onClick={settings}>
                  Edit times
                </Button>
              </header>
              <p>
                {data.customTimes
                  ? "Fixed start times"
                  : "Automatically scheduled around classes"}{" "}
                · {zone}
              </p>
            </section>
            <SettingsForm data={data} save={save} />
            <Account viewer={viewer} />
            <Privacy
              data={data}
              read={read}
              auto={auto}
              toggle={() => {
                localStorage.setItem(storageKey("auto-attend"), String(!auto));
                setAuto(!auto);
              }}
            />
          </>
        )}
        {page === "timetable" && (
          <>
            {datePicker(true)}
            <Timetable
              selectedWeek={selectedWeek}
              classes={classes}
              open={open}
              courses={courses}
              openImports={() => go("imports")}
              openDay={(date) => {
                setPage("daily");
                setDay(date);
              }}
            />
          </>
        )}
        {page === "overview" && (
          <>
            <Profile
              xp={xp}
              streak={streak}
              handle={viewer.handle}
              appearance={appearance.profile}
              cover={coverVisible}
              toggleCover={toggleCover}
              edit={() => show("appearance")}
              today={today}
              data={data}
              go={go}
            />
            <div className="grid">
              <Schedule {...scheduleProps} d={today} />
              {upcomingPanel}
            </div>
            {!items.length && (
              <section className="card pilot">
                <h2>Bring in your deadlines</h2>
                <p>
                  Preview a calendar file or add one assignment. Open Daily
                  planner to see how the work fits.
                </p>
                <div className="actions">
                  <button className="primary" onClick={() => go("imports")}>
                    Import &amp; sync
                  </button>
                  <button className="ghost" onClick={() => create()}>
                    Add assignment
                  </button>
                </div>
              </section>
            )}
            <Assignments {...examProps} go={go} replace={replace} d={today} />
            {classes(today).length > 0 && (
              <ClassList {...classProps} classes={classes(today)} />
            )}
            {!!Object.keys(social.state?.me.awards || {}).length && (
              <BadgeShelf
                awards={social.state!.me.awards}
                open={() => go("achievements")}
              />
            )}
          </>
        )}
        {page === "daily" && (
          <>
            {datePicker()}
            <Workload
              data={data}
              today={today}
              day={day}
              setDay={setDay}
              save={save}
              open={open}
            />
            <div className="grid">
              <div className="stack">
                <Schedule {...scheduleProps} d={day} detail />
                <ClassList {...classProps} classes={classes(day)} />
              </div>
              <div className="stack">
                <Assignments
                  {...examProps}
                  go={go}
                  replace={replace}
                  d={day}
                  always
                />
                {upcomingPanel}
              </div>
            </div>
          </>
        )}
        {page === "exams" && <ExamPlan replace={replace} {...examProps} />}
        {page === "progress" && (
          <>
            <Wins data={data} today={today} full />
            <Progress {...progressProps} picker={datePicker(true)} />
          </>
        )}
        {typeof page === "number" && courses[selected] && (
          <Course
            data={data}
            selected={selected}
            today={today}
            create={create}
            open={open}
          >
            <Progress key={selected} {...progressProps} selected={selected} />
          </Course>
        )}
      </Navigation>
      {timer && (
        <Running
          courses={courses}
          goal={goal}
          a={timer}
          stop={stop}
          toggle={() =>
            changeTimer(
              timer.start
                ? {
                    ...timer,
                    elapsed: timer.elapsed + Date.now() - timer.start,
                    start: 0,
                  }
                : { ...timer, start: Date.now() },
            )
          }
        />
      )}
      {!!room.mine && page !== "rooms" && !timer && (
        <ReturnToTable room={room} open={() => go("rooms")} />
      )}
      {dialog}
      {social.reward && (
        <button className="reward" onClick={() => go("achievements")}>
          <Medal size={20} />
          Unlocked · {social.reward}
        </button>
      )}
      {!social.reward && reward > 0 && (
        <div className="reward" role="status">
          <Check size={18} /> +{reward} XP
        </div>
      )}
      {notice && !modal && !reward && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
