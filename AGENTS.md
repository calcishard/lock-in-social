# Lock In — Engineering and Agent Protocol

## 1. Scope and authority

This policy applies to all work in this repository, including maintenance,
features, audits, refactors, migrations, integration, and releases. Read it
before planning or changing anything. Read applicable nested instructions and
follow their additional restrictions. A narrower instruction may restrict work
further; it must not silently weaken the safeguards here.

Correctness, stability, data integrity, security, and maintainability take
precedence over speed or the number of changes made. Keep user-facing behavior
and approved architectural contracts intact unless the maintainer explicitly
authorizes a change. Do not interpret feature work as permission to reopen a
completed audit.

MUST, MUST NOT, and REQUIRED are mandatory rules. Material exceptions require
explicit maintainer authorization for the particular scope, with the reason,
risk, and compensating checks documented. Never invent authorization. Do not
modify this policy, weaken required checks, or create conflicting instructions
to bypass it.

## 2. Roles and ownership

Roles are assignments, not model identities. The maintainer assigns ownership
and approves material changes to scope.

| Role | Responsibility |
| --- | --- |
| Architect / independent reviewer | Define requirements, invariants, severity, and acceptance criteria; independently inspect and verify the exact implementation commit. |
| Implementation engineer | Implement approved requirements, preserve contracts, add regression coverage, run checks, and produce reproducible evidence. |
| Maintainer / integration owner | Approve scope, resolve architectural disagreements, authorize exceptions and integration, and decide when to close a stabilization phase. |

- A reviewer MUST remain read-only with respect to product code, tests, schema,
  CI configuration, and implementation branches. An isolated disposable
  checkout or temporary reproduction harness is permitted for verification.
  Publish review evidence through the designated review channel; do not alter
  the candidate under review.
- An implementer MUST NOT approve their own implementation as independently
  verified. A self-review is required but is not a substitute for independent
  review.
- Before writing, establish the assigned role, approved scope, exclusive write
  ownership, and target branch/commit. A clear ordinary implementation request
  authorizes its bounded scope; an audit/review-only request does not authorize
  fixes.
- If a required independent reviewer is unavailable, leave the candidate
  READY FOR REVIEW, explain the blocker, and hand off evidence. Do not invent
  an approval or merge/deploy to finish a task.
- Do not merge, publish a release, deploy, modify live data, or amend another
  person's commits without explicit authorization for that action.

## 3. Single-writer and Git safety

- One writer per checkout and affected subsystem. Parallel implementation is
  allowed only with explicit, non-overlapping ownership in isolated branches or
  worktrees, including shared contracts, tests, schemas, and migration ordering.
  Never treat separate chats or clean working trees as proof of coordination.
  If ownership or overlap is uncertain, stop writing and reconcile with the
  maintainer or the designated coordination record.
- Preflight: identify repository root, branch, exact HEAD SHA, target/base SHA,
  working-tree status (including untracked files), and relevant upstream state.
  Read the latest designated plan, handoff, and audit ledger when applicable.
  Compare them with the actual checkout; report discrepancies before proceeding.
- Create or use the authorized branch and preserve existing checkpoints. A
  requested pinned SHA is a hard boundary; review or implement on that exact
  snapshot, not a similarly named branch or newer commit. If unavailable, block
  and request recovery rather than substituting unverified source.
- Do not stash, reset, clean, force-push, rewrite history, discard changes,
  resolve another agent's conflicts, or overwrite an existing worktree without
  specific authorization. Do not move another writer's branch to import this
  policy.
- Recheck ownership, expected HEAD and working-tree state before checkpoints,
  integration, or handoff. Review the complete diff, including untracked files.
  Stop on unexpected changes; never hide them in a commit.
- Keep commits small, coherent, and recoverable. A commit is a checkpoint, not
  proof of correctness. Record both the reviewed base and candidate SHA. Any
  change to the reviewed diff invalidates the approval; reverify the resulting
  candidate before integration. Do not silently rebase or merge a pinned review.

## 4. Establish scope and baseline

