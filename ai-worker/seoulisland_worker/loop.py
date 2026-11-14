"""The worker's state machine: poll → claim → generate → report.

One process, one GPU, one job at a time. The only concurrency is a heartbeat
thread, which exists because a Hunyuan run takes minutes and the backend's
lease would otherwise expire mid-generation.

Failure policy
--------------
``LeaseLost``        abandon in silence. The lease is gone, so any report we
                     send would be rejected — or worse, accepted against
                     another worker's attempt.
``cancel`` requested abandon after one final heartbeat; **no** `fail` call.
                     Cancellation is a user action the backend already knows
                     about: it owns the terminal state, and a `fail` from here
                     would race it and could flip a cancelled job into FAILED
                     (or consume one of its two retries). See README.
system fault         `fail(retryable=True)` — OOM, storage 5xx, provider crash.
                     The backend owns the retry budget (`MAX_SYSTEM_RETRIES`).
content fault        `fail(retryable=False)` — missing FRONT view, undecodable
                     photo, empty drawing, checksum mismatch, mesh that breaks
                     conventions, GLB that fails `glb_check`. Re-running
                     identical inputs cannot produce a better outcome, so the
                     attempt budget must not be spent on it.
model quality fault  *not* a failure. A free-form mesh that fails the vehicle
                     quality gate (`vehicle_quality`) is replaced by the
                     template car painted with the same drawing
                     (`vehicle_template`); the job succeeds and its metadata
                     says `fallbackUsed=true` and why. Only when the template
                     itself cannot be built does the job fail
                     (`VEHICLE_TEMPLATE_FAILED`).

Codes and player-facing messages live in `failures`. Every job also leaves a
trail of `event=job_* …` log lines (`JobTrace`) carrying the job id, provider,
stage, attempt, timings and error code — never a URL, a token or image bytes —
so an operator can tell *where* a job died, not just that it did.
"""

from __future__ import annotations

import dataclasses

import logging
import signal
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

import numpy as np

from . import failures, gpu_share, storage
from .backend import (
    BackendClient,
    BackendRejected,
    BackendUnavailable,
    ClaimedJob,
    GENERATION_MODES,
    LeaseLost,
)
from .config import WorkerConfig, mask_secret
from .drawing import Drawing, EmptyDrawing, read_drawing
from .fish import DEFAULT_FISH_LENGTH_M, FishLimits, FishRejected, process_fish
from .glb_check import RejectedOutput, inspect_glb, resolve_limits
from .inputs import prepare_image
from .lease import Heartbeat, JobCancelled
from .normalize import MeshError, assert_conventions, normalize_vehicle
from .palette import snap_colors, srgb_to_linear, stylize_colors
from .appearance import CONTRACT as APPEARANCE_CONTRACT, appearance_extras
from .photo_colors import export_color_glb
from .providers import (
    ContentError,
    GeneratedMesh,
    GenerationParams,
    GenerationProvider,
    ProviderError,
    create_provider,
)
from .thumbnail import render_thumbnail
from .vehicle_image.client import VehicleImageClient
from .vehicle_image.contract import load_contract
from .vehicle_image.runner import AnalysisRunner
from .vehicle_image.saliency import make_saliency
from .vehicle_quality import evaluate
from .vehicle_views import MAX_ASYMMETRY, VIEW_CHECK_VERSION, ViewReport, build_id, require_consistent, require_game_views, symmetry_error
from .vehicle_template import build_template_car
from .wheel_mask import wheel_zone

LOGGER = logging.getLogger(__name__)
#: One `key=value` line per job event, same shape as the backend's `generation.ops`.
EVENTS = logging.getLogger("seoulisland_worker.events")

#: Progress reported at each stage boundary. Monotonically increasing, because
#: the UI renders it as a progress bar and a going-backwards bar reads as a bug.
STAGES = {
    "PREPROCESSING": 10,
    "GENERATING": 40,
    "STYLING": 70,
    "OPTIMIZING": 85,
    "VALIDATING": 95,
}


class JobTimeout(Exception):
    """The job outlived `JOB_TIMEOUT_SECONDS`."""


class MeshRejected(Exception):
    """The produced mesh breaks a platform convention; never retryable."""


class TemplateFailed(Exception):
    """The template fallback could not be built — a bug, not bad luck; never retryable."""

    code = "VEHICLE_TEMPLATE_FAILED"


class UnsupportedMode(Exception):
    """The claim names a generation mode this worker does not know (a newer
    backend). A worker contract error, not a player or model fault: reported
    retryable so an up-to-date worker can take the job."""

    code = "WORKER_CONTRACT_MODE"


#: Which pipeline each generation mode runs (AI 자동차 2단계). Every mode still
#: uses the configured shape provider; GAME_DESIGN has a free-form cleanup
#: and normalization policy. Keep in step with
#: `backend.GENERATION_MODES`.
MODE_PIPELINE: dict[str, str] = {
    "LEGACY": "shared",
    "GAME_DESIGN": "game-input-v1",
    "REALISTIC_PHOTO": "photo-input-v2",
}


def require_known_mode(job: ClaimedJob) -> str:
    """The job's mode, or `UnsupportedMode` before any download or GPU work."""
    if job.generation_mode not in MODE_PIPELINE:
        raise UnsupportedMode(f"unsupported generationMode {job.generation_mode!r}")
    return job.generation_mode


class DrawingRejected(ContentError):
    """The lone garage drawing has no car in it."""

    code = "INPUT_DRAWING_EMPTY"


