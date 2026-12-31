"use client";
import SignOut from "./sign-out";
import { useState, useEffect } from "react";
import { clearBrowserPush, clearLocalAccount } from "@/app/client";

export default function DeletionRecovery({
  complete,
  namespace,
  handle,
}: {
  complete: boolean;
  namespace: string;
  handle: string;
}) {
  const [done, setDone] = useState(complete),
    [busy, wait] = useState(false),
    [message, say] = useState("");
  useEffect(() => {
    clearLocalAccount(namespace, handle);
    void clearBrowserPush();
  }, [namespace, handle]);
  async function resume() {
    wait(true);
    say("");
    try {
      const r = await fetch("/api/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resumeDeletion" }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result?.message || "Try again later.");
      setDone(result.deleted === true);
      if (!result.deleted) say("Cleanup is still pending. Retry again later.");
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="login">
      <section className="card">
        <h1>{done ? "Lock In account deleted" : "Account deletion pending"}</h1>
        <p>
          {done
            ? "Your planner is no longer accessible. Your school sign-in identity remains separate."
            : "Your account is inactive. Photo cleanup can be retried safely; your planner cannot be reopened."}
        </p>
        {!done && (
          <button disabled={busy} onClick={() => void resume()}>
            {busy ? "Retrying…" : "Retry cleanup"}
          </button>
        )}
        <SignOut />
        <p role="status">{message}</p>
      </section>
    </main>
  );
}
