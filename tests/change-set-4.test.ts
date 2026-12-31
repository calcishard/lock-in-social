import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "@/db";
import { query } from "@/db/sql";
import { load, write, keep, secret } from "@/app/server/store";
import { semester } from "./semester";
import { bindAccount, deviceKey } from "@/app/client";

const dir = await mkdtemp(join(tmpdir(), "lock-in-lifecycle-"));
process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
await migrate(getDb(), { migrationsFolder: "./drizzle" });
after(async () => { getClient().close(); await rm(dir,{recursive:true,force:true}); });
async function account(id:string) {
  await query("INSERT INTO members(id,handle,joined) VALUES(?,?,?)",id,id,Date.now()).run();
  assert.ok(await write(await load(id),semester()));
  return load(id);
}

test("11 reset cannot displace backup or reset while a recoverable room seat exists", async () => {
  const old = await account("reset");
  await keep("semester-backup:reset",{revision:0,data:"prior"});
  await query("INSERT INTO table_sessions(handle,session,room,course,day,started,elapsed,seen) VALUES(?,?,?,?,?,?,?,?)","reset","old","f:reset",0,"2027-01-05",0,120000,1).run();
  const result=await write(old,semester(),undefined,{solo:undefined,newCourseIds:true});
  assert.equal(result,undefined);
  assert.deepEqual(await secret("semester-backup:reset"),{revision:0,data:"prior"});
  assert.equal((await load("reset")).data.semesterId,old.data.semesterId);
});

test("11 saved course code cannot be overwritten at an existing position", async () => {
  const old=await account("replace");
  const data=structuredClone(old.data);
  data.logs["2027-01-05-0"]={mins:60,reviewed:false,notes:"old"};
  assert.ok(await write(old,data));
  const saved=await load("replace");
  const replacement=structuredClone(saved.data);
  replacement.courses[0]="OTHER 300";
  await assert.rejects(write(saved,replacement), /course code/i);
  assert.equal((await load("replace")).data.courses[0],"CS 101");
});

test("11 stable seat columns exist and stale semester starts are rejected", async () => {
  const old = await account("race");
  const columns=(await query("PRAGMA table_info(table_sessions)").all<{name:string}>()).results.map(x=>x.name);
  assert.ok(columns.includes("semester_id"));
  assert.ok(columns.includes("course_id"));
  const { startRoomSeat, finishRoomSeat }=await import("@/app/server/room-lifecycle");
  assert.ok(await startRoomSeat(old,"race","f:race",0,Date.now()-120000));
  assert.equal(await write(await load("race"),semester(),undefined,{solo:undefined,newCourseIds:true}),undefined);
  const seat=await query("SELECT * FROM table_sessions WHERE handle=?","race").first<any>();
  const results=await Promise.all([finishRoomSeat("race",seat,Date.now()),finishRoomSeat("race",seat,Date.now())]);
  assert.equal(results.filter(Boolean).length,1);
  const saved=await load("race");
  assert.ok(Object.values(saved.data.logs).some(x=>x.mins>0));
  assert.ok(await write(saved,semester(),undefined,{solo:undefined,newCourseIds:true}));
  assert.equal(await startRoomSeat(saved,"race","f:race",0,Date.now()),false);
});

test("12 revoked token cannot commit an already prepared planner write", async () => {
  const old=await account("pairing");
  const { pairDevice, scanContext, revokeDevices }=await import("@/app/server/companion-devices");
  const device=crypto.randomUUID();
  await pairDevice("pairing",device);
  const context=await scanContext("pairing",device,old.data.semesterId!);
  assert.ok(context);
  await revokeDevices("pairing");
  assert.equal(await write(old,structuredClone(old.data),undefined,{solo:undefined,device:{id:device,token:context.token}}),undefined);
  assert.equal(await scanContext("pairing",device,old.data.semesterId!),null);
});

test("16 namespace is account-specific even for reused handles", () => {
  bindAccount("same","opaque-A");
  const a=deviceKey("pins");
  bindAccount("same","opaque-B");
  assert.notEqual(a,deviceKey("pins"));
});

test("16 deletion persists pending state through photo outage, blocks writes and retries", async () => {
  const old=await account("deleting");
  await keep("appearance:deleting",{avatar:"old.jpg"});
  const { deleteAccount, deletionState }=await import("@/app/server/account-deletion");
  const first=await deleteAccount("deleting","deleting",null);
  assert.equal(first.phase,"photos");
  assert.equal((await deletionState("deleting"))?.phase,"photos");
  assert.equal(await write(old,structuredClone(old.data)),undefined);
  const deleted:string[]=[];
  const fake={list:async()=>({objects:deleted.length?[]:[{key:"profile/deleting/old.jpg"}],truncated:false}),delete:async(keys:string[])=>{deleted.push(...keys);}};
  const done=await deleteAccount("deleting","deleting",fake);
  assert.equal(done.phase,"complete");
  assert.deepEqual(deleted,["profile/deleting/old.jpg"]);
  assert.equal(await query("SELECT id FROM members WHERE id=?","deleting").first(),null);
  assert.equal((await deleteAccount("deleting","deleting",fake)).phase,"complete");
});

test("16 per-account push registration and permanent endpoint rejection",async()=>{
  await account("push-a"); await account("push-b");
  const { registerPush, pushRegistered, removePush }=await import("@/app/server/push");
  const sub={endpoint:"https://fcm.googleapis.com/fcm/send/synthetic",keys:{p256dh:"test",auth:"test"}};
  await registerPush("push-a",sub);
  assert.equal(await pushRegistered("push-a",sub.endpoint),true);
  assert.equal(await pushRegistered("push-b",sub.endpoint),false);
  await registerPush("push-b",sub);
  assert.equal(await pushRegistered("push-a",sub.endpoint),false);
  await removePush("push-a",sub.endpoint);
  assert.equal(await pushRegistered("push-b",sub.endpoint),true);
});