Before implementation, identify the approved requirements, relevant dependency
paths, callers, data contracts, affected user journeys, and test boundaries.
Define observable acceptance criteria and what must not change. For a regression,
reproduce the reported failure and determine its root cause, not just the
symptom. Record applicable verification commands/results on the original base.

Discover the package layout, scripts, runtime requirements, lockfiles, CI
workflows, and existing architecture from the checked-out revision; the hosted
app, self-hosted app, and migration branches may differ. Use their documented
toolchain, rather than assuming a directory layout or command from another
branch. Do not change dependencies or lockfiles to work around a failing check.

On the public self-hosted layout, the baseline commands include
`npm run check`, `npm test`, and `npm run build`. In the hosted layout, inspect
its own package and execute applicable format, lint, typecheck, test, and build
scripts (including `check` where provided). If a script or required integration
environment does not exist, record that fact and the actual equivalent checks.
Use clean, isolated, fictional-data test environments for stateful checks.

Classify findings:
- **P0 (critical):** severe security, data-loss/integrity, or application-breaking
  defects.
- **P1 (high):** incorrect core behavior, reproducible major regressions, or
  architecture defects with demonstrated reliability/safety impact.
- **P2 (moderate):** concrete maintainability, performance, or reliability issues.
- **P3 (improvement):** optional polish, optimizations, or preferences.

During an explicitly active stabilization phase, freeze the approved batch and
acceptance criteria. Prioritize P0/P1; implement P2 only in approved scope.
Record P3 and unrelated findings in the appropriate backlog. A new proven
critical defect or direct blocker warrants escalation and a documented scope
decision, not unilateral expansion. Do not restart a completed audit to search
for speculative improvements.

## 5. Required remediation lifecycle

For every defect or regression:

1. Record the finding, severity, observed and expected behavior, evidence, root
   cause, affected contracts, scoped files, and measurable acceptance criteria.
2. Create a targeted regression test that fails for the intended reason on the
   uncorrected base wherever technically feasible. Record the exact red-test
   command, result, and relevant failure evidence before changing product code.
   A compile error, broken setup, or unrelated failure is not a valid red test.
3. Implement a minimal coherent correction to the root cause. Preserve the
   approved behavior outside scope. Follow existing conventions and clear domain
   boundaries; avoid duplicating logic or adding unnecessary abstractions.
4. Run the same regression test against the correction (green), then relevant
   existing tests, integration/negative cases, and the applicable verification
   suite. Check the complete diff against the scope and all acceptance criteria.
5. Create a recoverable candidate checkpoint. Record commands, exit status,
   failures, evidence, and remaining limitations. Mark READY FOR REVIEW.
6. Obtain independent review against the exact base/candidate. Resolve concrete
   rejected criteria with targeted red/green corrections, then obtain fresh
   review. Mark VERIFIED only after evidence-backed independent approval.

When a test cannot be automated, document why and provide a reproducible
manual procedure, expected outcome, and observed evidence. Explicitly flag
unperformed verification; it is not a pass. Missing required evidence blocks
verification unless the maintainer approves a documented alternative.

For feature work, define acceptance criteria before implementation and test the
new behavior plus affected existing behavior. An explicitly authorized,
documentation-only change may use a documentation/diff check instead of
unrelated runtime tests, but must still be scoped and honestly reported.

### Challenge the first passing result

For each behavioral change, the implementer MUST complete the following
checks within the approved scope. Use the existing tests and handoff where
they provide the evidence. Record why a check does not apply. A required
check that cannot run remains BLOCKED.

1. **Define both outcomes before editing.** State one bounded objective,
   the behavior that must change and the legitimate behavior that must
   survive. Trace the real entry points to the code that owns the decision.
   For a defect, identify the first incorrect decision and explain why
   existing checks missed it. Justify any new dependency or abstraction.
2. **Try to disprove the fix after the first pass.** Trace alternate callers,
   defaults and retries that could bypass the decision. Exercise the most
   relevant failure path and its opposite through the real application
   boundary with synthetic data. For example, retrying a submission must
   avoid duplicates while a distinct valid submission must still succeed.
   Check that unrelated valid updates still succeed.
