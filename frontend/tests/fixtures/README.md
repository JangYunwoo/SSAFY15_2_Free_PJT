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

`vehicle-v3-paint.glb` is the same box written with the v3 paint contract:
scene `extras.seoulislandVehicle = { contract: "seoulisland-vehicle-v3", wheels: "embedded",
appearance: { version: 1, primaryPaint: { kind: "vertex-weight-v1", attribute: "_SI_PAINT_0" } } }`
and a `_SI_PAINT_0` SCALAR FLOAT mask: 1 on the four upper (blue `#5aa9e6`) vertices,
0 on the four lower (dark `#2b2b33`) ones. Built with
`export_color_glb(box, colors, extras=..., paint_weights=upper.astype(float))`.
