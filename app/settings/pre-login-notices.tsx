import Link from "next/link";
import release from "@/package.json";

export function PreLoginNotices() {
  return (
    <section className="notices" aria-label="Before signing in">
      <p>
        Independent student project; not affiliated with or endorsed by McMaster
        University. Verifying a McMaster mailbox does not establish enrolment.
      </p>
      <p>
        Lock In stores your planner and account preferences. Friends can see
        your profile and achievements; sharing study time and live status is
        optional.
      </p>
      <p>
        <Link href="/notices#privacy">Privacy</Link>
        {" · "}
        <Link href="/notices#terms">Terms</Link>
        {" · "}
        <Link href="/notices#support">Support</Link>
      </p>
      <small>Lock In {release.version}</small>
    </section>
  );
}
