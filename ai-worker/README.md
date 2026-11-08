# Seoul Island AI Worker

Python 3.11 job runner that turns vehicle photographs into platform-ready GLB
models. It is a **client, not a server**: it polls the Spring backend's
worker-only queue, runs a generation provider on the local GPU, normalises the
mesh into the platform's coordinate conventions, renders a thumbnail, uploads
both artefacts through presigned URLs, and reports the result.

One process owns one GPU and runs one job at a time. Scale by running more
processes, each with its own `WORKER_ID`.

```
claim ─▶ download inputs (sha256 verified)
      ─▶ check + decode each image (format, MIME, size, resolution, EXIF)
      ─▶ PREPROCESSING 10
      ─▶ provider.generate()          ← heartbeat thread keeps the lease alive
      ─▶ STYLING 70                   ← photo colour already on the vertices
      ─▶ normalize + measure · OPTIMIZING 85
      ─▶ assert_conventions · export GLB · glb_check (bytes) · render thumbnail
      ─▶ PUT model.glb + thumb.png · VALIDATING 95
      ─▶ complete(dimensions, polygon count, lineage)
```

## Layout

```
ai-worker/
  requirements.txt            base set — worker loop + fake provider, no GPU
  requirements-gpu.txt        adds Hunyuan3D-2mv (NVIDIA only)
  seoulisland_worker/
    __main__.py               python -m seoulisland_worker
    config.py                 env settings, secret masking, URL redaction
    backend.py                /internal/v1 client (claim/heartbeat/complete/fail)
    storage.py                presigned GET + PUT, checksum verification
    loop.py                   poll → claim → run → report state machine
    inputs.py                 input image checks: format, MIME, size, resolution, decode, EXIF, resize
    glb_check.py              parse the exported GLB bytes: structure, finiteness, bounds, budget
    failures.py               standard error codes, retry class, player-facing message
    normalize.py              Y-up / front +Z / floor y=0 / metre scaling
    thumbnail.py              512px numpy software rasterizer (no GL context), vertex-coloured
    photo_colors.py           photo → vertex colour transfer, COLOR_0 + scene extras export
    drawing.py                garage drawing cut-out (white board vs white paint), heading, main colour
    vehicle_template.py       stable template car (body/cabin/glass/bumpers/lights/4 wheels) painted with the drawing
    vehicle_quality.py        "is it still a car?" gate for free-form meshes; wheel-safe floater removal
    providers/hunyuan.py      real Hunyuan3D-2mv
    providers/fake.py         deterministic GPU-free provider (the template car)
    lease.py                  Heartbeat (lease renewal, cancel flag) shared by both queues
    vehicle_image/            photo → Customization v1 analysis job (CPU only, see below)
  tests/                      stdlib unittest; no GPU, no network
```

There is no `pyproject.toml`. The worker is never imported as a library and is
always started with `python -m seoulisland_worker` from this directory, so
packaging metadata would be pure ceremony. Dependencies live in the two
requirements files.

## GLB conventions this worker guarantees

Every model it uploads satisfies all four, verified by `assert_conventions`
immediately before upload:

| Property  | Guarantee |
|-----------|-----------|
| Up axis   | **+Y** |
| Facing    | vehicle front points at **+Z** |
| Ground    | lowest vertex sits at **y = 0** (floor contact) |
| Origin    | centred on **X and Z** |
| Units     | **metres**; Z extent equals `TARGET_CAR_LENGTH_M` (default 4.3 m) |

The orientation is inherited, not imposed. Hunyuan3D-2mv already emits Y-up
with the subject facing +Z — the reference project depends on exactly that in
`3-design/tools/hunyuan-local/photo_colors.py:17-23` (the `BASES` table
projects the front photo along camera direction `(0,0,1)` and uses `-Y` as the
image's downward axis) and states it outright in
`3-design/src/generate/local.ts:26` ("The mesh arrives facing +Z"). Colours
live on the vertices, so a rigid rotation after projection carries them along;
`normalize_vehicle` therefore:

0. turns the mesh a quarter about Y when it is wider (X) than long (Z) — the
   length must lie on Z;
1. translate X and Z so the bounding box is centred on the origin (the vehicle
   template positions wheels and seats relative to it);
2. **uniform** scale by `target_length_m / z_extent` — one factor for all three
   axes, because a per-axis fit would stretch the car. The single exception:
   if the width would exceed `MAX_WIDTH_RATIO` x length, X alone is narrowed
   to that cap (a drawing says nothing about width, so the model guesses).
   The opposite guess is corrected too: below 1.0 m (the backend minimum), X
   alone is widened to the starter car's ratio (1.70 / 2.68 x length, about
   2.73 m at 4.3 m), never past the backend maximum of 2.8 m;
