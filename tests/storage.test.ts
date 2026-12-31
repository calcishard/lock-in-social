import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("migrations and CAS isolate owners and prevent double credit", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("drizzle")
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      db.exec(readFileSync("drizzle/" + file, "utf8"));
    }
    db.prepare(
      "INSERT INTO semester(owner,revision,payload) VALUES(?,?,?)",
    ).run("a", 1, '{"solo":{"id":"test"}}');
    db.prepare(
      "INSERT INTO semester(owner,revision,payload) VALUES(?,?,?)",
    ).run("b", 1, "{}");
    const save = db.prepare(
      "UPDATE semester SET revision=revision+1,payload=? WHERE owner=? AND revision=?",
    );
    assert.equal(save.run('{"logs":{"x":60}}', "a", 1).changes, 1);
    assert.equal(save.run('{"logs":{"x":120}}', "a", 1).changes, 0);
    assert.deepEqual(
      {
        ...db
          .prepare("SELECT revision,payload FROM semester WHERE owner=?")
          .get("b"),
      },
      { revision: 1, payload: "{}" },
    );
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index'")
      .all()
      .map((i) => i.name);
    assert.ok(indexes.includes("edges_a_state"));
    assert.ok(indexes.includes("edges_b_state"));
    assert.ok(indexes.includes("study_groups_host"));
  } finally {
    db.close();
  }
});
