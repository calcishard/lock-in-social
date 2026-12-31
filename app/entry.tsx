"use client";
import { bindAccount } from "@/app/client";
import Planner from "@/app/planner";
import { Policies, Welcome } from "@/app/settings/welcome";
import { Logo } from "@/app/shell/logo";
import { useState } from "react";

export default function Entry({ initial }: { initial: string }) {
  const [handle, setHandle] = useState(initial),
    [message, say] = useState(""),
    [busy, sending] = useState(false);
  const [begin, start] = useState(false);
  if (handle) {
    bindAccount(handle);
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
