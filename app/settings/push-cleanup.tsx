"use client";
import { retryPushCleanup } from "@/app/client";
import { useEffect } from "react";

// A signed-out tab can still revoke an opaque registration capability.
export function watchPushCleanup() {
  const retry = () => {
    void retryPushCleanup();
  };
  retry();
  window.addEventListener("online", retry);
  window.addEventListener("focus", retry);
  return () => {
    window.removeEventListener("online", retry);
    window.removeEventListener("focus", retry);
  };
}
export function PushCleanup() {
  useEffect(watchPushCleanup, []);
  return null;
}
