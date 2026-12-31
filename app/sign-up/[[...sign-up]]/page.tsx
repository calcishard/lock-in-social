import { SignUp } from "@clerk/nextjs";
import { authConfigured } from "@/app/server/auth";

export default function SignUpPage() {
  return (
    <main className="auth-page">
      <img
        src="/brand/Sakura/lock-in.svg"
        alt="Lock In!"
        width={88}
        height={88}
      />
      <h1>Join Lock In</h1>
      <p>Use your @mcmaster.ca email address to receive a verification code.</p>
      {authConfigured() ? (
        <SignUp
          path="/sign-up"
          routing="path"
          signInUrl="/sign-in"
          forceRedirectUrl="/"
        />
      ) : (
        <p>Authentication is not configured yet.</p>
      )}
    </main>
  );
}
