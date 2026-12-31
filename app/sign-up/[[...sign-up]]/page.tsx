import Image from "next/image";
import { SignUp } from "@clerk/nextjs";
import { PreLoginNotices } from "@/app/settings/pre-login-notices";
import { authConfigured } from "@/app/server/auth";

export default function SignUpPage() {
  return (
    <main className="auth-page">
      <Image
        unoptimized
        width={88}
        height={88}
        src="/brand/Sakura/lock-in.svg"
        alt="Lock In!"
      />
      <h1>Join Lock In</h1>
      <p>Use your @mcmaster.ca email address to receive a verification code.</p>
      <PreLoginNotices />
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
