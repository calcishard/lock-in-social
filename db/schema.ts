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
    day: text("day").notNull(),
    started: integer("started").notNull(),
    elapsed: integer("elapsed").notNull(),
    seen: integer("seen").notNull(),
    cheer: integer("cheer").notNull().default(0),
    shared: integer("shared").notNull().default(0),
  },
  (t) => [index("room_sessions").on(t.room, t.seen)],
);
