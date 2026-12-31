import assert from "node:assert/strict";
import test from "node:test";
const S = "https://lock-in.example.invalid";
test("12 pairing requires consent; revoked device stops before portals and clears only extension state", async () => {
  const storage: Record<string, unknown> = {};
  const tabs = new Map<
    number,
    { id: number; url: string; status: string; active: boolean }
  >([
    [1, { id: 1, url: S, status: "complete", active: true }],
    [
      2,
      {
        id: 2,
        url: "https://avenue.cllmcmaster.ca/d2l/home",
        status: "complete",
        active: true,
      },
    ],
  ]);
  let next = 3,
    alarm = false,
    status = 200,
    visits = 0,
    revokeOnVisit = false;
  type Reply = {
    running?: boolean;
    ok?: boolean;
    handle?: string;
    results?: unknown;
    pairingStatus?: string;
  };
  type Events = {
    message: (
      value: { type: string } & Record<string, unknown>,
      sender: { id: string },
      resolve: (reply: Reply) => void,
    ) => void;
    alarm: (value: { name: string }) => void;
    startup: () => void;
    installed: () => void;
  };
  const events = {} as Events;
  const event = <K extends keyof Events>(name: K) => ({
    addListener: (cb: Events[K]) => (events[name] = cb),
  });
  const cfg = {
    handle: "fixture",
    protocol: 2,
    contract: "2.1",
    origin: S,
    semesterId: "term",
    syncConfigVersion: 1,
    courses: ["CS 101"],
    start: "2027-01-01",
    finish: "2027-04-30",
    scanToken: "token",
  };
  const chrome = {
    runtime: {
      id: "fixture",
      onMessage: event("message"),
      onStartup: event("startup"),
      onInstalled: event("installed"),
    },
    action: { setIcon: async () => {} },
    storage: {
      local: {
        get: async () => structuredClone(storage),
        set: async (v: Record<string, unknown>) =>
          Object.assign(storage, structuredClone(v)),
        remove: async (keys: string[]) => {
          for (const k of keys) delete storage[k];
        },
      },
    },
    alarms: {
      get: async () => (alarm ? { periodInMinutes: 30 } : undefined),
      create: async () => {
        alarm = true;
      },
      clear: async () => {
        alarm = false;
      },
      onAlarm: event("alarm"),
    },
    tabs: {
      query: async () => [...tabs.values()],
      get: async (id: number) => tabs.get(id),
      create: async ({ url, active }: { url: string; active: boolean }) => {
        if (!url.startsWith(S)) {
          visits++;
          if (revokeOnVisit) status = 403;
        }
        const t = { id: next++, url, status: "complete", active };
        tabs.set(t.id, t);
        return t;
      },
      remove: async (id: number) => {
        tabs.delete(id);
      },
    },
    scripting: {
      executeScript: async ({ args }: { args: [string, ...unknown[]] }) => {
        const [action, raw] = args;
        const start = raw as { source?: string; scanId?: string } | undefined;
        if (action === "appearance")
          return [{ result: { ok: true, payload: { theme: "Sakura" } } }];
        if (action === "pair")
          return [{ result: { ok: true, status: 200, payload: cfg } }];
        return [
          {
            result:
              status === 200
                ? {
                    ok: true,
                    status: 200,
                    payload: {
                      ...cfg,
                      ...(start?.source && start.scanId
                        ? { scanGeneration: 1 }
                        : {}),
                    },
                  }
                : {
                    ok: false,
                    status,
                    payload:
                      status === 403
                        ? {
                            code: "PAIRING_REVOKED",
                            message: "Pairing revoked.",
                          }
                        : null,
                  },
          },
        ];
      },
    },
  };
  Object.defineProperty(globalThis, "chrome", {
    value: chrome,
    configurable: true,
  });
  try {
    await import("../extension/worker.js");
    const msg = (type: string, extra: Record<string, unknown> = {}) =>
      new Promise<Reply>((resolve) =>
        events.message({ type, ...extra }, { id: "fixture" }, resolve),
      );
    const idle = async () => {
      for (let i = 0; i < 100; i++) {
        if (!(await msg("state")).running) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw Error("worker did not settle");
    };
    assert.equal((await msg("pair")).ok, true);
    assert.equal(alarm, false, "pairing alone must not opt in");
    await msg("settings", { automatic: true, follow: true });
    assert.equal(alarm, true);
    storage.results = [{ source: "Avenue", detail: "PRIVATE COURSE CODE" }];
    status = 0;
    alarm = false; // Chrome may drop the alarm on restart.
    events.startup();
    for (let i = 0; i < 100 && !alarm; i++)
      await new Promise((r) => setTimeout(r, 10));
    assert.equal(alarm, true, "offline startup must retain a recovery alarm");
    assert.equal(visits, 0);
    events.alarm({ name: "lock-in-companion" });
    await idle();
    assert.equal(storage.handle, "fixture", "offline must not erase pairing");
    const offline = await msg("state", { verify: "force" });
    assert.equal(offline.pairingStatus, "offline");
    assert.equal(offline.handle, undefined);
    assert.equal(offline.results, undefined);
    assert.equal(visits, 0);
    status = 401;
    events.alarm({ name: "lock-in-companion" });
    await idle();
    assert.equal(storage.handle, "fixture");
    const signedOut = await msg("state", { verify: "force" });
    assert.equal(signedOut.pairingStatus, "signed_out");
    assert.equal(signedOut.handle, undefined);
    assert.equal(signedOut.results, undefined);
    assert.equal(visits, 0);
    status = 200;
    const verified = await msg("state", { verify: "force" });
    assert.equal(verified.handle, "fixture");
    assert.ok(verified.results);
    status = 426;
    assert.equal(
      (await msg("state", { verify: "force" })).pairingStatus,
      "incompatible",
    );
    assert.equal(visits, 0);
    status = 403;
    events.alarm({ name: "lock-in-companion" });
    await idle();
    assert.equal(storage.handle, undefined);
    assert.equal(storage.device, undefined);
    assert.equal(alarm, false);
    assert.equal(visits, 0);
    assert.ok(tabs.has(2), "student tab stays open");
    status = 200;
    assert.equal((await msg("pair")).ok, true);
    await msg("settings", { automatic: true, follow: true });
    revokeOnVisit = true;
    events.alarm({ name: "lock-in-companion" });
    await idle();
    assert.equal(
      visits,
      1,
      "revocation during first source prevents later portal visits",
    );
    assert.equal(storage.handle, undefined);
    assert.equal(alarm, false);
    assert.deepEqual([...tabs.keys()], [1, 2], "only student tabs remain");
    assert.equal(storage.pendingBatches, undefined);
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});