3. translate Y so the lowest vertex lands exactly on `y = 0` — after the scale,
   since scaling about the origin moves Y.

Vertex order and count are preserved throughout, which is what keeps the
per-vertex colour array produced during generation valid.

`assert_conventions` also checks the X/Z centring (1 mm) and that the Z extent
equals `TARGET_CAR_LENGTH_M`. A raw provider mesh whose extent is outside
`[1e-6, 1e6]` is refused before scaling (`MESH_INVALID`) rather than blown up
into a "car".

## Hybrid car: quality gate and template fallback

A single side drawing leaves Hunyuan guessing the width, the far side and the
wheels, and a bad guess used to ship as a melted grey mould. Every job now
ends in a car that is recognisably a car, in the player's design:

1. **Drawing read** (before the GPU): the lone FRONT image is cut out — board
   white connected to the border is background, white enclosed by ink is
   paint — turned front-left, and its main colour measured. An empty board
   fails now as `INPUT_DRAWING_EMPTY` (not retryable).
2. **Quality gate** (`vehicle_quality.evaluate`, `vehicle-quality-v2`) on a
   free-form provider mesh: `EMPTY`, `NON_FINITE`, `TOO_FEW_FACES`,
   `TOO_FLAT`/`TOO_TALL` (height/length outside 0.18–0.80), `TOO_THIN`/`TOO_WIDE`
   (width/length outside 0.15–0.95), `FRAGMENTED` (voxel components),
   `SILHOUETTE_MISMATCH` (side IoU vs the drawing < 0.70), `SILHOUETTE_LUMPY`
   (fills > 0.15 more than the drawing), `NO_WHEELS` (side view stands on one
   run), `ASYMMETRIC` (left/right symmetry error of the normalised body >
   `MAX_ASYMMETRY` 0.06, `vehicle_views.symmetry_error`), `OUT_OF_BOUNDS` (after
   scaling to `TARGET_CAR_LENGTH_M` the width or height leaves the template's
   `limitConfig.bounds` — a short tall city car would otherwise fail the job in
   `glb_check` as `OUTPUT_BOUNDS_INVALID`). A phone photo has no
   white board, so its cut-out fills the whole frame; when the drawing fills
   ≥ 0.97 of its box the side comparison is skipped (`drawingIgnored`) and only
   the drawing-free checks run. Side checks need the
   drawing's frame, so multi-view photo jobs run only the frame-free ones. All
   metrics land in `metadata.qualityGate`.
3. **Fallback**: a failed gate is a model fault, not the player's. The job
   still succeeds with the **template car** (`vehicle_template`) painted with
   the same drawing; metadata says `fallbackUsed=true`,
   `fallbackReason=MODEL_QUALITY`, `bodySource=template`. Only a template that
   cannot be built fails (`VEHICLE_TEMPLATE_FAILED`, not retryable).
4. **Colour**: template colours are snapped per colour to the island palette
   (`snap_colors`, every crayon survives); Hunyuan projection colours keep the
   k-means `stylize_colors`. Hunyuan now projects the drawing on both sides
   (mirrored for the far side) and fills unseen roof/ends with the main colour
   instead of a nearest-colour smear. A provider that returns no colours gets
   the main colour (`colorMode=main-color`, `colorFallbackReason`).
