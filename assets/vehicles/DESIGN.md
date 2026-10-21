# Unbranded compact hatchback

2026-10-21 · User reference photos · Same clean semi-realistic miniature style as the Seoul asset kit.

The requested deliverable is a usable Blender/game asset. Brand emblems, model lettering, branded wheel caps and photographed registration numbers are omitted. Dimensions are an artistic approximation, not manufacturer measurements.

## Decisions

- Ivory five-door hatchback, short bonnet, tall glazed cabin, dark sunroof, angular two-tone wheels, upright front/rear lamps and rear spoiler.
- Independent four wheel assemblies, each with its origin at the axle center. Front wheel spin nodes sit below steering nodes. No skeleton is needed for rigid wheels.
- Separate headlight, daytime-running-light, tail/brake-light, reverse-light and left/right indicator meshes and materials. Default exported lights are off; the preview can change emission.
- Reuse the existing Blender mesh/material helpers. Do not reuse the building exporter: it merges semantic parts and applies location, destroying useful wheel origins.
- The GLB retains a rigid node hierarchy; the editable Blender source retains component geometry. Blender uses -Y forward/Z up; GLB uses +Z forward/Y up. Wheel spin is local X in both, steering is Blender Z / GLB Y.
- Body origin is centered at ground level. Wheels, body and lamps have identity scale. No road, render lights or camera are exported.
- Deliver source, GLB, node manifest, front/rear/side previews, integration notes and a local interactive review page. Physics, actual roadway illumination, suspension, driving controls and opening doors remain future game behavior, as requested.

## Verification

Inspect front/rear/side renders against the four references. Re-import the exported GLB independently. Check all four wheel node origins, spin without hub displacement, steering without hub displacement, distinct light material slots, finite geometry, positive triangles, no external texture dependencies and no brand text.

## Considered alternatives

One fused mesh cannot support the requested behavior. A skeletal suspension/door rig adds unrequested complexity. Rigid hierarchy with independent light groups covers the requested future animation cleanly.
