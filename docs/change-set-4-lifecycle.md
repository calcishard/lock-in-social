# Lifecycle migration (audit findings 11, 12, 16)

Apply Drizzle migrations 0004 and 0005 to a backed-up staging database before
deploying the website, then install the matching Companion build. Earlier
Companion builds lack scan authorization and cannot submit new batches.

- A reset and a table join are mutually exclusive at the database. A saved
  legacy table seat without immutable identities cannot be credited safely;
  explicitly discard its unsaved time. Archived courses retain the original
  course row and all recorded work.
- Pairing is not consent to automatic checks. Existing installations whose
  preference predates explicit consent must enable automatic checks again.
  Remote revocation is discovered on the next authorization check; it is not
  an instant remote command. Offline or signed-out browsers retain their
  pairing but cannot access portals through Companion until verified.
- Migrate existing unique push subscriptions and device pairings. Ambiguous
  subscriptions shared by multiple accounts require fresh opt-in. Old local
  handle-only keys cannot prove account/semester ownership; do not reuse
  their classroom pins. Push is best-effort and cannot invalidate a save.
- Account deletion freezes the account and revokes its devices as part of the
  database cleanup. The deletion page retries private photo cleanup. Upload
  leases protect concurrent profile writes; allow at least two minutes before
  retrying a request interrupted during an upload. Clerk identities and
  university accounts are not deleted. A minimal deletion tombstone remains
  to prevent automatic recreation under the same Clerk identity.
- For a customer support request, verify ownership through the normal
  operator process; do not remove a tombstone merely to restore access.
  Verify pending photo cleanup and provider identity deletion separately.
  The operator must establish a monitored privacy/support channel before
  making that promise publicly.
