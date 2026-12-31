"use client";
import { useClerk } from "@clerk/nextjs";
import { signOutCleanup } from "@/app/client";
import { useState } from "react";

export default function SignOut({
  className = "text",
}: {
  className?: string;
}) {
  const { signOut } = useClerk();
  const [busy, setBusy] = useState(false),
    [message, say] = useState("");
  return (
    <>
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          say("");
          try {
            await signOutCleanup();
            await signOut({ redirectUrl: "/sign-in" });
          } catch {
            say("Could not finish signing out. Retry.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
      {message && <small role="alert">{message}</small>}
    </>
  );
}