5. **GLB contract** (`seoulisland-vehicle-v2`): `COLOR_0` linear float VEC3,
   checked by `glb_check` (`glbVertexColors`), and on the default scene
   `extras.seoulislandVehicle = {contract, wheels: "embedded", body}`. The
   frontend (`myVehicle.wheelPolicy`) hides its template wheels for
   `embedded`, shows them for `template`; GLBs without the field (saved before
   this contract) keep the old behaviour (`embedded`).
   A model body (`body: "model"`) also declares `wheelMask` (`wheel_mask.py`):
   `{ok, attribute: "_SI_WHEEL_0", runs, axles: [{z, y, r}], trackHalf}` plus a
   per-vertex `_SI_WHEEL_0` (1 = generated wheel), found by rule from the
   ground-touching runs of the side silhouette. Unsure → `{ok: false, reason}`
   and no attribute. The game uses it for the player's wheel choice
   (`frontend/src/game/wheelChoice.js`: auto · generated · default — default
   clips the generated wheels in that car's material and mounts stable wheels
   on the same axles). Template bodies already carry default wheels.
6. **Thumbnail**: rendered from the same final colours, softened like the
   game's `soft()`; grey only when there are no colours.

Hunyuan's upstream `FloaterRemover` (drops components < 0.5 % of faces) is
replaced by `remove_floaters`, which applies the same rule but keeps
components in the lower 45 % inside the body's footprint — a separately
modelled wheel. Its counts are in `floaterComponents`,
`floaterFacesRemoved`, `wheelZoneComponentsKept`.

## Input and output validation

**Inputs** (`inputs.prepare_image`, stage `INPUT_CHECK`). The backend sniffs
headers at upload; the worker repeats that and adds a full decode, because a
truncated body behind a valid header would otherwise crash the provider. In
order, before any bitmap is allocated: non-empty, `≤ MAX_INPUT_BYTES`,
magic bytes are PNG/JPEG/WebP, declared MIME agrees with the bytes, each side
`≥ 64 px`, `≤ 16 M` pixels. Then decode, apply EXIF orientation, convert to
**RGBA** (not RGB — the Hunyuan provider reads the alpha channel to tell a
cut-out drawing from an opaque photo), and shrink to 2048 px on the long side.

**Output** (`glb_check.inspect_glb`, stage `GLB_CHECK`). Runs on the exact bytes
about to be uploaded: header and chunk layout, JSON, a default scene that
reaches at least one mesh, identity node transforms, POSITION as float VEC3
with `count > 0`, indices in range, every vertex finite (read from the BIN
chunk, not just the JSON `min`/`max`), `min`/`max` that match the data,
floor/centre/size against the job's `vehicleTemplate.limitConfig` (defaults
equal the seeded `seoul-car` template), triangle and byte budget. A GLB that
fails is **never uploaded**, so it can never be saved, driven or listed.

| Code | Retry | Raised by |
|---|---|---|
| `INPUT_UNSUPPORTED_FORMAT` · `INPUT_MIME_MISMATCH` · `INPUT_IMAGE_CORRUPT` · `INPUT_RESOLUTION_TOO_SMALL` · `INPUT_RESOLUTION_TOO_LARGE` · `INPUT_TOO_LARGE` · `INPUT_CHECKSUM_MISMATCH` · `INVALID_INPUT` | no | input checks, checksum, provider |
| `MESH_INVALID` · `MESH_CONVENTION_VIOLATION` | no | `normalize`, `assert_conventions` |
| `OUTPUT_GLB_EMPTY` · `OUTPUT_GLB_CORRUPT` · `OUTPUT_MESH_MISSING` · `OUTPUT_NON_FINITE` · `OUTPUT_BOUNDS_INVALID` · `OUTPUT_TOO_LARGE` | no | `glb_check` |
| `JOB_TIMEOUT` · `STORAGE_UNAVAILABLE` · `BACKEND_UNAVAILABLE` · `GPU_OUT_OF_MEMORY` · `GENERATION_FAILED` · `WORKER_INTERNAL_ERROR` | yes, within budget | deadline, storage, backend, provider |

`errorMessage` starts with a Korean sentence from `failures.py` (the garage
shows it verbatim), followed by the technical detail in brackets, cut to the
backend's 500-character limit. The `fail` body also carries `failedStage`
(`DOWNLOAD`, `INPUT_CHECK`, `GENERATE`, `NORMALIZE`, `CONVENTION_CHECK`,
`EXPORT`, `GLB_CHECK`, `THUMBNAIL`, `UPLOAD`, `COMPLETE`).

