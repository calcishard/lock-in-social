import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { watchPushCleanup } from "@/app/settings/push-cleanup";
import {
  accountPushStatus,
  bindAccount,
  retryPushCleanup,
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

test("16 failed push unregister survives local erasure and retries under a different account", async () => {
  const dom = new JSDOM("", { url: "https://lock-in.example.invalid" });
  const names = [
    "window",
    "navigator",
    "localStorage",
    "sessionStorage",
  ] as const;
  const descriptors = names.map((k) =>
    Object.getOwnPropertyDescriptor(globalThis, k),
  );
  const oldFetch = globalThis.fetch;
  const token = "9f05c9ac-c542-4bdf-a0a6-e3f815b514da";
  let online = true,
    current = "old",
    sub: PushSubscription | null = null,
    revoked = "";
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: dom.window },
    navigator: {
      configurable: true,
      value: {
        serviceWorker: {
          getRegistration: async () => ({
            pushManager: { getSubscription: async () => sub },
            getNotifications: async () => [],
          }),
        },
      },
    },
    localStorage: { configurable: true, value: dom.window.localStorage },
    sessionStorage: { configurable: true, value: dom.window.sessionStorage },
  });
  globalThis.fetch = async (_url, init) => {
    if (!online) throw Error("offline");
    if (init?.method === "POST") {
      revoked = JSON.parse(String(init.body)).cleanupToken || "wrong";
      return Response.json({ ok: true });
    }
    return Response.json({
      namespace: current,
      registered: true,
      cleanupToken: token,
    });
  };
  try {
    await prepareBrowserAccount("old-handle", "old");
    sub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/cleanup",
      unsubscribe: async () => {
        sub = null;
        return true;
      },
    } as PushSubscription;
    assert.equal(await accountPushStatus(sub), true);
    online = false;
    await signOutCleanup();
    assert.equal(localStorage.getItem("lockin:old:push-registration"), null);
    assert.ok(localStorage.getItem("lockin:push-cleanup:" + token));
    current = "signed-out";
    bindAccount("", "");
    const stop = watchPushCleanup();
    try {
      assert.equal(await retryPushCleanup(), false);
      online = true;
      dom.window.dispatchEvent(new dom.window.Event("online"));
      assert.equal(await retryPushCleanup(), true);
      assert.equal(localStorage.getItem("lockin:push-cleanup:" + token), null);
    } finally {
      stop();
    }
    current = "new";
    await prepareBrowserAccount("new-handle", "new");
    assert.equal(revoked, token);
    assert.equal(localStorage.getItem("lockin:push-cleanup:" + token), null);
  } finally {
    globalThis.fetch = oldFetch;
    names.forEach((key, i) => {
      const d = descriptors[i];
      if (d) Object.defineProperty(globalThis, key, d);
      else Reflect.deleteProperty(globalThis, key);
    });
    dom.window.close();
  }
});