3. **Verify durable effects.** For persisted changes, compare the initial
   state, the immediate result and a fresh read after reopening the store
   or reconnecting. Check affected and protected records. Where delivery
   can repeat, replay it and verify the expected state and side effects.
4. **Prove the tests detect plausible mistakes.** Use a targeted negative
   control. Where practical, change one decision in a disposable copy to
   simulate a likely mistake, such as an overly restrictive fix. Confirm
   the intended assertion fails and passes again on the clean candidate.
   Keep safeguards intact and never commit the mutation. Record the failure
   observed or why an existing safeguard prevents it. Avoid test quotas.
5. **Recheck the exact candidate.** Run the applicable focused and full
   suites, formatting, lint, type checks and a fresh build on the declared
   runtime. Verify relevant build outputs and required CI for that revision.
   Label other runtime results as diagnostic. Record failed attempts, fixes,
   unrun checks and residual risks alongside the final results.

## 6. Protect against regressions

- Every confirmed regression requires root-cause analysis: what changed,
  why it broke, and why existing verification did not catch it. Add or improve
  protective regression coverage, not just the production correction.
- Repeated regressions in the same subsystem require a root-cause architectural
  investigation and an agreed protective invariant before more patching. If
  a correction fails the same acceptance criteria again, stop repeating the
  approach; identify the uncovered failure path and propose a revised plan.
- Prefer deterministic tests. Exercise actual failure boundaries and observable
  behavior. For concurrency, use controlled barriers/interleavings and verify
  invariants and final state rather than relying on timing, sleeps or chance.
- Do not delete, disable, skip, weaken, or replace meaningful assertions,
  validation, access controls, type safety, lint rules, or required CI checks
  merely to pass. Do not substitute mock-only tests for required integration
  behavior. Existing failing tests may not be quietly reclassified as irrelevant.
- Protect Lock In's relevant contracts: account/tenant isolation, authorization,
  privacy and sharing rules, planner/term/time-zone semantics, course/import
  identity and deduplication, historical records and attendance, social
  permissions, and reliable synchronization. Verify applicable success, failure,
  retry, stale/duplicate, and concurrency paths. Inspect actual contracts on
  the revision; do not assume every feature exists on every branch.
- Keep database changes safe and explicitly scoped: review migration
  compatibility, transaction boundaries, concurrency, idempotency, durability,
  rollback/recovery, and data preservation. Never perform unapproved live
  migrations, use real credentials in tests, or commit personal data, secrets,
  private provider URLs, raw production logs, or recovery bundles.
- Avoid broad formatting churn, unrelated file moves, dependencies, public API
  changes, schema changes, and speculative refactors. If a localized fix is
  insufficient, demonstrate why and obtain approval for the expanded scope.
- Distinguish real regressions from pre-existing failures using baseline
  evidence. A pre-existing failure is not automatically acceptable; document it,
  its impact, and the approved disposition before declaring required checks
  satisfied.

## 7. Independent review gates

A reviewer MUST examine the actual source diff and changed/new tests,
independently trace relevant callers and side effects, and inspect or reproduce
red/green evidence in an isolated environment. An implementation summary or
green test counter alone is insufficient.

For behavioral changes, the reviewer MUST independently check the decision
path, the protected valid case and the negative control against the exact
candidate. Check the fresh readback for persisted changes and identify any
untested boundary that affects acceptance.

Check correctness against the agreed requirements, root cause, scope, affected
invariants, backward compatibility, security/privacy, data integrity, failure
paths, test quality, and unintended complexity. Confirm that commands and
evidence correspond to the exact candidate and its base. Report unrun checks.

Use one of the following decisions:
- **APPROVED:** all scoped criteria and required verification are supported by
  evidence; identify the exact approved candidate SHA.
- **CHANGES REQUIRED:** a confirmed defect, scope violation, inadequate evidence
  or failed acceptance criterion; give finding ID, file/location, reproduction
  or code-path evidence, expected behavior, and precise closure criteria.
- **BLOCKED:** missing source, environment, evidence, authorization, or a decision
  prevents responsible review. State exactly what is needed.

