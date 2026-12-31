import { SignOutButton } from "@clerk/nextjs";
import { authConfigured } from "@/app/server/auth";
export default function AccessDenied() {
  return (
    <main className="auth-page">
      <h1>McMaster email required</h1>
      <p>
        Lock In currently accepts accounts with a verified @mcmaster.ca primary
        email.
      </p>
      {authConfigured() && (
        <SignOutButton redirectUrl="/sign-in">
          <button className="primary">Sign out</button>
        </SignOutButton>
      )}
    </main>
  );
}
