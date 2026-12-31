import { redirect } from "next/navigation";
import { cache } from "react";
import { isMcMasterEmail } from "./university-email";

// Clerk verifies its signed session on each request. Short-lived eligibility
// caching avoids a management API call on every planner/presence poll.
// No email, credentials or access token is persisted by Lock In.
const verified = new Map<string, number>();
const ttl = 60_000;
export function authConfigured() {
  return !!(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.CLERK_SECRET_KEY
  );
}
export const getAuthUser = cache(async () => {
  if (!authConfigured()) return null;
  // Database-only jobs and credential-free tests must not initialize Clerk.
  const { auth, currentUser } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  if (!userId) return null;
  const now = Date.now();
  if ((verified.get(userId) || 0) > now) return { userId };
  const user = await currentUser();
  const email = user?.primaryEmailAddress;
  if (
    !user ||
    user.id !== userId ||
    email?.verification?.status !== "verified" ||
    !isMcMasterEmail(email.emailAddress)
  ) {
    verified.delete(userId);
    return null;
  }
  if (verified.size >= 1000) verified.clear();
  verified.set(userId, now + ttl);
  return { userId };
});
export async function requireAuthUser() {
  if (!authConfigured()) redirect("/sign-in");
  const { auth } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const user = await getAuthUser();
  if (!user) redirect("/access-denied");
  return user;
}