#: Declared on every vehicle GLB's default scene (`scene.extras`, which
#: three's GLTFLoader exposes as `scene.userData`). `wheels: "embedded"` means
#: the GLB carries exactly one set of wheels, so the game must not add its
#: template wheels; the frontend reads it in `myVehicle.wheelPolicy`.
#: v3 adds the optional `appearance` block (`appearance.py`): only a template
#: body with exact paint weights declares it.
GLB_CONTRACT = APPEARANCE_CONTRACT

#: Body colour when there is no drawing to take one from (multi-view photos
#: whose FRONT is unreadable as a drawing).
DEFAULT_BODY_SRGB = (0.82, 0.84, 0.88)


@dataclass
class _Outcome:
    """How a job ended — used by `run()` for logging and bounded runs."""

    kind: str
    detail: str = ""


class JobTrace:
    """Structured, secret-free log lines for one job: where it is and how long each step took.

    The stage names here are finer than the five heartbeat statuses — a
    failure "in VALIDATING" could be the GLB check or the upload, and those
    need different fixes.
    """

    def __init__(self, job: ClaimedJob, provider: str, clock: Callable[[], float]) -> None:
        self._job = job
        self._provider = provider
        self._clock = clock
        self._started = clock()
        self._stage_started = self._started
        self.stage = "CLAIMED"

    def _emit(self, level: int, event: str, **fields: Any) -> None:
        base = {
            "jobId": self._job.job_id,
            "provider": self._provider,
            "attempt": self._job.attempt_count,
            "mode": self._job.generation_mode,
            "stage": self.stage,
        }
        line = " ".join(f"{key}={_field(value)}" for key, value in {**base, **fields}.items())
        EVENTS.log(level, "event=%s %s", event, line)

    def enter(self, stage: str) -> None:
        now = self._clock()
        if self.stage != "CLAIMED":
            self._emit(logging.INFO, "job_stage", durationMs=_ms(now - self._stage_started))
        self.stage = stage
        self._stage_started = now

    def claimed(self) -> None:
        self._emit(logging.INFO, "job_claimed", jobType=self._job.job_type)

    def finished(self, outcome: str, **fields: Any) -> None:
        level = logging.WARNING if outcome in {"failed", "abandoned"} else logging.INFO
        self._emit(level, f"job_{outcome}", totalMs=_ms(self._clock() - self._started), **fields)


