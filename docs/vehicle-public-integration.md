# Vehicle public release and component readiness

This release separates authenticated feature access from actual execution
readiness. Public access does not initialize a GPU, install weights, claim a
generation job or prove visual quality. Authentication, asset ownership, write
validation, request limits and appearance revision checks remain mandatory.

## Public settings

All switches default OFF except the existing creation-entry screen. Apply through
the normal runtime configuration and standard service activation procedure.

| Feature | Master switch | All authenticated players |
|---|---|---|
| Seating/manual editor | `VEHICLE_SEAT_ENABLED` | `VEHICLE_SEAT_PUBLIC_ENABLED` |
| Seat and appearance command interpretation | `VEHICLE_SEAT_CHAT_ENABLED` | Same seat access policy |
| Explicit material/mesh appearance editing | `VEHICLE_APPEARANCE_CHAT_ENABLED` | Same seat access policy |
| Optional quality observations | `VEHICLE_QUALITY_WARNINGS_ENABLED` | `VEHICLE_QUALITY_PUBLIC_ENABLED` |
| GAME_DESIGN / REALISTIC_PHOTO input | `VEHICLE_AI_V2_ENABLED` | `VEHICLE_AI_V2_PUBLIC_ENABLED` |
| Optional drawing input correction | `VEHICLE_INPUT_CORRECTION_ENABLED` | Same V2 access policy |

`*_PUBLIC_ENABLED=false` retains the existing exact player UUID allowlist;
an empty allowlist never implicitly means everyone. The feature master switch
still wins. Anonymous requests do not become authenticated through these flags.
The generation switch is separate from seating, chat and quality settings.

## Generation worker protocol 3

The additive `vehicle_worker_capabilities` table records authenticated worker ID,
protocol version, worker build, initialized generation modes and last activity.
The new `generation_jobs.admission_protocol_version` is nullable for old jobs.
It does not replace existing leases, required GLB checks or billing settlement.

The worker first publishes no ready modes, loads its configured shape/colour
pipelines, then publishes only initialized supported modes. Its authenticated
`POST /api/internal/v1/generation-jobs/readiness` and claim payload contain exactly
`protocolVersion:3`, `workerVersion`, `provider:"hunyuan"`, `readyModes`.
Only LEGACY, GAME_DESIGN and REALISTIC_PHOTO are accepted. Fake providers,
unknown/duplicate modes and invalid versions do not advertise readiness.
Bodies are bounded to 2 KiB. Initialization failure never reports ready.

Freshness is 30 seconds. Valid active-job heartbeats renew readiness; rejected
lease heartbeats do not. Shutdown withdraws modes and TTL bounds a lost
withdrawal. The old empty claim body can only take LEGACY vehicle work and does
not advertise public admission. Other job types retain existing queue policy.
New workers fail on an old server's missing readiness route before claiming.

Creation options expose per-mode availability. New creation and user retry check
that exact mode before reserving coins or adding work. An existing idempotent
creation response still replays offline without another charge. A worker can
disconnect after this check: protocol-3 queued admissions with no matching ready
worker expire after the existing `OPS_QUEUE_STALE_AFTER` (default 10 minutes),
on the normal 15-second recovery interval. Recovery atomically locks eligible
rows with SKIP LOCKED and uses existing failed-job settlement to refund once.
Old NULL-protocol admissions and existing running-job lease recovery are
unchanged. Configured queue limits and per-player admission limits still apply.

When generation is unavailable, V2 image preparation and original/corrected input
selection remain usable. Submission is disabled with a refresh action and an
explanation. The server repeats availability validation regardless of the UI.
Worker absence does not disable saved-car loading or supported visual editing.

## Independently prepared components

* Game/edit API: requires the deployed server and its normal dependencies.
* Seat/appearance relay: uses the existing authenticated relay transport and local
  installed Ollama model; no new paid provider. A dedicated relay uses
  `NPC_RELAY_SEAT_ONLY=true`, `NPC_RELAY_SEAT_MODEL=qwen3:8b` (must match server
  `VEHICLE_SEAT_CHAT_MODEL`) and the existing private authentication path.
