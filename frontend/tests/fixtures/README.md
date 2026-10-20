# Vehicle GLB fixtures

Tiny box "cars" written by the AI worker's own exporter
(`ai-worker/seoulisland_worker/photo_colors.py` `export_color_glb`), so the
frontend tests read exactly the container the worker uploads.

| File | COLOR_0 | Scene `extras.seoulislandVehicle.wheels` |
|---|---|---|
| `vehicle-v2-colored.glb` | blue body `#5aa9e6`, dark lower half `#2b2b33` (linear) | `embedded` |
| `vehicle-v2-body-only.glb` | same | `template` |
| `vehicle-legacy.glb` | none | none (a GLB saved before the contract) |

Regenerate from `ai-worker/` with the snippet in the MR that added them
(build a box, `srgb_to_linear` the two crayons, `export_color_glb(mesh, colors, extras=...)`).
