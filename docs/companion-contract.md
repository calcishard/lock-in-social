# Companion contract: protocol 2, contract 2.1, Companion 0.3.0

- Server owns semesterId (UUID, replaced on reset) and syncConfigVersion (increment on sync-scope changes, not study progress). Every report and approval includes both. Portal academic term is distinct from scheduling dates. Old extension writes must upgrade.
- Every source tracks the latest attempt, last usable scan, approved course scope and last confirmed timestamp separately. Failed scans don't authorize anything. Only usable sources can be approved; new source/course pairs require review. Zero-unit discovery is opt-in on the server.
- Planner IDs remain permanent. Provider IDs are scoped to source, semester, course, kind and stable portal identity; ambiguous legacy matches are not merged by title. Existing title-based exclusions remain honored.
- Reports are chunked into bounded, sequential batches with scanId, sequence, final marker and coverage metadata. Acknowledged batches are persisted; retries replay the same acknowledgment, and out-of-order submissions fail. Only the completed transport is processed as a report; transport completion is not evidence of complete portal coverage. Limits/failures must remain visible. Course discovery may exceed the active planner's 16-course limit; review must select at most 16.
- Existing JSON snapshots are migrated additively and protected by revision CAS. The companion data itself remains in the JSON snapshot. Course/record selections, prior planner data and legacy exclusions are retained.

## Wire format and recovery

Paired config and authorization requests carry the device ID, `contract=2.1`, and `origin` (the packaged HTTPS origin). Responses include the same contract, origin and `protocol: 2`, an expiring server-issued `scanToken`,
`semesterId`, `syncConfigVersion`, and the resolved `portalTerm` /
`portalStart`. Send one source per sync request:

```json
{
  "action": "sync",
  "protocol": 2,
  "device": "<paired UUID>",
  "contract": "2.1",
  "origin": "https://lock-in-social.vercel.app",
  "scanToken": "<current authorization token>",
  "batch": {
    "semesterId": "<server UUID>",
    "syncConfigVersion": 1,
    "scanId": "<scan UUID>",
    "sequence": 0,
    "final": true,
    "source": "Avenue",
    "outcome": "partial",
    "items": [],
    "courses": [],
    "coverage": {
      "complete": false,
      "reasons": ["roster not verified"],
      "rows": 0,
      "courses": 0
    }
  }
}
```

The acknowledgement contains the same scan ID, sequence and final flag.
Each batch is at most 400 rows and 450,000 encoded bytes. Total scan counts
are checked before final processing. The scan buffer and acknowledgements
are stored atomically under the same revision guard as the planner; the
website and paired config get status summaries, not the staging buffer.
A lost acknowledgement is retried with the identical envelope. Use the
website's **Discard incomplete scan** control only if the browser cannot
resume; it drops that scan's temporary rows, not existing planner items.
The 1.9 MB planner and 16-course limits remain explicit. A partial scan
rotates navigation priority on a later alarm; coverage is not a claim that
an already-open portal document is fresh.

Approval carries the current scope, draft ID, selected sources, omitted
courses and provider keys, and explicitly selected zero-unit courses.
Failed sources never gain approval scope. Existing installations migrate
on load under a revision CAS; known legacy source/course associations are
retained, and a unique legacy identity is backfilled on re-observation
without replacing the permanent planner ID. Unresolved title-only matches
and broad legacy exclusions are conservative; they do not bypass review or
restore deleted material.

Deploy the protocol-2 / contract-2.1 website and Companion 0.3.0 together.
Set the website's `LOCK_IN_ORIGIN` to its canonical HTTPS origin and package
with the same value. Pairing, config/authorization and sync reject missing
or mismatched contracts/origins with HTTP 426 before portal navigation.
The extension verifies the server's returned contract before scanning.
Renew authorization as instructed by the server; a scan token is bound to
the paired device and semester, and is required on every sync upload.
Revocation stops navigation, clears local pairing and owned tabs, and
cancels alarms. Network failures retain a recovery alarm only if automatic
sync was enabled. Unverified open tabs are not allowed to amend the planner.
The package includes the shared contract, and build metadata records the
contract and release origin, but a live pairing smoke test on the deployed origin is still required.

Cross-source course exclusions are global: explicitly selecting a previously
excluded course in a usable source preview restores it to the planner's
sync scope. Archived courses cannot be restored through Companion; a failed or
unusable scan cannot approve a course. Zero-unit courses are unchecked by
default.
