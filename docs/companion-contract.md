# Companion contract v2 (Change Set 2)
- Server owns semesterId (UUID, replaced on reset) and syncConfigVersion (increment on sync-scope changes, not study progress). Every report and approval includes both. Portal academic term is distinct from scheduling dates. Old extension writes must upgrade.
- Every source tracks the latest attempt, last usable scan, approved course scope and last confirmed timestamp separately. Failed scans don't authorize anything. Only usable sources can be approved; new source/course pairs require review. Zero-unit discovery is opt-in on the server.
- Planner IDs remain permanent. Provider IDs are scoped to source, semester, course, kind and stable portal identity; ambiguous legacy matches are not merged by title. Existing title-based exclusions remain honored.
- Reports are chunked into bounded, sequential batches with scanId, sequence, final marker and coverage metadata. Acknowledged batches are persisted; retries replay the same acknowledgment, and out-of-order submissions fail. Only the completed transport is processed as a report; transport completion is not evidence of complete portal coverage. Limits/failures must remain visible. Course discovery may exceed the active planner's 16-course limit; review must select at most 16.
- Existing JSON snapshots are migrated additively and protected by revision CAS. No relational schema change. Course/record selections, prior planner data and legacy exclusions are retained. No DOM adapter changes in this set.

## Wire format and recovery

Paired config requests carry the device ID and return `protocol: 2`,
`semesterId`, `syncConfigVersion`, and the resolved `portalTerm` /
`portalStart`. Send one source per sync request:

```json
{
  "action": "sync",
  "protocol": 2,
  "device": "<paired UUID>",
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
    "coverage": {"complete": false, "reasons": ["roster not verified"], "rows": 0, "courses": 0}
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

Deploy the protocol-2 website and Companion 0.2.0 together. An older
extension may still pair, but its write requests receive an upgrade error.
No live portal freshness, release semantics, or DOM-selector changes are
included in this change set.
