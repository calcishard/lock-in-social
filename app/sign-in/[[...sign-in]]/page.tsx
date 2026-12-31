import Image from "next/image";
import { SignIn } from "@clerk/nextjs";
import { PreLoginNotices } from "@/app/settings/pre-login-notices";
import { authConfigured } from "@/app/server/auth";

export default function SignInPage() {
  return (
    <main className="auth-page">
      <Image
        unoptimized
        width={88}
        height={88}
        src="/brand/Sakura/lock-in.svg"
        alt="Lock In!"
      />
      <h1>Lock In</h1>
      <p>
        Sign in with your McMaster email. A one-time code will verify your
        address.
      </p>
      <PreLoginNotices />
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