## Photo analysis job (`vehicle_image`, Customization v1)

A second, separate job queue: a player's car photo becomes **Customization v1
candidates** (body/secondary colour, finish, one stock stripe) for the
procedural `seoul-car` template. No mesh, no GPU — the package imports only
numpy, scipy and Pillow (a test asserts torch/trimesh are never loaded). When
rembg is installed (it is in `requirements-gpu.txt`) the background step uses
its U2Net salient-object mask instead of the border colour model
(`PHOTO_SEGMENTER`, `vehicle_image/saliency.py`); rembg is imported only then.
Contract: `docs/api/vehicle-customization-api.md` §6–7 and the machine-readable
files in `shared/vehicle-customization/`, which the worker reads at boot
(`VEHICLE_CUSTOMIZATION_DIR` overrides the location; missing files refuse to
start rather than claim jobs it cannot validate).

```
POST /internal/v1/vehicle-image-jobs/claim            (each poll, before the generation claim)
  ─▶ ANALYZING 10           download (sizeBytes ≤ maxBytes), sha256 vs claim, MIME sniff vs declared,
                            ≥ 256 px/side, ≤ 40 M px, full decode, EXIF orientation → pixels,
                            all metadata dropped, LANCZOS to long side 512, dark/overexposed/blur gate
  ─▶ REMOVING_BACKGROUND 35 U2Net mask ≥ 0.5 (rembg, CPU) when available, else border colours
                            (CIELAB, KD-tree) → foreground ΔE > 12; open/close/fill,
                            components: none · several · too small · not car-shaped → user error
  ─▶ EXTRACTING_STYLE 60    deterministic k-means in CIELAB, paint scoring, lit paint
                            (sunlit side, not the larger shade), secondary, finish heuristic,
                            horizontal stripe
  ─▶ GENERATING 85          candidates, each validated by the schema-subset interpreter
  ─▶ POST /{jobId}/complete { attempt, candidates, analysis }
```

Every heartbeat/complete/fail carries the claim's `attempt` and the
`X-Lease-Token` header. `409 JOB_LEASE_LOST` → abandon without any report;
`cancelRequested` → stop at the next stage, no report (same policy as
generation, see below).

**Candidates** (≤ 5, all `source: "image"`, the claim's vehicle/template, stock decals only):

| id | label | how |
|---|---|---|
| `dominant` | 대표색 | measured body colour — the sunlit paint: for a coloured car the median of its hue family's brightest-and-most-saturated quarter, for a white/silver car its lightest large grey; secondary = best other cluster (not highlight, not the body's own shade or tint) |
| `pattern` | 줄무늬 | only when a stripe is found: dominant + `stripe-01` on left and right, secondary = stripe colour (stock tint is `secondary`) |
| `vivid` | 선명하게 | chroma × 1.3 + 4, same L and hue, pulled into sRGB gamut |
| `palette` | 게임 팔레트 | body and secondary snapped to the nearest island palette colour within ΔE 30 *and* 30° of hue (coloured cars), else clamped to the island's soft range (`palette.clamp_hsl`) — the GLB colour rule; a dark red is never snapped to brown |
| `simple` | 단순하게 | posterised (L/10, C/20, h/30°), contrast secondary, matte |

Each has `metrics {bodyLab, coverage, confidence}`. A result whose
confidence is below 0.35 (or whose paint covers < 12 % of the car) is refused
as `NO_VEHICLE_FOUND / low-confidence` instead of suggesting a wrong colour.

**Failures** (`fail` body `{attempt, errorCode, errorMessage, retryable, reason}`):

| errorCode | retryable | reason |
|---|---|---|
| `UNSUPPORTED_IMAGE` | no | `mime-mismatch` `unsupported-format` `corrupt` `too-small` `too-many-pixels` `too-large` `checksum-mismatch` |
| `IMAGE_QUALITY_TOO_LOW` | no | `dark` `overexposed` `blur` |
| `NO_VEHICLE_FOUND` · `MULTIPLE_VEHICLES` · `VEHICLE_TOO_SMALL` | no | `no-foreground` `foreground-unclear` `low-confidence` `not-vehicle` (U2Net found an object whose convex-hull solidity is < 0.83, e.g. a building behind a tiny car) · `multiple-foreground` · `too-small` |
| `JOB_TIMEOUT` · `WORKER_INPUT_UNAVAILABLE` · `WORKER_INTERNAL` | yes (no on attempt 3) | `deadline` · `download` · `exception` |

