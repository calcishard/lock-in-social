import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  accountPushStatus,
  bindSemester,
  deviceKey,
  localPins,
  prepareBrowserAccount,
  signOutCleanup,
} from "@/app/client";

test("16 shared browser transitions A → B, unregisters only A's endpoint and clears local pins and notifications", async () => {
  const dom = new JSDOM("", { url: "https://lock-in.example.invalid" });
  let subscription: PushSubscription | null = null,
    closed = 0,
    unregistered = "",
    current = "A";
  const notifications = [
    {
      close() {
        closed++;
      },
    },
  ];
  const originalFetch = globalThis.fetch;
  const globals = ["navigator", "localStorage", "sessionStorage"] as const;
  const descriptors = globals.map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key),
  );
  const navigator = {
    serviceWorker: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => subscription },
        getNotifications: async () => notifications,
        active: { postMessage: () => {} },
      }),
    },
  };
  Object.defineProperties(globalThis, {
    navigator: { value: navigator, configurable: true },
    localStorage: { value: dom.window.localStorage, configurable: true },
    sessionStorage: { value: dom.window.sessionStorage, configurable: true },
  });
  globalThis.fetch = async (_path, init) => {
    if (init?.method === "POST") {
      unregistered = new Headers(init.headers).get("x-lock-namespace") || "";
      return Response.json({ ok: true });
    }
    return Response.json({ namespace: current, registered: current === "A" });
  };
  try {
    await prepareBrowserAccount("same", "A");
    bindSemester("term1");
    const oldKey = deviceKey("pins");
    localStorage.setItem(
      oldKey,
      JSON.stringify({ lecture: { lat: 1, lon: 2 } }),
    );
    localStorage.setItem(deviceKey("access"), "A");
    sessionStorage.setItem(deviceKey("draft"), "A");
    let unsubscribed = false;
    subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/a",
      expirationTime: null,
      options: { userVisibleOnly: true, applicationServerKey: null },
      getKey: () => null,
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/a" }),
      unsubscribe: async () => {
        unsubscribed = true;
        subscription = null;
        return true;
      },
    };
    assert.equal(await accountPushStatus(subscription), true);
    bindSemester("term2");
    assert.deepEqual(
      localPins(),
      {},
      "reset to the same dates cannot reuse old pins",
    );
    await signOutCleanup();
    assert.ok(unsubscribed);
    assert.equal(unregistered, "A");
    assert.ok(closed > 0);
    assert.equal(localStorage.getItem(oldKey), null);
    assert.equal(sessionStorage.length, 0);
    current = "B";
    await prepareBrowserAccount("same", "B");
    bindSemester("term1");
    assert.notEqual(deviceKey("pins"), oldKey);
    assert.deepEqual(localPins(), {});
    assert.equal(subscription, null);
    assert.equal(
      await accountPushStatus({
        endpoint: "https://fcm.googleapis.com/fcm/send/a",
        expirationTime: null,
        options: { userVisibleOnly: true, applicationServerKey: null },
        getKey: () => null,
        toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/a" }),
        unsubscribe: async () => true,
      }),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
    globals.forEach((key, i) => {
      const d = descriptors[i];
      if (d) Object.defineProperty(globalThis, key, d);
      else Reflect.deleteProperty(globalThis, key);
    });
    dom.window.close();
  }
});
