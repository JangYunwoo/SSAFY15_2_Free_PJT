# Photo input and rendering policy v2

This changes **new REALISTIC_PHOTO generation**, not saved GLBs. Existing
LEGACY behaviour and old unmarked assets retain their previous renderer.
GPU/model initialization, inference speed, original likeness, material quality
and user satisfaction have not been verified by this implementation work.

## Findings and implementation

Two concrete colour-changing paths existed: worker `_final_colors` applied the
island palette to photos, and client `toonify` softened vertex colours/replaced
all source materials. The game shader also adds warm/day/dusk grading. These
are plausible contributors to the reported brown cast; the original user's
GPU result was not reproduced or inspected, so no single cause is asserted.

Photo v2 converts supplied ICC profiles to sRGB before RGBA conversion (Pillow
LittleCMS, including CMYK input), preserves alpha and orientation, and rejects
invalid profiles explicitly. Missing profiles are recorded as sRGB-assumed.
The CPU foreground stage uses supplied alpha or the existing U2Net remover;
an almost opaque mask is not treated as successful removal. Under 1.5% or 64
foreground pixels is insufficient, over 98% indicates removal failure, and
contact with two image edges asks for more margin. These are observable input
heuristics, not a vehicle classifier or identity/likeness score. The edge rule
keeps the earlier two-edge intake policy; its name/message describes uncertainty.

Shape inference runs only after these checks. Photo mode does not use drawing
heading inference, an invented mirrored photo, car-width distortion, symmetry
template replacement or guessed wheel-zone removal. It fits the existing
technical size envelope uniformly; the same parser/security/mesh/texture limits
still apply. A single input is a side view, with the subject's front at image
left (+Z). Heading is recorded as unverified. Unseen geometry remains inferred.

Colour projection uses eroded high-alpha support and premultiplied sampling so
transparent background RGB cannot bleed into observed surface colour. It keeps
linear colours without the game palette. Unseen surface colour is explicitly
nearest-observed estimation, not an observation of the back of the subject.

New GLBs declare the photo mode/material policy in scene extras. Preview,
local game and remote vehicles use the common loader: it preserves source PBR
parameters/UV/maps/linear colours, adds the existing horizon transform and skips
synthetic colour grading. World lighting can still alter visible colour. A
software thumbnail also skips palette softening; UV thumbnails approximate the
texture using vertex samples and record that limitation.

## Optional albedo texture model

`PHOTO_TEXTURE_ENABLED=false` (default) uses measured photo colour projection.
With `PHOTO_TEXTURE_ENABLED=true` and `PHOTO_TEXTURE_PATH` pointing to a locally
provisioned Hunyuan3D-2 model directory, the worker calls the actual
`Hunyuan3DPaintPipeline.from_pretrained(local_path, subfolder=...)` and
`pipeline(mesh, image=reference)` APIs. Required local subfolders are
`hunyuan3d-delight-v2-0` and `hunyuan3d-paint-v2-0-turbo`, each containing its
diffusers model index and weights. Missing files are refused before CUDA imports
or a Hub download. Failed texture initialization disables that configured photo
capability while keeping the shape/game-design capability independent.
The pinned Delight/Paint diffusers pipelines expose step-end callbacks. The
adapter forwards the existing lease/cancel/deadline checkpoint at each step,
restores wrapped pipelines and offloads hooks on success or failure. Unsupported
callback layouts refuse readiness. Native rasterization is checked at stage
boundaries; no instant interruption of an individual CUDA kernel is claimed.

This is **albedo texture synthesis**. It does not reconstruct original metallic
or roughness parameters. The texture model uses the first input as one reference;
multiple images are used by the shape model, not claimed as calibrated texture
fusion. Unseen texture is model-estimated. Results label projection, UV texture
or unknown older provenance separately; template substitution keeps its existing
explicit note. Export retains native UV/materials instead of replacing them
with a flat vertex-colour material. No automatic paid regeneration is added.

Upstream API and build reference (checked against source HEAD
`f8db63096c8282cb27354314d896feba5ba6ff8a`):

- https://github.com/Tencent-Hunyuan/Hunyuan3D-2
- https://github.com/Tencent-Hunyuan/Hunyuan3D-2/blob/main/hy3dgen/texgen/pipelines.py

Prepare the existing GPU environment with `requirements-gpu.txt`, the reviewed
upstream checkout and local model files. In that checkout build/install
`hy3dgen/texgen/custom_rasterizer` and `hy3dgen/texgen/differentiable_renderer`
using upstream's setup instructions. Do not put weights in Git. Texture has
additional CUDA/VRAM requirements; no memory/performance claim is made until
the separately authorized GPU trial. No packages, weights or GPU jobs were
started for this implementation. Actual stopped-Pod installation is unverified.

## Multiple views and compatibility

For new V2 requests with more than one input, the confirmation screen asks the
user to declare that they depict one subject. Server admission requires a real
JSON boolean `sameSubjectConfirmed=true`, and persists it separately from model
reports. No automated identity accuracy is claimed. Missing/false/wrong-type
confirmation creates no generation job or charge. Old single-input and LEGACY
requests remain valid. Existing idempotent responses replay before this new
validation; confirmed/unconfirmed new bodies have distinct request hashes.
Recovery/retry preserve the persisted declaration and original input file IDs.

Migration `V20261114035124__vehicle_input_subject_confirmation.sql` adds one
nullable Boolean, without changing existing rows/migrations. NULL means unknown.
The previous application ignores the column; never reverse it with a destructive
rollback. Source data/retention, billing, cancellation and refund policy are
unchanged. Failed texture initialization does not silently use a mock or switch
to projection; projection has its own declared configuration. A worker capability/admission
gate controls availability before all-account release.

CPU fixtures verify mask failure categories, actual ICC conversion, background
colour isolation, unchanged linear values and real UV/GLB material retention.
Model interface tests inject doubles and do not establish actual Hunyuan Paint
initialization/inference or visual quality. Browser/manual screen checks are
reserved for the user.