**Determinism.** No RNG anywhere: k-means starts from the most populated Lab
histogram bins, runs a fixed number of iterations, ties go to the lowest
index; resize is LANCZOS without `reducing_gap`; hex rounding is
`floor(v·255 + 0.5)`; embedded ICC profiles are ignored (pixels are taken as
sRGB, recorded as `iccProfile: ignored`); EXIF orientation is applied, then the
working image is rebuilt from a bare array (no EXIF/GPS/ICC). Dependency
ranges in `requirements.txt` record the tested versions. `test_vehicle_image_pipeline`
runs every case of `fixtures/photo-cases.v1.json` with its own ΔE tolerance and
checks two runs are byte-identical.

**Logs** carry job id, attempt, stage, codes, timings and image shape — never
photo bytes, mask pixels, the presigned URL (`config.redact`), the lease token
(`mask_secret`) or EXIF/GPS values (`test_vehicle_image_loop.LoggingTests`).

**Segmenter.** `PHOTO_SEGMENTER=auto` (the default from the environment) uses
U2Net when rembg loads and logs a warning and keeps the border model when it
does not; `border` never loads a model; `u2net` refuses to start without it.
rembg downloads `u2net.onnx` (176 MB) to `U2NET_HOME` on first use — prepare
that directory on a machine without internet. The mask is deterministic (ONNX
CPU), so the determinism guarantee below holds with either segmenter. A config
built in code (the tests) defaults to `border`.

**Real photos** (eight Wikimedia Commons cars: red sedan, red city car in a
dark car park, yellow classic, white SUV, white box car, dark grey and black
cars, and a tiny car in front of a building), photo-analysis-v2:

| | border model | U2Net |
|---|---|---|
| analysed | 3 of 7 cars (every white, black and grey car refused) | 7 of 7 |
| building behind a tiny car | refused | refused (`not-vehicle`) |
| red in a dark car park (v1 gave maroon `#772725`, palette brown) | — | `#913934`, vivid `#A42228`, palette red |

**Known limitations.** The border model assumes the car is fully inside
the frame with its surroundings on the border: a car filling the frame edge to
edge, or a background in the car's own colour, is refused, not guessed.
U2Net finds the photo's main object, not specifically a car; the solidity check
only rejects clearly non-car shapes. Finish is a highlight-statistics heuristic.
Only one pattern (a horizontal stripe) is detected, and a near-white stripe is
not distinguished from a specular highlight (it is ignored). The body class
(KEI/SEDAN/SUV/SPORTS/OPEN) is not suggested yet: most real photos are
three-quarter views where the side-view ratios of the visual spec §7.2 do not
apply.

## Structured job log

Logger `seoulisland_worker.events` writes one `key=value` line per event, in
the same shape as the backend's `generation.ops`:

```
event=job_claimed   jobId=… provider=hunyuan attempt=0 stage=CLAIMED jobType=IMAGE_TO_VEHICLE
event=job_stage     jobId=… provider=hunyuan attempt=0 stage=GENERATE durationMs=81234
event=job_failed    jobId=… provider=hunyuan attempt=0 stage=GLB_CHECK totalMs=90412 errorCode=OUTPUT_BOUNDS_INVALID retryable=False
event=job_completed jobId=… provider=hunyuan attempt=1 stage=COMPLETE totalMs=… backendStatus=SUCCEEDED validation=PASSED triangles=… glbBytes=…
```

No URL, token, image byte or player identifier is ever a field.

## Cancel and retry semantics

**Cancellation: abandon, never `fail`.** When a heartbeat answers
`cancelRequested: true`, the worker stops at the next stage boundary, lets the
heartbeat thread die, and goes back to polling. It sends **no** terminal
report. Rationale: cancellation is a user action the backend already knows
about and already has a state machine for. A `fail(CANCELLED_BY_USER)` from
the worker would race that path, and `retryable=false` on a job the backend
may have already moved to `CANCELLED` is at best redundant and at worst flips
the job into `FAILED`. The backend observed our last heartbeat, so it knows the
worker acknowledged the cancel; the lease then simply expires.