* Input correction: local SDXL/ControlNet dependencies and weights described in
  [input correction](vehicle-input-correction.md). `GAME_INPUT_ONLY=true` can
  provide correction independently of Hunyuan. Do not start duplicate GPU
  processes/identities. Missing models mean unavailable, never a mock success.
* 3D generation: the current worker plus provisioned Hunyuan shape/U2Net and
  configured colour/optional Paint dependencies described in
  [photo fidelity](vehicle-photo-fidelity.md). Each mode must initialize before
  admission. Optional texture initialization failure does not claim photo-ready.

The seat relay checks Ollama `/api/ps` before each claim. If the configured model
is installed (`/api/tags`) but not resident, it withdraws readiness, loads with an
empty-message `/api/chat` request (30-second startup budget, 5-minute keep_alive),
then verifies residency before advertising. It never downloads/pulls weights.
GPU-busy checks precede preload and readiness publication; a busy worker means
withdrawal. The interactive request deadline remains 12 seconds. A cold/missing
or wrong-model relay cannot receive seat jobs. Readiness has a 30-second TTL and
a bounded 64-relay registry. Ordinary NPC chat/plan/voice lanes are unchanged.
The readiness endpoint is authenticated, has a closed protocol-1 schema and a
1 KiB body limit. Model failure keeps manual editing/cancel/save available.
Ollama's documented [resident model list](https://docs.ollama.com/api/ps) and
[empty-chat model loading](https://github.com/ollama/ollama/blob/main/docs/api.md#load-a-model)
define these operations; no server-localhost assumption connects to a desktop.

## Quality provenance and saved appearance

Required technical GLB validation remains blocking. Optional visual observations
never become an aesthetic score or a guarantee of likeness/satisfaction. Quality
read responses identify the original GLB file and current appearance revision.
Archived mesh observations remain explicitly attached to that original file.
Changed paint, wheel mode or explicit visual settings yield a separate
`UNAVAILABLE / VISUAL_EDITS_NOT_INSPECTED` result; no past inspection is presented
as a new inspection of edited output. Corrupt metadata is unavailable, not a
pass. Default visual settings are not applicable. Seat bounds observations
remain separate. No quality warning prevents otherwise valid editing/saving.

## Release verification and rollback

Use separate develop MRs, final integrated CI, then the regular master backmerge
and promotion workflow. Confirm the promotion diff contains only approved MRs,
deploy-ec2 succeeds and all active role JARs correspond to the intended SHA.
Compare pre/post JSON health and new errors; an HTML/auth response is not health.
An already stale generation worker DEGRADED state is distinct from new faults.
Never call generation/claim/payment just to establish deployment health.

Disable each feature with its master switch and standard restart; remove broad
access by clearing only its explicit public flag. Keep original GLBs and additive
database tables/columns on rollback. Before an older backend/worker rollback,
disable new generation/correction admission, inspect and drain/cancel through
existing approved paths all queued/running jobs and leases, including the free
`vehicle_input_corrections` queue. Do not stop active GPU work forcibly. Older
code cannot reproduce new appearance fields and may discard them on save, so
keep those edits disabled throughout an older-code rollback. Do not reverse or
rewrite applied migrations.

## Later GPU and user verification

This release does not itself execute GPU work. Later, with separate cost approval,
inspect existing Pod/jobs/leases/storage/current rates, prepare reviewed local
model files and versions, start the existing worker once, verify initialized
per-mode capabilities, then perform an approved real generation. Compare original
and corrected input, select one, generate, inspect warning/unavailable provenance,
save, reload and apply to the game. Repeat GAME_DESIGN and REALISTIC_PHOTO.
Test seating/surface selection/direction/size, supported appearance commands,
manual controls, undo/redo/reset/cancel/save/reconnect and another client's view.
Confirm existing vehicles/passengers/driving still work. Unsupported fused or
untagged GLBs must explain their lack of appearance capabilities without guessing.
No saved test car means this operational scenario remains pending; never insert
fake owned assets. After tests, check both generation and correction queues and
leases before stopping the Pod, and report remaining storage cost.

Actual new model initialization/inference, GPU memory/speed, drawing correction
quality, photo likeness/material quality and user satisfaction require later
execution and user inspection. CPU fixtures, mocks and automated tests do not
establish those results.