Keep scope bounded. Report speculative or stylistic suggestions separately;
do not reject an otherwise correct implementation solely on preference.
Reopen a verified finding only when new concrete evidence demonstrates a
defect or invalidates its prior evidence. Link the prior finding and describe
what changed. Never move acceptance criteria to justify endless review rounds.

Before authorized integration, make sure the candidate is approved, its diff is
still the reviewed diff, the destination has not drifted incompatibly, and
required checks pass on the integration result. If integration changes behavior
or contracts, re-review the affected result. Do not claim a merge, deployment,
or successful live test without observing it.

## 8. Persistent handoffs and evidence

Use the existing designated audit ledger and progress/recovery documentation
when available; do not create competing sources of truth. For work not part of
an audit, use the approved issue/PR/handoff record. Keep sensitive evidence and
recovery artifacts in the authorized private location; this repository may be
public. Never publish internal/user-specific details merely for tracking.

Use these finding states consistently where a ledger is required:

`OPEN -> IN PROGRESS -> READY FOR REVIEW -> VERIFIED`

`BLOCKED` records an unresolved dependency; a rejected finding returns to
`IN PROGRESS`. Only independent review can mark a finding VERIFIED. Preserve
prior evidence and history when reopening or correcting a record.

At each meaningful checkpoint and before ending a session, record:
- Assigned role, branch, expected base and current candidate SHA, write owner,
  approved scope and acceptance criteria.
- Finding IDs, severities, statuses, files changed, root causes, and decisions.
- Exact tests/checks attempted, outcomes, evidence locations, and any skipped,
  failed, or unavailable checks.
- Known risks, blockers, approved exceptions, and next concrete action.
- Recovery location and validation details for any unpublished work that cannot
  be recovered from the authorized remote/commits alone.

Checkpoint frequently enough that usage exhaustion, context loss or an
environment failure does not destroy meaningful progress. Use an authorized
recoverable commit/branch or private recovery artifact; do not assume chat
history or an ephemeral checkout is durable. Verify that recovery material is
usable. Never represent an unverified checkpoint as an approved release.

On resumption, reconcile the actual repository and evidence before continuing.
Do not redo verified work without a reason, assume a prior agent's claims are
true, or start from a newer snapshot just because it is convenient.

## 9. Completion and stabilization exit

For an approved stabilization scope, completion requires:
- All scoped P0/P1 findings independently VERIFIED.
- All scoped P2 findings verified or explicitly deferred/accepted by the
  maintainer with their impact recorded; optional P3 work is backlogged.
- No known unresolved regression within the approved scope.
- Required builds, format/lint/type checks, tests, and relevant integration or
  critical-user-journey verification pass or have a documented
  maintainer-approved disposition; no unexplained failures.
- Meaningful regression protection for confirmed applicable defects; any
  manual-only or unavailable verification is explicitly recorded and accepted.
- Important affected interfaces, invariants, and recovery information are
  understandable to a new engineer without conversation history.
- A recoverable candidate with independent review evidence and a clean,
  scoped working state exists.

When these criteria are met, report the result and stop that stabilization
scope. Do not launch another open-ended audit. Return deferred work to the
backlog and await the next authorized task. Normal feature development may
resume when the maintainer closes the stabilization phase; the engineering,
review, and regression safeguards in this file continue to apply.

## 10. Final handoff checklist

- [ ] Scope, ownership, base, candidate, and role recorded.
- [ ] Root cause or feature acceptance criteria addressed.
- [ ] Relevant red/green and broader checks recorded, limitations disclosed.
- [ ] Complete diff checked; no unauthorized product or policy changes.
- [ ] Review status honest; no self-approval or unapproved integration.
- [ ] For behavioral changes, record what could defeat the fix, which valid
      behavior survived, the control result and applicable readback evidence.
- [ ] Durable recovery and concrete next step recorded.
- [ ] Completion reported against the original criteria, not a new scope.

Keep code simple, explicit, testable, and understandable. The goal is a dependable
codebase that can evolve safely, not a theoretically perfect codebase.
