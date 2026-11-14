# Game design input correction

`GAME_DESIGN` captures the original source(s), uploads through the existing
metadata stripping/finalization path and offers optional zero-cost correction.
The user explicitly selects each original or corrected file before the normal
generation submission. `generation_job_inputs.file_id` is the selected source;
`vehicle_input_corrections` links the original and resulting file IDs, request
key, implementation version and terminal state. Shared GLBs are untouched.

The existing photo-style queue requires an already owned vehicle/template and
returns customization candidates. It cannot represent this before-generation
input suggestion. This small separate zero-cost queue reuses worker service
authentication, clean-upload ownership, object storage and file retention;
generation's paid queue/retry/cancel/refund code is unchanged.

The existing rounded chassis/flat palette (`drawing3d/chassis.js`, `look.js`)
inform a fixed prompt. An SDXL ControlNet image-to-image model uses Canny edges
and low denoising strength. This is generative correction, not a browser filter.
It does not promise preservation of all details, colours or silhouettes. Compare
before selecting. Animal/fish/robot vehicles do not require wheels or car ratios.
The existing downstream 3D technical limits remain in effect. GAME_DESIGN uses
uniform fitting to that envelope, without the legacy car width stretching,
symmetry template replacement, small-component removal or inferred wheel-zone
replacement. Its generation build ID records `freeform-game-v1`. LEGACY keeps
the previous policy. Extremely thin/tall assets can still fail required bounds.
Multiple GAME_DESIGN views check only for nonempty input, without passenger-car
aspect/colour heuristics. The confirmation screen requires the user to confirm
that the inputs depict one subject. Metadata explicitly records semantic
identity as NOT_VERIFIED; no classifier accuracy is claimed.

## Dependencies and startup (not executed in this change)

Use the existing GPU worker Python environment and `requirements-gpu.txt`
(diffusers 0.31.0, transformers 4.46.3, torch CUDA, OpenCV). Provision reviewed
local diffusers-format weights for `stabilityai/stable-diffusion-xl-base-1.0`
and compatible `diffusers/controlnet-canny-sdxl-1.0`. Review their licenses and
disk/VRAM needs before provisioning. No weights enter Git. The implementation
uses the official `StableDiffusionXLControlNetImg2ImgPipeline`, `ControlNetModel`
and `callback_on_step_end` interfaces:
https://huggingface.co/docs/diffusers/v0.31.0/api/pipelines/controlnet_sdxl

Set `GAME_INPUT_ENABLED=true`, `GAME_INPUT_SDXL_PATH` and
`GAME_INPUT_CONTROLNET_PATH` to administrator-provisioned local directories.
Set server `VEHICLE_INPUT_CORRECTION_ENABLED=true` only for an approved rollout.
The server also requires the existing V2 access policy. Defaults are OFF.
Only successfully loaded models poll the versioned correction endpoint. No
download occurs during request handling. Failure leaves correction unavailable
and does not disable existing 3D generation or vehicle editing. GPU inference,
memory/performance and visual quality require later GPU/user verification.

Alternatively set `GAME_INPUT_ONLY=true` and start the same module to run only
correction, without loading Hunyuan. This allows shape-model installation or
initialization failure to remain independent. Do not run duplicate GPU processes
with the same GPU/identity. Use the existing approved worker provisioning path.

One worker runs inference serially with generation. Admission requires a matching
ready poll within 20 seconds, permits one active request per player, at most two
requests/minute/player and eight active requests globally. No coins are reserved.
The durable request deadline is 180 seconds; worker inference checkpoint budget
is 150 seconds. Cancellation/deadline fence completion so late results cannot
become a selected input. Output is a fully decoded 768×768 PNG, at most 3 MB.
Output inherits source retention expiry. Original files are never overwritten.
Expired jobs become TIMEOUT on polling/admission or the 15-second recovery task;
no paid jobs are abandoned.

Disable by setting `VEHICLE_INPUT_CORRECTION_ENABLED=false` and standard restart.
The additive tables can remain through application rollback; never edit an
applied migration. Source/result uploads retain the existing file purge policy.
The additive `vehicle_input_correction_query_indexes` migration indexes active
deadlines and per-player admission history for the public rollout.
No actual model initialization or inference was performed during implementation.