**Lease lost (409 `LEASE_INVALID`): abandon in silence.** Another worker owns
the job now. Reporting anything would be rejected at best and corrupt the new
attempt at worst.

**System faults → `fail(retryable=true)`** — GPU OOM, storage 5xx, provider
crash, job timeout. The backend owns the retry budget and spaces the attempts
(`app.generation.retry-backoff`, 10 s doubling to a 2 min cap, stored in
`generation_jobs.next_attempt_at`). As a courtesy the worker
downgrades to `retryable=false` once `attemptCount >= MAX_SYSTEM_RETRIES`,
because asking for a retry that cannot be granted only delays the user's error
message by one round trip.

**Content faults → `fail(retryable=false)`** — no FRONT view, undecodable
image, input checksum mismatch, input over `MAX_INPUT_BYTES`, mesh that fails
the convention check, GLB that fails `glb_check`. Re-running identical inputs cannot produce a better
result, so these must not consume the attempt budget.

**Backend unreachable** (connection refused / timeout / 5xx) is never charged
to the job: `BackendClient` retries with bounded exponential backoff
(0.5 s → 15 s cap, 4 attempts) and the poll loop backs off up to 60 s.

**SIGINT / SIGTERM** stop the loop *between* jobs. The current job always runs
to a terminal report first, so the backend is never left holding a lease it
cannot reclaim before expiry.

**Heartbeats stop before the terminal report.** `Heartbeat.stop()` waits out
any beat already in flight and rejects every later one, so `complete` and
`fail` are always the last call the backend sees for a job — never a liveness
ping for work that has already finished.

## Secret handling

No log line may contain the worker secret, a lease token, or a full presigned
URL — the query string of a presigned URL *is* a write capability until it
expires. `config.mask_secret` renders secrets as `<redacted:xxxxxxxx>` and
`config.redact` reduces a URL to `scheme://host/<first-segment>/…#<digest>`.
`WorkerConfig.__repr__` masks the secret, so logging the whole config is safe.
`test_loop_contract.py` asserts no captured log record from a full job run
contains the secret, the lease token, or a URL with a query string.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `BACKEND_URL` | `http://localhost:8080` | Spring backend root; `/internal/v1` is appended |
| `WORKER_ID` | *(required)* | sent as `X-Worker-Id`; unique per process |
| `WORKER_SECRET` | *(required)* | sent as `X-Worker-Secret`; never logged |
| `GENERATION_PROVIDER` | `hunyuan` | `hunyuan` or `fake` |
| `HUNYUAN_REPO` | *(required for `hunyuan`)* | path to the Hunyuan3D-2 checkout that supplies `hy3dgen` |
| `LOW_VRAM` | `true` | CPU-offload idle sub-models; required on 8 GB cards |
| `GPU_SHARE` | `true` | while Hunyuan runs, unload the local Ollama models and tell `npc-relay/relay.py` on this PC to stop taking NPC answers (`gpu_share.py`) |
| `POLL_INTERVAL_SECONDS` | `3` | sleep when the queue is empty |
| `HEARTBEAT_INTERVAL_SECONDS` | `20` | background lease renewal period |
| `JOB_TIMEOUT_SECONDS` | `900` | checked at stage boundaries |
| `HTTP_TIMEOUT_SECONDS` | `30` | per-request socket timeout |
| `STEPS` | `5` | `num_inference_steps` (turbo checkpoint) |
| `OCTREE` | `256` | `octree_resolution` |
| `GUIDANCE` | `5.0` | `guidance_scale` |
| `CHUNKS` | `8000` | `num_chunks` |
| `SEED` | `1234` | fixed seed; same photos → same mesh |
| `INCLUDE_COLOR` | `true` | colour the car: photo projection (Hunyuan), drawing design (template), main-colour fill. `false` is the only path that ships a grey car (`colorMode=disabled`) |
| `MAX_FACES` | `40000` | decimate the raw mesh (~500k triangles) to this many faces; backend budget is 80k |
| `MAX_WIDTH_RATIO` | `0.6` | width cap as a fraction of length; backend allows 2.8 m at 4.3 m |
| `TARGET_CAR_LENGTH_M` | `4.3` | Z extent after normalisation |
| `MAX_SYSTEM_RETRIES` | `2` | backend's budget, mirrored for the downgrade rule above |
| `MAX_INPUT_BYTES` | `26214400` | refuse oversized inputs before buffering |
| `FAKE_DELAY_SECONDS` | `0.05` | artificial pause in the fake provider |
| `FAKE_BODY` | `template` | fake provider: `model` hands the same car back as a fused model body (quality gate + wheel mask without a GPU) |
| `LOG_LEVEL` | `INFO` | standard logging level name |
| `PHOTO_ANALYSIS_ENABLED` | `true` | poll `/internal/v1/vehicle-image-jobs` before the generation queue |
| `PHOTO_ANALYSIS_TIMEOUT_SECONDS` | `60` | per analysis job budget (lease is 120 s); past it → `JOB_TIMEOUT` |
| `PHOTO_SEGMENTER` | `auto` | photo background step: `auto` U2Net if rembg loads else border colours · `border` · `u2net` (refuse to start without it) |
| `U2NET_HOME` | rembg default (`~/.u2net`) | where rembg keeps / downloads `u2net.onnx` for the photo segmenter |
| `VEHICLE_CUSTOMIZATION_DIR` | `../shared/vehicle-customization` | shared contract files (limits, schema, stock decals, template) |

