import { PrivateImage } from "@/app/profile/private-image";
import { fmt } from "@/app/dates";
import { type Data } from "@/app/model";
import type { Appearance } from "@/app/profile/appearance";
import { photoURL } from "@/app/profile/appearance";
import { Logo } from "@/app/shell/logo";
import { Button, CourseIcon, ds, safe } from "@/app/shell/ui";
import {
  Armchair,
  BookOpen,
  Brain,
  Calculator,
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumn,
  ExternalLink,
  FileText,
  GraduationCap,
  Hexagon,
  Import,
  Layers,
  LayoutDashboard,
  Medal,
  Menu,
  Monitor,
  Plus,
  RefreshCw,
  Settings2,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import React from "react";

const linkIcons = [BookOpen, Layers, FileText, Monitor];

const pages = {
  overview: ["Overview", LayoutDashboard],
  daily: ["Daily planner", CalendarDays],
  timetable: ["Timetable", CalendarRange],
  exams: ["Exam plan", GraduationCap],
  progress: ["Progress", ChartNoAxesColumn],
  grades: ["Grades", Calculator],
  practice: ["Practice", Brain],
  friends: ["Friends", Users],
  rooms: ["Study rooms", Armchair],
  groups: ["Groups", UsersRound],
  achievements: ["Achievements", Medal],
  imports: ["Import & sync", Import],
  settings: ["Settings", Settings2],
} as const;
type NamedPage = keyof typeof pages;
// Only a course uses a number, its zero-based index in the semester.
export type Page = NamedPage | number;
export type Navigate = (page: Page) => void;
const plannerPages: NamedPage[] = [
  "overview",
  "daily",
  "timetable",
  "exams",
  "progress",
  "grades",
  "practice",
];
const socialPages: NamedPage[] = ["friends", "rooms", "groups", "achievements"];
export function Navigation({
  page,
  go,
  profile,
  menu,
  setMenu,
  pendingFriends,
  pendingGroups,
  settings,
  create,
  handle,
  data,
  today,
  selectedWeek,
  children,
}: {
  page: Page;
  go: Navigate;
  profile: Appearance;
  menu: boolean;
  setMenu: (v: boolean) => void;
  pendingFriends: number;
  pendingGroups: number;
  settings: () => void;
  create: (kind: string) => void;
  handle: string;
  data: Data;
  today: string;
  selectedWeek: string;
  children?: React.ReactNode;
}) {
  const { courses, links } = data;
  const inSocial = typeof page === "string" && socialPages.includes(page);
  const pageName = typeof page === "number" ? courses[page] : pages[page][0];
  const count = (p: NamedPage) =>
    countFor(
      p === "friends" ? pendingFriends : p === "groups" ? pendingGroups : 0,
    );
  const countFor = (n: number) => (n > 0 ? <b className="count">{n}</b> : null);
  const labelFor = (p: NamedPage) => pages[p][0];
  const tab = (p: NamedPage) => (
    <button
      key={p}
      aria-current={page === p ? "page" : undefined}
      onClick={() => go(p)}
    >
      {labelFor(p)}
      {count(p)}
    </button>
  );
  const sectionNav = (title: string, items: NamedPage[]) => (
    <>
      <h3>{title}</h3>
      <nav aria-label={title}>
        {items.map((p) => {
          const I = pages[p][1];
          return (
            <Button
              key={p}
              kind={page === p ? "current" : ""}
              onClick={() => go(p)}
            >
              <I size={19} />
              {labelFor(p)}
              {count(p)}
            </Button>
          );
        })}
      </nav>
    </>
  );
  const mainNav = (
    <div className="mainBar">
      <Button
        kind="mobile icon"
        title="Open navigation"
        onClick={() => setMenu(true)}
      >
        <Menu size={23} />
      </Button>
      <button
        className="roundBrand"
        aria-label="Lock In home"
        onClick={() => go("overview")}
      >
        <Logo size={62} />
      </button>
      <nav className="sectionSwitch" aria-label="Sections">
        <button aria-pressed={!inSocial} onClick={() => go("overview")}>
          Planner
        </button>
        <button aria-pressed={inSocial} onClick={() => go("friends")}>
          Social{!inSocial && countFor(pendingFriends + pendingGroups)}
        </button>
      </nav>
      <nav aria-label="Main navigation" className="desktopNav">
        {(inSocial ? socialPages : plannerPages).map(tab)}
      </nav>
      <div className="quickActions">
        <Button kind="icon" title="Import & sync" onClick={() => go("imports")}>
          <RefreshCw size={19} />
        </Button>
        <Button kind="icon" title="Settings" onClick={() => go("settings")}>
          <Settings2 size={21} />
        </Button>
        <button
          onClick={() => setMenu(true)}
          className="userToggle"
          aria-expanded={menu}
          aria-label="All pages and quick links"
        >
          <PrivateImage
            width={40}
            height={40}
            alt=""
            src={photoURL(profile, "avatar")}
          />
        </button>
      </div>
    </div>
  );
  const courseNav = (
    <nav className="courseBar" aria-label="Course shortcuts">
      <button
        className="allCourses"
        onClick={() => go("overview")}
        aria-current={page === "overview" ? "page" : undefined}
      >
        <LayoutDashboard size={17} />
        Overview
      </button>
      {courses.map((c, k) => (
        <button
          key={c}
          className={"c" + k}
          aria-current={page === k ? "page" : undefined}
          onClick={() => go(k)}
        >
          <CourseIcon c={k} />
          {c}
        </button>
      ))}
    </nav>
  );
  const side = (
    <aside
      className={menu ? "open" : ""}
      inert={!menu}
      aria-label="Navigation drawer"
    >
      <div className="brand">
        <Logo size={46} />
        Lock In
        <Button
          kind="mobile icon"
          title="Close navigation"
          onClick={() => setMenu(false)}
        >
          <X />
        </Button>
      </div>
      {sectionNav("Planner", plannerPages)}
      {sectionNav("Social", socialPages)}
      {sectionNav("Tools", ["imports", "settings"])}
      <h3>Courses</h3>
      <nav className="courses">
        {courses.map((n, k) => (
          <Button
            key={n}
            kind={page === k ? "current" : ""}
            onClick={() => go(k)}
          >
            <CourseIcon c={k} />
            {n}
          </Button>
        ))}
      </nav>
      {!!Object.keys(links).length && <h3>Quick links</h3>}
      <nav className="links">
        {Object.entries(links).map(([n, url], k) => {
          const I = linkIcons[k % linkIcons.length];
          return (
            <a key={n} href={safe(url)} target="_blank" rel="noreferrer">
              <I size={18} />
              {n}
              <ExternalLink size={14} />
            </a>
          );
        })}
      </nav>
      <div className="profile">
        <PrivateImage
          width={40}
          height={40}
          alt=""
          src={photoURL(profile, "avatar")}
        />
        <div>
          <strong>@{handle}</strong>
          <small>{data.school || data.term}</small>
        </div>
        <Button kind="icon" title="Daily schedule" onClick={settings}>
          <Settings2 size={18} />
        </Button>
      </div>
    </aside>
  );
  return (
    <>
      {menu && (
        <button
          className="veil"
          aria-label="Close menu"
          onClick={() => setMenu(false)}
        />
      )}
      {side}
      <main>
        <a className="jumpContent" href="#work">
          Skip to content
        </a>
        <div className="content">
          {mainNav}
          {inSocial ? (
            <nav aria-label="Social pages" className="courseBar socialTabs">
              {socialPages.map(tab)}
            </nav>
          ) : (
            <div
              className={
                "pageMast" +
                (page === "overview" || typeof page === "number"
                  ? ""
                  : " standAlone")
              }
            >
              <div className="top">
                <h1>
                  <span className="pageMark">
                    <Hexagon size={30} />
                    <BookOpen size={14} />
                  </span>
                  {page === "overview" ? "Study profile" : pageName}
                </h1>
                <span className="today">
                  <CalendarDays size={17} />
                  {page === "timetable"
                    ? "Week of " +
                      fmt(selectedWeek, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : fmt(today, ds)}
                </span>
                {page !== "settings" && page !== "imports" && (
                  <Button
                    kind="primary"
                    onClick={() =>
                      create(page === "exams" ? "Midterm" : "Assignment")
                    }
                  >
                    <Plus size={19} />
                    Add item
                  </Button>
                )}
              </div>
              {(page === "overview" || typeof page === "number") && courseNav}
            </div>
          )}
          {children}{" "}
        </div>
      </main>
    </>
  );
}