class WorkerLoop:
    """Boot once, then poll forever (or for a bounded number of iterations)."""

    def __init__(
        self,
        config: WorkerConfig,
        *,
        backend: BackendClient | None = None,
        provider: GenerationProvider | None = None,
        analysis: AnalysisRunner | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._config = config
        self._backend = backend or BackendClient(config)
        self._provider = provider or create_provider(config)
        self._sleep = sleep
        self._clock = clock
        self._stopping = threading.Event()
        # The photo analysis queue has its own client (its own lease token and
        # attempt) and never touches the GPU. Loading the contract here makes
        # a missing `shared/vehicle-customization` fail at boot, not per job.
        self._analysis = analysis
        if self._analysis is None and config.photo_analysis_enabled:
            self._analysis = AnalysisRunner(
                VehicleImageClient(config, sleep=sleep),
                load_contract(),
                heartbeat_interval=config.heartbeat_interval_seconds,
                timeout_seconds=config.photo_analysis_timeout_seconds,
                http_timeout=config.http_timeout_seconds,
                clock=clock,
                saliency=make_saliency(config.photo_segmenter),
            )
        self._analysis_rejected_logged = False
        self._view_saliency: Any = None  # 앞 · 옆 판정용 분할기 (첫 두 장 작업에서 한 번 불러옴)
        self._view_saliency_loaded = False
        self._game_input = None
        self._last_was_game_input = False
        if config.game_input_enabled:
            from .game_input_runner import GameInputRunner
            self._game_input = GameInputRunner(config)

    # ------------------------------------------------------------------ boot

    def request_stop(self) -> None:
        """Finish the current job, then leave the polling loop."""
        self._stopping.set()

    def install_signal_handlers(self) -> None:
        """SIGINT/SIGTERM stop the loop *between* jobs, never mid-job.

        Killing a job half-way would leave the backend holding a lease it
        cannot reclaim until expiry, so the worker always reaches a terminal
        report first.
        """
        def handler(signum: int, _frame: Any) -> None:
            LOGGER.info("signal %s received; finishing the current job then exiting", signum)
            self.request_stop()

        for name in ("SIGINT", "SIGTERM"):
            signal_number = getattr(signal, name, None)
            if signal_number is None:
                continue
            try:
                signal.signal(signal_number, handler)
            except ValueError:
                # Not the main thread (tests): nothing to install.
                LOGGER.debug("cannot install %s handler outside the main thread", name)

    def run(self, *, max_jobs: int | None = None, max_polls: int | None = None) -> int:
        """Poll until stopped. Returns the number of jobs processed.

        `max_jobs`/`max_polls` exist so tests (and one-shot operational runs)
        can bound the loop without faking the production path.
        """
        # Withdraw stale readiness before loading. A failed initialization never
        # advertises a new capability or starts claiming paid generation work.
        payload = {"protocolVersion": 3, "workerVersion": "vehicle-worker-v3",
                   "provider": self._provider.name, "readyModes": []}
        self._backend.readiness(payload)
        try:
            self._provider.load()
            capabilities = getattr(self._provider, "vehicle_capabilities", {})
            payload = {**payload, "readyModes": [mode for mode in GENERATION_MODES if capabilities.get(mode) is True]}
            self._backend.readiness(payload)
            if self._game_input is not None:
                self._game_input.load()
            LOGGER.info("worker initialized: id=%s provider=%s protocol=3 readyModes=%s",
                        self._config.worker_id, self._provider.name, payload["readyModes"])
            return self._poll_ready(max_jobs=max_jobs, max_polls=max_polls)
        finally:
            try:
                self._backend.readiness({**payload, "readyModes": []})
            except (BackendUnavailable, BackendRejected):
                LOGGER.warning("readiness withdrawal unavailable; server freshness deadline remains active")

    def _poll_ready(self, *, max_jobs: int | None = None, max_polls: int | None = None) -> int:
        processed = 0
        polls = 0
        backoff = self._config.poll_interval_seconds
        while not self._stopping.is_set():
            if max_polls is not None and polls >= max_polls:
                break
            polls += 1
            prefer_generation = self._last_was_game_input
            self._last_was_game_input = False
            if self._game_input is not None and not prefer_generation:
                try:
                    if self._game_input.poll():
                        self._last_was_game_input = True
                        processed += 1
                        if max_jobs is not None and processed >= max_jobs:
                            break
                        continue
                except (BackendUnavailable, BackendRejected, LeaseLost):
                    # Independent feature: generation/analysis can keep polling.
                    LOGGER.warning("game input correction backend unavailable")
            # A sustained free-correction queue must not starve paid generation.
            if self._analysis is not None and not prefer_generation:
                analysis = self._poll_analysis()
                if analysis == "ran":
                    backoff = self._config.poll_interval_seconds
                    processed += 1
                    if max_jobs is not None and processed >= max_jobs:
                        break
                    continue
                if analysis == "unavailable":
                    self._sleep(backoff)
                    backoff = min(backoff * 2, 60.0)
                    continue
            try:
                job = self._backend.claim()
            except BackendUnavailable as error:
                LOGGER.warning("claim failed, backing off %.1fs: %s", backoff, error)
                self._sleep(backoff)
                backoff = min(backoff * 2, 60.0)
                continue
            except BackendRejected as error:
                # Bad credentials or a contract violation: retrying in a tight
                # loop would just hammer the backend.
                LOGGER.error("claim rejected: %s", error)
                self._sleep(max(self._config.poll_interval_seconds, 5.0))
                continue
            backoff = self._config.poll_interval_seconds

            if job is None:
                self._sleep(self._config.poll_interval_seconds)
                continue

            outcome = self._run_job(job)
            processed += 1
            LOGGER.info("job %s finished: %s %s", job.job_id, outcome.kind, outcome.detail)
            if max_jobs is not None and processed >= max_jobs:
                break
        LOGGER.info("worker stopped after %d job(s)", processed)
        return processed

    # -------------------------------------------------------------- analysis

    def _poll_analysis(self) -> str:
        """Try the cheap photo analysis queue first: ``ran``, ``idle``, ``unavailable`` or ``rejected``.

        A rejected claim (bad credentials, or a backend without the analysis
        API yet) must not stop GLB generation, so it falls through to the
        generation claim; it is logged once per streak, not once per poll.
        """
        assert self._analysis is not None
        try:
            job = self._analysis.client.claim()
        except BackendUnavailable as error:
            LOGGER.warning("analysis claim failed, backing off: %s", error)
            return "unavailable"
        except BackendRejected as error:
            if not self._analysis_rejected_logged:
                LOGGER.error("analysis claim rejected (generation continues): %s", error)
                self._analysis_rejected_logged = True
            return "rejected"
        self._analysis_rejected_logged = False
        if job is None:
            return "idle"
        outcome = self._analysis.run(job)
        LOGGER.info("analysis job %s finished: %s %s", job.job_id, outcome.kind, outcome.detail)
        return "ran"

    # ------------------------------------------------------------------- job

    def _run_job(self, job: ClaimedJob) -> _Outcome:
        heartbeat = Heartbeat(
            self._backend, job.job_id, self._config.heartbeat_interval_seconds,
            stages=STAGES, initial="PREPROCESSING",
        )
        trace = JobTrace(job, self._provider.name, self._clock)
        trace.claimed()
        deadline = self._clock() + self._config.job_timeout_seconds
        heartbeat.start()
        try:
            outcome = self._execute(job, heartbeat, deadline, trace)
        except LeaseLost:
            # Someone else owns this job now. Say nothing: a `fail` here would
            # be rejected at best and corrupt the new attempt at worst.
            LOGGER.warning("lease lost for job %s; abandoning without a report", job.job_id)
            outcome = _Outcome("abandoned", "lease lost")
        except JobCancelled:
            LOGGER.info("job %s cancelled by user; abandoning", job.job_id)
            outcome = _Outcome("cancelled")
        except (ContentError, MeshRejected, RejectedOutput, storage.ChecksumMismatch,
                storage.PayloadTooLarge, MeshError, TemplateFailed, FishRejected) as error:
            outcome = self._report_failure(job, heartbeat, error, retryable=False, trace=trace)
        except (JobTimeout, ProviderError, storage.StorageError, BackendUnavailable, UnsupportedMode) as error:
            outcome = self._report_failure(job, heartbeat, error, retryable=True, trace=trace)
        except Exception as error:  # provider crash, unexpected library fault
            LOGGER.exception("unexpected failure on job %s", job.job_id)
            outcome = self._report_failure(job, heartbeat, error, retryable=True, trace=trace)
        finally:
            heartbeat.stop()
            self._backend.clear_lease()
        if outcome.kind in {"abandoned", "cancelled"}:  # completed/failed log their own line
            trace.finished(outcome.kind)
        return outcome

    def _execute(
        self, job: ClaimedJob, heartbeat: Heartbeat, deadline: float, trace: JobTrace
    ) -> _Outcome:
        mode = require_known_mode(job)
        if job.job_type == "IMAGE_TO_FISH":
            return self._execute_fish(job, heartbeat, deadline, trace)
        timings: dict[str, float] = {}

        heartbeat.beat("PREPROCESSING")
        heartbeat.check()
        started = self._clock()
        views, input_info = self._download_inputs(job, trace)
        # A lone FRONT image is the garage drawing: read it before the GPU
        # runs, so an empty board fails fast and the fallback has its design.
        drawing, drawing_info = (None, {"drawingCutout": "not-used-for-photo"}) if mode == "REALISTIC_PHOTO" else self._read_drawing(views)
        timings["downloadSeconds"] = round(self._clock() - started, 3)
        self._check_deadline(deadline, heartbeat)

        # 정면 + 옆면: 같은 차인지 · 잘리거나 가려지지 않았는지 먼저 본다 (아니면 INPUT_VIEW_MISMATCH, GPU 를 쓰지 않음)
        trace.enter("VIEW_CHECK")
        if mode == "GAME_DESIGN":
            view_report = require_game_views(views)
        elif mode == "REALISTIC_PHOTO":
            # Photo foreground/crop checks run in the provider before shape
            # inference. User confirms multi-view identity at admission.
            view_report = ViewReport(True, metrics={"policy":"photo-input-v2", "semanticIdentity":"NOT_VERIFIED"})
        else:
            view_report = require_consistent(views, self._saliency_for(views))
        # 같은 입력 + 같은 설정 = 같은 제작 id · 같은 seed (다시 불러와도 같은 몸통).
        # 생성 모드는 넣지 않는다: 지금은 모든 모드가 같은 파이프라인이라 같은 입력이면 같은 몸통이어야 한다.
        params = dataclasses.replace(GenerationParams.from_config(self._config), generation_mode=mode,
                                     checkpoint=lambda: self._check_deadline(deadline, heartbeat))
        build, seed = build_id((item.checksum for item in job.inputs), job.profile_code, params.as_metadata(), VIEW_CHECK_VERSION)
        if self._config.seed_per_input:
            params = dataclasses.replace(params, seed=seed)

        heartbeat.beat("GENERATING")
        trace.enter("GENERATE")
        started = self._clock()
        with gpu_share.busy():  # the NPC relay on this PC steps aside while the GPU is ours
            generated = self._provider.generate(views, params)
        timings["generateSeconds"] = round(self._clock() - started, 3)
        heartbeat.check()
        self._check_deadline(deadline, heartbeat)

        # STYLING marks the point where photo colour has been transferred onto
        # the vertices (the Hunyuan provider does it inside `generate`, because
        # it needs the cut-out images it already prepared).
        heartbeat.beat("STYLING")

        trace.enter("QUALITY_GATE")
        started = self._clock()
        generated, body_info = self._choose_body(job, generated, drawing, single_view=len(views) == 1)
        timings["qualitySeconds"] = round(self._clock() - started, 3)

        trace.enter("NORMALIZE")
        started = self._clock()
        if mode in ("GAME_DESIGN", "REALISTIC_PHOTO"):
            mesh, dimensions = self._normalize_game(job, generated.mesh)
        else:
            mesh, dimensions = normalize_vehicle(
                generated.mesh, self._config.target_car_length_m,
                max_width_ratio=self._config.max_width_ratio,
            )
        timings["normalizeSeconds"] = round(self._clock() - started, 3)
        heartbeat.beat("OPTIMIZING")
        heartbeat.check()

        trace.enter("CONVENTION_CHECK")
        violations = assert_conventions(mesh, target_length_m=dimensions.length_m if mode in ("GAME_DESIGN", "REALISTIC_PHOTO") else self._config.target_car_length_m)
        if violations:
            raise MeshRejected("; ".join(violations))
        # 좌우 대칭: 모델 몸통은 _choose_body 에서 이미 걸렀다. 여기는 내보낼 몸통의 마지막 안전장치
        asymmetry = symmetry_error(mesh)
        if mode == "LEGACY" and asymmetry > MAX_ASYMMETRY:
            raise MeshRejected(f"body is not left/right symmetric (error {asymmetry:.3f} > {MAX_ASYMMETRY})")
        body_info["symmetryError"] = round(asymmetry, 4)
        body_info["viewCheck"] = view_report.as_metadata()
        body_info["buildId"] = build
        body_info["seed"] = params.seed

        trace.enter("COLOR")
        colors, color_info = self._final_colors(job, generated, drawing)

        trace.enter("EXPORT")
        paint = self._paint_weights(generated, mesh)
        vehicle_extras: dict[str, Any] = {
            "contract": GLB_CONTRACT,
            "wheels": "embedded",
            "body": generated.body_source,
        }
        if mode == "REALISTIC_PHOTO":
            vehicle_extras.update(generationMode=mode, materialMode=generated.metadata.get("materialMode", "vertex-color-projection-v2"))
        if paint is not None:
            vehicle_extras["appearance"] = appearance_extras()
        # A model body's wheels are fused into it: mark them so the game can swap in stable default wheels.
        # The template body already carries the default wheels, so it needs no mask.
        zone = wheel_zone(mesh) if generated.body_source == "model" and mode == "LEGACY" else None
        if zone is not None:
            vehicle_extras["wheelMask"] = zone.as_extras()
        glb = export_color_glb(mesh, colors, extras={"seoulislandVehicle": vehicle_extras}, paint_weights=paint,
                               wheel_mask=zone.mask if zone is not None and zone.ok else None)

        # The bytes are what the backend, the viewer and the physics engine
        # see. A GLB that fails here is never uploaded, so it can never be
        # saved, driven or listed.
        trace.enter("GLB_CHECK")
        glb_report = inspect_glb(glb, (job.vehicle_template or {}).get("limitConfig"))
        if colors is not None and not glb_report.vertex_colors:
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "colours were produced but the GLB carries no COLOR_0")
        if paint is not None and glb_report.primary_paint != "vertex-weight-v1":
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "paint weights were produced but the GLB declares no paint contract")

        # Same colours as the GLB, so the list thumbnail shows the same car.
        trace.enter("THUMBNAIL")
        started = self._clock()
        thumbnail_colors = colors
        if mode == "REALISTIC_PHOTO" and generated.metadata.get("materialMode") == "hunyuan-paint-albedo-v1":
            try:
                thumbnail_colors = srgb_to_linear(np.asarray(mesh.visual.to_color().vertex_colors)[:, :3] / 255.0)
                color_info["thumbnailMode"] = "uv-texture-vertex-sampling"
            except Exception:
                color_info["thumbnailMode"] = "unavailable-grey"
        png = render_thumbnail(mesh, vertex_colors=thumbnail_colors, stylize=False) if mode == "REALISTIC_PHOTO" else render_thumbnail(mesh, vertex_colors=colors)
        timings["thumbnailSeconds"] = round(self._clock() - started, 3)
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("VALIDATING")
        heartbeat.check()
        trace.enter("UPLOAD")
        model_file_id = storage.upload(
            job.model_upload, glb, timeout=self._config.http_timeout_seconds
        )
        thumbnail_file_id = storage.upload(
            job.thumbnail_upload, png, timeout=self._config.http_timeout_seconds
        )

        payload: dict[str, Any] = {
            "modelFileId": model_file_id,
            "thumbnailFileId": thumbnail_file_id,
            "polygonCount": int(len(mesh.faces)),
            "fileSizeBytes": int(len(glb)),
            **dimensions.as_payload(),
            "metadata": {
                **generated.metadata,
                "workerId": self._config.worker_id,
                "attemptCount": job.attempt_count,
                "jobType": job.job_type,
                "generationMode": mode,
                "modePipeline": MODE_PIPELINE[mode],
                "requestedModel": job.model_name,
                "requestedModelVersion": job.model_version,
                "vehicleTemplate": _reference(job.vehicle_template),
                "styleProfile": _reference(job.style_profile),
                "targetLengthM": self._config.target_car_length_m,
                "normalizeScaleFactor": round(dimensions.scale_factor, 6),
                "conventions": "y-up;front=+z;floor=y0;units=m",
                "thumbnailBytes": int(len(png)),
                "inputs": input_info,
                **drawing_info,
                **body_info,
                **color_info,
                **glb_report.as_metadata(),
                **timings,
            },
        }
        # Silence the heartbeat thread first: a ping arriving after `complete`
        # would be a liveness report for a job that is already finished.
        heartbeat.stop()
        trace.enter("COMPLETE")
        response = self._backend.complete(job.job_id, payload)
        trace.finished(
            "completed",
            backendStatus=response.get("status"),
            validation=response.get("validationStatus"),
            triangles=glb_report.triangle_count,
            glbBytes=glb_report.size_bytes,
        )
        return _Outcome(
            "completed",
            f"status={response.get('status')} validation={response.get('validationStatus')}",
        )

    # ---------------------------------------------------------------- fish

    def _execute_fish(
        self, job: ClaimedJob, heartbeat: Heartbeat, deadline: float, trace: JobTrace
    ) -> _Outcome:
        """FISH profile: same queue, lease and upload path; fish post-processing instead of the car's.

        No wheel mask, chassis, paint mask or vehicle quality gate. The mesh is
        normalised head = +X, checked for left/right symmetry and shipped as
        a detail LOD (model upload) and a world LOD (``lod`` upload).
        """
        timings: dict[str, float] = {}
        limits_config = job.profile.get("limitConfig") if isinstance(job.profile.get("limitConfig"), dict) else {}
        limits = FishLimits.from_config(limits_config)

        heartbeat.beat("PREPROCESSING")
        heartbeat.check()
        started = self._clock()
        views, input_info = self._download_inputs(job, trace)
        timings["downloadSeconds"] = round(self._clock() - started, 3)
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("GENERATING")
        trace.enter("GENERATE")
        started = self._clock()
        with gpu_share.busy():
            generated = self._provider.generate(views, GenerationParams.from_config(self._config))
        timings["generateSeconds"] = round(self._clock() - started, 3)
        heartbeat.check()
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("OPTIMIZING")
        trace.enter("FISH_POSTPROCESS")
        started = self._clock()
        target = float(job.content.get("displayLengthM") or DEFAULT_FISH_LENGTH_M)
        species = job.content.get("contentKey")
        result = process_fish(generated.mesh, limits, target_length_m=target,
                              head_hint=job.content.get("headHint"), species_code=species)
        timings["fishSeconds"] = round(self._clock() - started, 3)

        trace.enter("GLB_CHECK")
        detail_report = inspect_glb(result.detail.glb, limits_config)
        world_limits = {**limits_config, "budget": {**(limits_config.get("budget") or {}),
                                                    "maxFileSizeBytes": limits.world_max_bytes,
                                                    "maxPolygonCount": limits.world_max_polygons}}
        inspect_glb(result.world.glb, world_limits)

        trace.enter("THUMBNAIL")
        png = render_thumbnail(result.mesh)
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("VALIDATING")
        heartbeat.check()
        trace.enter("UPLOAD")
        timeout = self._config.http_timeout_seconds
        model_file_id = storage.upload(job.model_upload, result.detail.glb, timeout=timeout)
        thumbnail_file_id = storage.upload(job.thumbnail_upload, png, timeout=timeout)
        lod_file_id = None
        if job.lod_upload is not None:
            lod_file_id = storage.upload(job.lod_upload, result.world.glb, timeout=timeout)

        payload: dict[str, Any] = {
            "modelFileId": model_file_id,
            "thumbnailFileId": thumbnail_file_id,
            "polygonCount": result.detail.polygon_count,
            "fileSizeBytes": len(result.detail.glb),
            **result.dimensions_payload(),
            "metadata": {
                **generated.metadata,
                "workerId": self._config.worker_id,
                "attemptCount": job.attempt_count,
                "jobType": job.job_type,
                "profile": job.profile_code,
                "requestedModel": job.model_name,
                "requestedModelVersion": job.model_version,
                "content": {key: job.content.get(key) for key in ("contentKey", "promptVersion") if job.content.get(key)},
                "inputs": input_info,
                **result.as_metadata(),
                **detail_report.as_metadata(),
                **timings,
            },
        }
        if lod_file_id is not None:
            payload["lodFileId"] = lod_file_id
            payload["lodPolygonCount"] = result.world.polygon_count
            payload["lodFileSizeBytes"] = len(result.world.glb)
        heartbeat.stop()
        trace.enter("COMPLETE")
        response = self._backend.complete(job.job_id, payload)
        trace.finished("completed", backendStatus=response.get("status"),
                       validation=response.get("validationStatus"), profile=job.profile_code)
        return _Outcome("completed",
                        f"status={response.get('status')} validation={response.get('validationStatus')}")

    # ---------------------------------------------------------- body/colour

    def _normalize_game(self, job: ClaimedJob, mesh: Any) -> tuple[Any, Any]:
        """Uniform fit to the existing technical envelope, never car proportions."""
        result, size = normalize_vehicle(mesh, self._config.target_car_length_m, preserve_proportions=True)
        bounds = resolve_limits((job.vehicle_template or {}).get("limitConfig"))["bounds"]
        factor = 1.0
        for key, extent in (("widthM", size.width_m), ("heightM", size.height_m), ("lengthM", size.length_m)):
            maximum = (bounds.get(key) or {}).get("max")
            if maximum is not None and extent > 0:
                factor = min(factor, float(maximum) / extent)
        if factor < 1:
            result, size = normalize_vehicle(mesh, self._config.target_car_length_m * factor, preserve_proportions=True)
        return result, size

    @staticmethod
    def _paint_weights(generated: GeneratedMesh, mesh: Any) -> Any:
        """Exact primary-paint weights, or None (no contract) for anything but the template car.

        A free-form provider mesh has no part labels, so it never gets weights:
        recolouring it would mean guessing the body from colour or shape.
        """
        weights = generated.paint_weights
        if generated.body_source != "template" or weights is None:
            return None
        if len(weights) != len(mesh.vertices):
            LOGGER.warning("paint weights (%d) do not match the mesh (%d vertices); no paint contract",
                           len(weights), len(mesh.vertices))
            return None
        return weights

    def _read_drawing(self, views: dict[str, Any]) -> tuple[Drawing | None, dict[str, Any]]:
        """The garage drawing when the job is a lone FRONT image, else best effort.

        A lone drawing with nothing on it is the player's fault and fails now
        (`INPUT_DRAWING_EMPTY`). For multi-view photo jobs the FRONT image is
        only a source for the body colour, so an unreadable one is not fatal.
        """
        front = views.get("FRONT")
        if front is None:
            return None, {}
        try:
            drawing = read_drawing(front)
        except EmptyDrawing as error:
            if len(views) == 1:
                raise DrawingRejected(f"no car found in the drawing: {error}") from error
            return None, {"drawingCutout": "unreadable"}
        return drawing, drawing.as_metadata()

    def _saliency_for(self, views: dict[str, Any]) -> Any:
        """U2Net (PHOTO_SEGMENTER) for a FRONT + side job; single images never need it."""
        if not ("FRONT" in views and ("LEFT" in views or "RIGHT" in views)):
            return None
        if not self._view_saliency_loaded:
            self._view_saliency_loaded = True
            self._view_saliency = make_saliency(self._config.photo_segmenter)
        return self._view_saliency

    def _choose_body(
        self, job: ClaimedJob, generated: GeneratedMesh, drawing: Drawing | None, *, single_view: bool
    ) -> tuple[GeneratedMesh, dict[str, Any]]:
        """Keep a free-form mesh that reads as a car; otherwise switch to the template."""
        if job.generation_mode in ("GAME_DESIGN", "REALISTIC_PHOTO") and generated.body_source == "model":
            return generated, {"bodySource": "model", "fallbackUsed": False,
                               "qualityGate": {"skipped": "free-form-game-design" if job.generation_mode == "GAME_DESIGN" else "native-photo-geometry"}}
        if generated.body_source == "template":
            return generated, {
                "bodySource": "template",
                "fallbackUsed": False,
                "qualityGate": {"passed": True, "skipped": "template-body"},
            }
        side = None
        if single_view and drawing is not None:
            side = drawing.facing_left_as(generated.metadata.get("drawingFront"))
        report = evaluate(generated.mesh, side, side_view=single_view)
        if report.passed:
            # 좌우 비대칭(한쪽만 있거나 찌그러진 몸통)도 모델 품질 실패다: 작업을 실패시키지 않고 템플릿 차로 대체한다
            normalized, size = normalize_vehicle(
                generated.mesh, self._config.target_car_length_m, max_width_ratio=self._config.max_width_ratio)
            asymmetry = symmetry_error(normalized)
            # 길이를 맞춘 뒤 템플릿 크기 한도(GLB 검사와 같은 값)를 넘는 몸통도 모델 품질 실패: 짧고 높은 차는
            # 4.3 m 로 늘리면 2.8 m 를 넘어 OUTPUT_BOUNDS_INVALID 로 작업 전체가 실패했다
            bounds = resolve_limits((job.vehicle_template or {}).get("limitConfig"))["bounds"]
            out_of_bounds = [
                label for label, value in (("widthM", size.width_m), ("heightM", size.height_m))
                if not float((bounds.get(label) or {}).get("min", -np.inf)) <= value
                <= float((bounds.get(label) or {}).get("max", np.inf))]
            if asymmetry <= MAX_ASYMMETRY and not out_of_bounds:
                return generated, {"bodySource": "model", "fallbackUsed": False, "qualityGate": report.as_metadata()}
            failures = [*report.failures, *(["ASYMMETRIC"] if asymmetry > MAX_ASYMMETRY else []),
                        *(["OUT_OF_BOUNDS"] if out_of_bounds else [])]
            report = dataclasses.replace(
                report, passed=False, failures=failures, checks=[*report.checks, "symmetry", "bounds"],
                metrics={**report.metrics, "symmetryError": round(asymmetry, 4),
                         "widthM": round(size.width_m, 3), "heightM": round(size.height_m, 3)})

        # A model fault, not the player's: say so in the log and the metadata,
        # and give them a car that is unmistakably a car, in their design.
        LOGGER.warning(
            "job %s: generated mesh failed the vehicle quality gate (%s); using the template car",
            job.job_id, ",".join(report.failures),
        )
        design = side is not None and self._config.include_color
        try:
            car = build_template_car(side or drawing, design=design, shape=side is not None)
        except Exception as error:  # deterministic code: any failure is a bug
            raise TemplateFailed(f"template car could not be built: {type(error).__name__}: {error}") from error
        # The rejected model's colour fields describe a mesh nobody will see.
        metadata = {key: value for key, value in generated.metadata.items() if not key.startswith("color")}
        metadata.update(car.metadata())
        metadata["vertexCount"] = int(len(car.mesh.vertices))
        metadata["faceCount"] = int(len(car.mesh.faces))
        fallback = GeneratedMesh(
            mesh=car.mesh, metadata=metadata,
            vertex_colors=car.linear_colors if self._config.include_color else None,
            body_source="template",
            paint_weights=car.paint_weights,
        )
        return fallback, {
            "bodySource": "template",
            "fallbackUsed": True,
            "fallbackReason": "MODEL_QUALITY",
            "fallbackDesign": "drawing" if design else "main-color",
            "qualityGate": report.as_metadata(),
        }

    def _final_colors(
        self, job: ClaimedJob, generated: GeneratedMesh, drawing: Drawing | None
    ) -> tuple[Any, dict[str, Any]]:
        """Palette-reduced linear colours for the GLB and thumbnail, plus how they were made.

        Grey is only ever the result of `INCLUDE_COLOR=false` with a provider
        that returned no colours. Any other path that would end up grey
        paints the drawing's main colour instead and records why.
        """
        palette_config = (job.style_profile or {}).get("paletteConfig")
        palette_config = palette_config if isinstance(palette_config, dict) else None

        colors = generated.vertex_colors
        if job.generation_mode == "REALISTIC_PHOTO":
            if generated.metadata.get("materialMode") == "hunyuan-paint-albedo-v1":
                return None, {"colorMode":"uv-albedo-texture", "paletteMode":"not-applied-photo", "pbrReconstruction":False}
            if colors is None or len(colors) != len(generated.mesh.vertices) or not np.isfinite(colors).all():
                from .photo_input import PhotoInputError
                raise PhotoInputError("INPUT_PHOTO_COLOR_UNAVAILABLE", "사진의 색 정보를 적용하지 못했습니다. 다른 사진을 사용해 주세요.")
            return np.asarray(colors,dtype=np.float32), {"colorMode":"photo-projection", "paletteMode":"not-applied-photo", "pbrReconstruction":False}
        reason = None
        if colors is not None and len(colors) != len(generated.mesh.vertices):
            reason = "vertex-count-mismatch"
            colors = None

        if generated.body_source == "template" and colors is not None:
            colors, palette = snap_colors(colors, palette_config)
            mode = "template-design" if generated.metadata.get("templateDesign", True) else "template-main-color"
            return colors, {"colorMode": mode, **palette}

        if colors is not None:
            # Projected drawing colours come back muddy (outline and edge bleed);
            # reduce them to the island palette the style profile describes.
            colors, palette = stylize_colors(colors, palette_config)
            return colors, {"colorMode": generated.metadata.get("colorMode", "photo-projection"), **palette}

        if not self._config.include_color:
            return None, {"colorMode": "disabled"}
        reason = reason or generated.metadata.get("colorSkippedReason") or "provider returned no colours"
        LOGGER.warning("job %s: no usable vertex colours (%s); painting the main colour", job.job_id, reason)
        main = drawing.main_srgb if drawing is not None else DEFAULT_BODY_SRGB
        colors = np.tile(srgb_to_linear(np.asarray(main, dtype=np.float64)), (len(generated.mesh.vertices), 1))
        colors, palette = snap_colors(colors, palette_config)
        return colors, {"colorMode": "main-color", "colorFallbackReason": reason, **palette}

    # -------------------------------------------------------------- plumbing

    def _download_inputs(
        self, job: ClaimedJob, trace: JobTrace
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        if not job.inputs:
            raise ContentError("job carries no input images")
        if not any(item.view_role == "FRONT" for item in job.inputs):
            raise ContentError("a FRONT view is required to generate a vehicle")
        views: dict[str, Any] = {}
        info: dict[str, Any] = {}
        for item in job.inputs:
            trace.enter("DOWNLOAD")
            data = storage.download(
                item.download_url,
                item.checksum or None,
                self._config.max_input_bytes,
                timeout=self._config.http_timeout_seconds,
            )
            trace.enter("INPUT_CHECK")
            options = {"normalize_colors": True} if job.generation_mode == "REALISTIC_PHOTO" else {}
            prepared = prepare_image(data, item.mime_type, max_bytes=self._config.max_input_bytes, **options)
            views[item.view_role] = prepared.image
            # Shape only — never the pixels, never the URL.
            info[item.view_role] = prepared.as_metadata()
        return views, info

    def _check_deadline(self, deadline: float, heartbeat: Heartbeat) -> None:
        heartbeat.check()
        if self._clock() > deadline:
            raise JobTimeout(
                f"job exceeded {self._config.job_timeout_seconds:.0f}s budget"
            )

    def _report_failure(
        self,
        job: ClaimedJob,
        heartbeat: Heartbeat,
        error: Exception,
        *,
        retryable: bool,
        trace: JobTrace | None = None,
    ) -> _Outcome:
        code = getattr(error, "code", None) or _code_for(error)
        message = failures.user_message(code, f"{type(error).__name__}: {error}")
        stage = trace.stage if trace is not None else None
        if retryable and job.attempt_count >= self._config.max_system_retries:
            # The backend owns the budget, but asking for a retry it cannot
            # grant only delays the user's error message by one round trip.
            LOGGER.warning(
                "job %s already used %d/%d system attempts; reporting as terminal",
                job.job_id,
                job.attempt_count,
                self._config.max_system_retries,
            )
            retryable = False
        LOGGER.error(
            "job %s failed (%s, retryable=%s): %s", job.job_id, code, retryable, error
        )
        if trace is not None:
            trace.finished("failed", errorCode=code, retryable=retryable)
        if heartbeat.lease_lost.is_set():
            LOGGER.warning("lease already lost; skipping the failure report")
            return _Outcome("abandoned", "lease lost")
        heartbeat.stop()
        try:
            response = self._backend.fail(job.job_id, code, message, retryable, stage=stage)
        except LeaseLost:
            return _Outcome("abandoned", "lease lost while reporting failure")
        except (BackendUnavailable, BackendRejected) as report_error:
            LOGGER.error("could not report failure for %s: %s", job.job_id, report_error)
            return _Outcome("failed", f"{code} (report lost)")
        return _Outcome(
            "failed", f"{code} status={response.get('status')} attempts={response.get('attemptCount')}"
        )


def _reference(entry: dict[str, Any]) -> dict[str, Any] | None:
    """Keep only the lineage fields; shader/material blobs are the backend's."""
    if not entry:
        return None
    return {"code": entry.get("code"), "version": entry.get("version")}


def _ms(seconds: float) -> int:
    return int(round(seconds * 1000))


def _field(value: Any) -> str:
    """One log token: no spaces, so `key=value` stays splittable."""
    if value is None:
        return "-"
    return str(value).replace(" ", "_")


def _code_for(error: Exception) -> str:
    if isinstance(error, MeshRejected):
        return "MESH_CONVENTION_VIOLATION"
    if isinstance(error, TemplateFailed):
        return "VEHICLE_TEMPLATE_FAILED"
    if isinstance(error, MeshError):
        return "MESH_INVALID"
    if isinstance(error, JobTimeout):
        return "JOB_TIMEOUT"
    if isinstance(error, storage.ChecksumMismatch):
        return "INPUT_CHECKSUM_MISMATCH"
    if isinstance(error, storage.PayloadTooLarge):
        return "INPUT_TOO_LARGE"
    if isinstance(error, storage.StorageError):
        return "STORAGE_UNAVAILABLE"
    if isinstance(error, BackendUnavailable):
        return "BACKEND_UNAVAILABLE"
    return "WORKER_INTERNAL_ERROR"
