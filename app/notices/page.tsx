import Link from "next/link";
import { Policies } from "@/app/settings/welcome";

export default function NoticesPage() {
  const address = process.env.LOCK_IN_SUPPORT_EMAIL?.trim();
  const support =
    address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : null;
  return (
    <main className="auth-page">
      <h1>Lock In: privacy &amp; terms</h1>
      <p>
        An independent project, not affiliated with or endorsed by McMaster
        University. A verified mailbox does not establish enrolment.
      </p>
      <Policies expanded />
      <section id="support">
        <h2>Support</h2>
        <p>
          Use Feedback in Settings for a privacy, safety or technical concern.
          If you cannot sign in,{" "}
          {support ? (
            <>
              email <a href={"mailto:" + support}>{support}</a>.
            </>
          ) : (
            "contact the person who invited you to the pilot."
          )}{" "}
          Never include university passwords or assessment answers.
        </p>
      </section>
      <p>
        <Link href="/sign-in">Sign in</Link>
        {" · "}
        <Link href="/sign-up">Create account</Link>
      </p>
    </main>
  );
}
