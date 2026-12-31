import { SignIn } from "@clerk/nextjs";
import { authConfigured } from "@/app/server/auth";

export default function SignInPage() {
  return (
    <main className="auth-page">
      <img
        src="/brand/Sakura/lock-in.svg"
        alt="Lock In!"
        width={88}
        height={88}
      />
      <h1>Lock In</h1>
      <p>
        Sign in with your McMaster email. A one-time code will verify your
        address.
      </p>
      {authConfigured() ? (
        <SignIn
          path="/sign-in"
          routing="path"
          signUpUrl="/sign-up"
          forceRedirectUrl="/"
        />
      ) : (
        <p>
          Authentication is not configured yet. Contact the pilot administrator.
        </p>
      )}
    </main>
  );
}