## Local backend (alpha test): GPU required

When the Spring backend runs with the `local` profile it launches this worker
itself and **refuses to start** unless the worker can run Hunyuan on the local
NVIDIA GPU: `.venv` present, `WORKER_CREDENTIALS` set, `HUNYUAN_REPO` an
existing directory, `GENERATION_PROVIDER=hunyuan`, and
`python -m seoulisland_worker.gpu_check` printing `GPU_OK<TAB><device name>`.
There is no fallback to `fake` on that path. Run the check by hand with:

```bash
cd ai-worker
.venv/bin/python -m seoulisland_worker.gpu_check      # Windows: .venv\Scripts\python …
```

It prints one line — `GPU_OK<TAB>name<TAB>torch<TAB>cuda` or
`GPU_FAIL<TAB>code<TAB>detail` (codes: `TORCH_MISSING`, `CPU_ONLY_TORCH`,
`CUDA_UNAVAILABLE`, `GPU_NAME_UNAVAILABLE`) — and exits non-zero on failure.
The backend's Korean error message maps each code to its fix.

The `fake` provider below is still available when you run the worker yourself
(tests, protocol smoke tests); the local backend just never selects it.

## GPU-free smoke test

The `fake` provider builds a deterministic box-and-wheels car proportioned from
the input photographs, so everything downstream of generation runs for real.

```bash
pip install -r requirements.txt
GENERATION_PROVIDER=fake \
BACKEND_URL=http://localhost:8080 \
WORKER_ID=worker-local WORKER_SECRET=dev-secret \
python -m seoulisland_worker
```

PowerShell:

```powershell
$env:GENERATION_PROVIDER="fake"; $env:WORKER_ID="worker-local"; $env:WORKER_SECRET="dev-secret"
python -m seoulisland_worker
```

With no backend running it logs `claim failed, backing off …` and keeps
retrying — that is the correct behaviour, not a crash.

## Tests

Stdlib `unittest` only; no pytest dependency. No GPU and no network: the
contract test boots a real `http.server` on an ephemeral loopback port and
serves both the `/internal/v1` API and the "presigned" object URLs.

```bash
cd ai-worker
python -m unittest discover -s tests -v
```

