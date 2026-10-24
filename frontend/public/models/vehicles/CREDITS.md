# Vehicle model credits

Bodies below are built by `frontend/scripts/build-real-car.mjs` from the sources in
`assets/vehicles/sources/`. Changes: interior, steering wheel and badges removed, wheels removed
(the game draws its own), simplified, resized to the island sports-car class, split into paint
slots (body / secondary / trim / glass / lights) with flat colors. No brand names, logos or badges
are used; the in-game name is invented.

- `italia.glb` (이탈리아 V8) — "Ferrari 458 Italia" by vicent091036
  (https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6), as shipped in the three.js
  examples (`examples/models/gltf/ferrari.glb`), licensed CC-BY 4.0
  (https://creativecommons.org/licenses/by/4.0/). Prepared by
  `assets/vehicles/sources/threejs/prep-ferrari.mjs`.
- `f1.glb` (레이싱 리그 F1 · 다이아 승급 보상) — "F1 2026 concept (polygon model)" by Qvist_designs
  (https://sketchfab.com/3d-models/f1-2026-concept-polygon-model-ea3bde709b1e4dc9b0ec8557d106ed42),
  licensed CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Made from the racing copy
  `public/racing/models/f1-2026.glb` by `assets/vehicles/sources/f1/prep-f1.mjs` (far LOD dropped,
  simplified); width and height stretched to the island car proportions.
