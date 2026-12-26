import { bindAccount } from "./client";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import Home from "./page";
import { Logo } from "./logo";
import "./globals.css";
import "./profile.css";
import "./appearance.css";
import "./community.css";

function App() {
  const [handle, setHandle] = useState(""),
    [invite, setInvite] = useState(false),
    [action, setAction] = useState("register");
  const [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((v) => {
        if (v.handle) {
          bindAccount(v.handle);
          setHandle(v.handle);
        }
        setInvite(!!v.invite);
      })
      .catch(() => setError("Server unavailable. Please reload."))
      .finally(() => setBusy(false));
  }, []);
  if (handle) return <Home viewer={{ handle }} />;
  const create = action === "register";
  return (
    <main>
      <div className="login setup">
        <section className="card">
          <div className="loginCover">
            <Logo size={88} label="Lock In!" />
          </div>
          <div className="loginBody">
            <h1>{create ? "Create your profile" : "Welcome back"}</h1>
            <p>
              {create
                ? "Plan your term, collect medals and study with friends. Only accepted friends can see your profile."
                : "Sign in to your planner."}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const fields = Object.fromEntries(
                  new FormData(e.currentTarget),
                );
                setBusy(true);
                setError("");
                try {
                  const result = await fetch("/api/login", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...fields, action }),
                  });
                  const v = await result.json();
                  if (result.ok && v.handle) {
                    location.reload();
                    return;
                  }
                  setError(v.message || "Could not sign in.");
                } catch {
                  setError("Unable to reach the server.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Username
                <input
                  required
                  name="handle"
                  autoComplete="username"
                  pattern="[a-zA-Z0-9_]{3,24}"
                  maxLength={24}
                  placeholder="Your handle"
                />
              </label>
              {create && (
                <small>
                  3–24 letters, numbers or underscores. Friends add you by this
                  name.
                </small>
              )}
              <label>
                Password
                <input
                  name="password"
                  required
                  type="password"
                  minLength={12}
                  maxLength={200}
                  autoComplete={create ? "new-password" : "current-password"}
                  placeholder="At least 12 characters"
                />
              </label>
              {invite && create && (
                <label>
                  Invite code
                  <input required name="invite" type="password" />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button disabled={busy} className="primary">
                {busy ? "Connecting…" : create ? "Create account" : "Sign in"}
              </button>
              <button
                className="text"
                type="button"
                onClick={() => {
                  setAction(create ? "login" : "register");
                  setError("");
                }}
              >
                {create ? "Already registered? Sign in" : "Create an account"}
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
createRoot(document.getElementById("app")!).render(<App />);
