# Resident appearance contract

This directory is the single, immutable contract read by the browser, backend,
and worker. `AppearanceRecipe v1` deliberately uses integer basis points for
coordinates, opacity, scale, and tenths of a degree for rotation so canonical
JSON and SHA-256 values do not drift between runtimes.

Template digests are SHA-256 over recursively key-sorted, compact UTF-8 JSON.
Changing a template requires a new template version and digest; published
versions must never be edited in place.
