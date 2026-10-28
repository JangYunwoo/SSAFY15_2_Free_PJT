# zone_current

World XZ metres, Y-up. Supply groundHeight per vertex from the display terrain. Use depthTest=true, depthWrite=false, transparent=true. Current wall is single-pass double-sided; the outside camera discards the far backface to avoid doubled opacity. The next ring uses world-distance dashes. Visibility and events belong to the caller. Remove geometry/materials on match end.

These uniforms are a delivery adapter contract, not existing server fields. No safety/damage decisions are made in these shaders. Preview is included in the whole-map review screen.
