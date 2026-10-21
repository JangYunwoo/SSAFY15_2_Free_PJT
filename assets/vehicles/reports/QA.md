# Compact hatchback QA · 2026-10-21

## Export verification

`validate_compact_hatchback.py` imports the exported GLB into a fresh Blender process. The machine-readable report includes the SHA-256 of the exact validated GLB.

- Four wheel origins match their axle centers. Rotating the wheel meshes leaves the hub positions unchanged.
- Both front wheels retain independent steering parents; steering also preserves each hub position.
- Sixteen named light groups retain sixteen separately addressable materials.
- Rear-facing raycasts hit both reverse lenses first; the bumper does not hide them.
- Finite vertices, unit object scales and positive triangle areas after GLB roundtrip.
- Embedded buffers; no external image dependencies, studio, cameras or animation clips.
- No brand/model names or registration text. Blank plates and blank wheel caps.

The first roundtrip exposed tiny bevel slivers at wheel spokes. The exporter now removes sub-pixel faces before writing GLB, and the final roundtrip passes. A rear-view preview exposed occluded reverse lights; their position was corrected and a visibility raycast was added.

## Visual review

Front, rear and side Blender renders were inspected against the supplied photos. The model retains the ivory five-door compact silhouette, high cabin, dark windows, sunroof, angular wheels, vertical lamp housings, connecting rear lamp and spoiler. Glass follows the curved roof/rear surfaces. This is a stylized game interpretation rather than a dimensionally exact reconstruction.

The local Three.js viewer loads the delivered GLB and shows four wheel nodes, two steering nodes and all light groups without a missing-node error. Wheel spinning plus 25-degree steering, headlights/tail lights, brake lights, reverse lights, hazard selection and the dark-background toggle were exercised. Reverse lamps were visually verified after the correction. The viewer screenshot is saved in `renders/compact_hatchback_viewer.png`.

## Practical limits

No physics, collisions, suspension, door opening or playable cabin. Lens emission is separate from actual road illumination. Multiple vehicle instances must clone materials if their lights should differ. No LOD variants are included. The game scene and driving code are not changed by this asset delivery.