Coverage: normalisation invariants and idempotence, the six carried-over
photo-colour cases, and the full loop against the stub backend — call
sequence, auth header scoping, non-decreasing progress, the two presigned
PUTs, a GLB that really does come back Y-up/floored/4.3 m long, a 512 px
transparent thumbnail, `204` idling, `409 LEASE_INVALID` abandonment, cancel
handling, retryable vs non-retryable failures, and log redaction.
`test_inputs.py` (good/bad/corrupt/oversized/EXIF images), `test_glb_check.py`
(empty, corrupt, mesh-less, NaN, lying bounds, off-floor/off-centre/oversize
GLBs) and `test_failures.py` cover the validation layer; the loop contract
test proves a rejected input never reaches the provider and a rejected GLB is
never uploaded. None of this exercises real Hunyuan output.
The analysis job has its own three files: `test_vehicle_image_schema.py` (the
46 shared conformance cases), `test_vehicle_image_pipeline.py` (every golden
photo case, input/EXIF/quality/foreground/colour/candidate checks,
determinism, no GPU imports) and `test_vehicle_image_loop.py` (protocol,
attempt + lease fencing, retryable vs user failures, timeout, lease loss,
cancel, loop integration, log redaction).

## Installing the real Hunyuan3D-2mv path

Needs an NVIDIA GPU. 8 GB is enough with `LOW_VRAM=true`; the first run
downloads several GB of weights.

```bash
# 1. hy3dgen comes from the upstream checkout, NOT from pip.
git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git /opt/hunyuan/Hunyuan3D-2

# 2. Virtual environment
python3.11 -m venv /opt/hunyuan/venv
source /opt/hunyuan/venv/bin/activate      # Windows: \opt\hunyuan\venv\Scripts\activate
python -m pip install --upgrade pip

# 3. CUDA PyTorch — from the cu124 index, never plain PyPI
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
python -c "import torch; assert torch.cuda.is_available(); print(torch.cuda.get_device_name(0))"

# 4. The rest
pip install -r requirements-gpu.txt

# 5. Prefetch the weights (otherwise the first job pays for it)
export HY3DGEN_MODELS=/opt/hunyuan/models
python - <<'PY'
import os
from huggingface_hub import hf_hub_download
specs = [("tencent/Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv-turbo"),
         ("tencent/Hunyuan3D-2",   "hunyuan3d-vae-v2-0-turbo")]
for repo, sub in specs:
    for name in ("config.yaml", "model.fp16.safetensors"):
        print("Model:", repo, sub, name, flush=True)
        hf_hub_download(repo, f"{sub}/{name}",
                        local_dir=os.path.join(os.environ["HY3DGEN_MODELS"], repo))
PY

# 6. Run
export HUNYUAN_REPO=/opt/hunyuan/Hunyuan3D-2
export GENERATION_PROVIDER=hunyuan LOW_VRAM=true
export WORKER_ID=gpu-01 WORKER_SECRET=...
python -m seoulisland_worker
```

`HF_HOME`, `HY3DGEN_MODELS`, `U2NET_HOME`, `HF_HUB_DISABLE_IMPLICIT_TOKEN` and
`NUMBA_DISABLE_JIT` default to sensible values derived from `HUNYUAN_REPO`'s
parent directory (`providers/hunyuan.py::_prepare_environment`); set them
yourself to override.

The pipeline is loaded **once at worker start**, not per job, and after every
generation the worker runs the `_all_hooks` offload plus
`torch.cuda.empty_cache()` — the reference script could skip that because it
was short-lived; a long-running worker cannot.

## Limitation — the real Hunyuan path is unverified on this machine

**`ERR-20261019-004`.** The development box has an RTX 4060 (8 GB), but the
Hunyuan3D-2mv weights are not in the Hugging Face cache (`D:\hf-cache\hub`
holds only Qwen2.5, faster-whisper and wav2vec2) and there is no Hunyuan3D-2
checkout on disk. The one-time install above — repository clone, CUDA PyTorch,
several GB of weights — has never been run here.

Consequently:

* `providers/hunyuan.py` is complete and ported line-for-line from the proven
  reference server, **but it has not been executed**. No claim in this
  repository should be read as "the real generation path was run and passed".
* Everything *around* it is verified end to end with the `fake` provider:
  the queue protocol, checksum verification, normalisation, convention checks,
  thumbnail rendering, presigned uploads, the completion payload, and all four
  failure modes.
* The `fake` provider does not exercise the photo-colour transfer path
  (`INCLUDE_COLOR`); that code is covered separately by the six cases in
  `tests/test_photo_colors.py`, carried over from the reference project.

To close this out, run the install sequence on a GPU machine, start the worker
with `GENERATION_PROVIDER=hunyuan`, and confirm one real job reaches
`SUCCEEDED`.
