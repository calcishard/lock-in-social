import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const semester = sqliteTable("semester", {
  owner: text("owner").primaryKey(),
  revision: integer("revision").notNull(),
  payload: text("payload").notNull(),
});

export const socialSummary = sqliteTable("social_summary", {
  owner: text("owner").primaryKey(),
  revision: integer("revision").notNull(),
  payload: text("payload").notNull(),
});

export const privateState = sqliteTable("private_state", {
  id: text("id").primaryKey(),
  value: text("value").notNull(),
});

export const members = sqliteTable("members", {
  id: text("id").primaryKey(),
  handle: text("handle").notNull().unique(),
  bio: text("bio").notNull().default(""),
  share: integer("share").notNull().default(0),
  ranked: integer("ranked").notNull().default(0),
  live: integer("live").notNull().default(0),
  joined: integer("joined").notNull(),
});
export const edges = sqliteTable(
  "edges",
  {
    pair: text("pair").primaryKey(),
    a: text("a").notNull(),
    b: text("b").notNull(),
    sender: text("sender").notNull(),
    state: text("state").notNull(),
    changed: integer("changed").notNull(),
  },
  (t) => [
    index("edges_a_state").on(t.a, t.state),
    index("edges_b_state").on(t.b, t.state),
  ],
);

export const studyGroups = sqliteTable(
  "study_groups",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    host: text("host").notNull(),
    created: integer("created").notNull(),
  },
  (t) => [index("study_groups_host").on(t.host)],
);
export const groupSeats = sqliteTable(
  "group_seats",
  {
    team: text("team")
      .notNull()
      .references(() => studyGroups.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    status: text("status").notNull(),
    changed: integer("changed").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.team, t.handle] }),
    index("group_member").on(t.handle, t.status),
  ],
);

export const tableSessions = sqliteTable(
  "table_sessions",
  {
    handle: text("handle").primaryKey(),
    session: text("session").notNull(),
    room: text("room").notNull(),
    course: integer("course").notNull(),
    // Nullable only for legacy seats; recover them by explicit discard.
    semesterId: text("semester_id"),
    courseId: text("course_id"),
    day: text("day").notNull(),
    started: integer("started").notNull(),
    elapsed: integer("elapsed").notNull(),
    seen: integer("seen").notNull(),
    cheer: integer("cheer").notNull().default(0),
    shared: integer("shared").notNull().default(0),
  },
  (t) => [index("room_sessions").on(t.room, t.seen)],
);

export const companionDevices = sqliteTable(
  "companion_devices",
  {
    owner: text("owner").notNull(),
    device: text("device").notNull(),
    paired: integer("paired").notNull(),
    token: text("token"),
    expires: integer("expires"),
    semesterId: text("semester_id"),
  },
  (t) => [primaryKey({ columns: [t.owner, t.device] })],
);

export const accountDeletions = sqliteTable("account_deletions", {
  owner: text("owner").primaryKey(),
  handle: text("handle").notNull(),
  phase: text("phase").notNull(),
  photos: integer("photos").notNull(),
  requested: integer("requested").notNull(),
});

export const pushRegistrations = sqliteTable(
  "push_registrations",
  {
    endpoint: text("endpoint").primaryKey(),
    owner: text("owner").notNull(),
    subscription: text("subscription").notNull(),
    cleanupToken: text("cleanup_token").unique(),
  },
  (t) => [index("push_owner").on(t.owner)],
);

// A deletion may freeze the account while a private photo write is in flight.
export const photoWrites = sqliteTable(
  "photo_writes",
  {
    owner: text("owner").notNull(),
    operation: text("operation").notNull(),
    expires: integer("expires").notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.operation] })],
);

// One public-data snapshot shared by all students; refresh attempts are leased.
export const academicCalendars = sqliteTable("academic_calendars", {
  university: text("university").primaryKey(),
  generation: integer("generation").notNull(),
  revision: integer("revision").notNull(),
  payload: text("payload").notNull(),
  status: text("status").notNull(),
  attemptedAt: integer("attempted_at").notNull(),
  verifiedAt: integer("verified_at"),
});
