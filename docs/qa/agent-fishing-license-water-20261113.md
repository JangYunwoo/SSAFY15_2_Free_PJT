# AI agent QA: fishing, driving exams, water traversal

## Baseline and branch dependency

Started from develop `b9b8dbd14` in an isolated worktree; existing user changes in the original worktree were untouched. Production master already contained the server-graded driving exam and fishing dismount hotfix `555d96ada`, which develop lacked. Backmerge MR !2175 resolves that prerequisite separately. QA changes are based on that integration and target develop.

## Confirmed causes

- **Held fish invisible:** the runner sent only `{t:'fishing',phase}`. The observer requires `fish` appearance data during `caught`. Production agents had successful catch logs, so lack of actual fishing was not the sole explanation. The existing production hotfix already handled dismounting before fishing, clearing stale car poses, and suppressing rod rendering while driving/riding.
- **Exam stalls:** braking profiles `.15` and `.4`, with other driving skills at `1`, stopped beyond the accepted stop zone but before the missed-line rejection boundary. They remained motionless until the 180-second timeout. Production's last-six-hour aggregate included 65 time-limit rejections; 34 were in mission 0 and 20 in mission 1. This does not imply every novice rejection is a bug: low steering/parking can still legitimately fail and improve through existing training.
- **Water traversal:** `straightTo` did not inspect the segment. `(66.5,-112.5)` to `(68.5,-112.5)` entered water. Snapping an off-grid origin to a road could also skip the intervening terrain. `walkAndWait` returned success even when its final approach failed.

## Changes

- Send only the same five appearance fields used by the player client. Clear held appearance at session/cast start, after display, and on cancellation. Failed claims and missed bites do not display the previous catch.
- Bound braking target error to the existing examiner's accepted stopping zone, retaining physical driving, other skill variation, retries, grading, and training. No server rule or reward change.
- Generate `approachgrid.json` independently of the existing road/path graph. This avoids changing established home/market route data while adding a dry-ground mask. Rebuild with `node agents/tools/bake-approachgrid.mjs` after terrain changes.
- Validate every outdoor straight segment using grid boundary traversal, including corner-adjacent cells. A nearby destination across a stream uses a dry detour. Off-grid starts must also connect through dry ground to their road start. Failed final approaches return failure.
- Missing/incompatible approach data falls back to known walk cells. Interior room movement remains independent of the outdoor mask.

## Verification

- Before repair, the new regression suite failed on water entry, false arrival, both low-braking profiles, and missing appearance messages.
- Agent tests exercise real Wanderer/Life paths, failed/missed/cancelled fishing, and rounded network poses with delayed examiner polling.
- Observer test uses the actual bundled `Others` methods and Three.js scene objects: rod/arm motion, held-fish mesh creation, keepalive reuse, and removal. This verifies the render state without a WebGL screenshot.
- Existing home, six quest checkpoint, and license-start approach tests remain valid. Quest paths additionally assert every sampled position is on allowed terrain.
- The backend live-exam test now uses braking `.15` with two real WebSocket observers and requires an actual license row in its disposable database. No production account or exam was modified during verification.

Final local results: 813 agent tests passed with CI's `--test-concurrency=2`; the frontend selector chose 2 files / 10 tests, all passed; `AgentDrivingFlowApiTest` and `AgentDrivingExamTest` passed 12 tests including the real license/observer flow; the frontend production build succeeded. An unconstrained local agent run hit an existing sub-100ms model-deadline timing assertion under load; the unchanged test passed at CI concurrency.

A broader baseline frontend run exposed three backmerge conflict regressions (decorative lobby badges and S-curve geometry/taper) and two existing test-only errors (a newly source-wide safety test omitted from selection expectations, and a Windows CRLF-sensitive HTML assertion). The prerequisite backmerge fixes them separately; targeted reruns passed. This report does not claim a final full-frontend-suite pass.

## Limits

The approach mask models static map water/bridge tiles; it does not include dynamic 3D prop colliders. Production records were read-only evidence, not a post-deploy validation. No production deployment or browser screenshot is implied by passing local tests or a develop merge.
