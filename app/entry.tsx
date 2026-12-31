"use client";
import { browserAccountChanged, prepareBrowserAccount } from "@/app/client";
import Planner from "@/app/planner";
import { Policies, Welcome } from "@/app/settings/welcome";
import { Logo } from "@/app/shell/logo";
import { useEffect, useState } from "react";

export default function Entry({
  initial,
  namespace,
}: {
  initial: string;
  namespace: string;
}) {
  const [handle, setHandle] = useState(initial),
    [message, say] = useState(""),
    [busy, sending] = useState(false);
  const [begin, start] = useState(false);
  const [readyFor, setReadyFor] = useState("");
  const accountKey = namespace + ":" + handle;
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const listener = (event: StorageEvent) => {
      if (browserAccountChanged(event, namespace)) setChanged(true);
    };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  }, [namespace]);
  useEffect(() => {
    let live = true;
    setReadyFor("");
    void prepareBrowserAccount(handle, namespace).finally(() => {
      if (live) setReadyFor(accountKey);
    });
    return () => {
      live = false;
    };
  }, [handle, namespace, accountKey]);
  if (changed)
    return (
      <main>
        <p role="status">Account changed in another tab. Reload to continue.</p>
        <button onClick={() => location.reload()}>Reload</button>
      </main>
    );
  if (readyFor !== accountKey)
    return (
      <main>
        <p role="status">Opening your account…</p>
      </main>
    );
  if (handle) {
    return <Planner viewer={{ handle }} />;
  }
  if (!begin) return <Welcome proceed={() => start(true)} />;
  return (
    <main>
      <div className="login setup">
        <section className="card">
          <div className="loginCover">
            <Logo size={84} label="Lock In!" />
          </div>
          <div className="loginBody">
            <small>Step 1 of 2</small>
            <h1>Choose your username</h1>
            <p>
              Friends can add you by name. Only people you accept can see your
              profile and medals.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const value = String(form.get("username"))
                  .trim()
                  .toLowerCase()
                  .replace(/^@/, "");
                sending(true);
                say("");
                try {
                  const r = await fetch("/api/join", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      handle: value,
                    }),
                  });
                  const data = (await r.json()) as {
                    handle?: string;
                    message?: string;
                  };
                  if (r.ok && data.handle) setHandle(data.handle);
                  else
                    say(
                      data.message ||
                        "Couldn’t save your profile. Please try again.",
                    );
                } catch {
                  say("Couldn’t connect. Please try again.");
                } finally {
                  sending(false);
                }
              }}
            >
              <label>
                Username
                <input
                  type="text"
                  name="username"
                  placeholder="@username"
                  autoComplete="off"
                  autoCapitalize="none"
                  required
                  minLength={3}
                  maxLength={25}
                  pattern="@?[a-zA-Z0-9_]{3,24}"
                />
              </label>
              <small>3–24 letters, numbers or underscores</small>

              <div className="pilot">
                <Policies />
              </div>
              {message && <p role="alert">{message}</p>}
              <button className="primary" disabled={busy}>
                {busy ? "Creating profile…" : "Continue"}
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
