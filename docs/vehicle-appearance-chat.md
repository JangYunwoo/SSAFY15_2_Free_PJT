# Limited appearance editing with seating

The owned GAME_DESIGN / REALISTIC_PHOTO seat editor can also interpret body colour,
visual wheel size and visibility of explicitly identified existing parts. This is
not segmentation, new-part generation, silhouette regeneration or a promise that
every Hunyuan GLB has editable parts. A typical fused Hunyuan body/texture has no
reliable body/window separation or separate wheels and remains unsupported.

## Reused contracts

The editor uses A/B's single session, strict command validation, temporary preview,
ordered undo/redo and explicit save. Seat, colour and visual changes share history.
Manual changes, surface selection, undo, cancel, saves, account/vehicle switches
invalidate older interpretation responses. Duplicate submit starts one interpretation.
Saved state, current draft and session history stay separate. A successful save
clears history; a failed/conflicting save preserves the draft. Reconnect restores
saved settings, not dialogue/history. Reset seat and reset appearance are separate
commands/buttons; neither regenerates a vehicle.

`PUT /me/vehicles/{id}/seat` reuses ownership, ACTIVE/V2 checks and the instance's
appearance_revision compare-and-set. Existing two-field `{expectedRevision,seat}`
requests keep colour and visual settings. New requests additionally carry the full
`appearance`; its seat must match `seat`, and the old wheel-choice policy cannot
be silently changed. The legacy paint/wheel API preserves saved seat and visual
settings. Reads and save responses have the same shape. Requests are bounded to
8 KiB before JSON parsing, with the existing appearance 2 KiB bound after parsing.

Appearance schema 1 adds optional `visual`:

```
{ "schemaVersion":1, "paint":{"primary":"#FF0000"},
  "seat":{"schemaVersion":1,"position":[0,1,0],"yawDegrees":0,"avatarScale":1},
  "visual":{"schemaVersion":1,"wheelScale":1.2,"hiddenParts":["roof-antenna"]} }
```

Colour uses the existing `paint.primary` (null restores the source). Wheel size is
a dimensionless visual ratio in [0.5,1.5], relative step 0.05; parts are unique
bounded IDs, maximum 16. Missing/unknown old visual data reads as original; new
writes reject unknown keys, wrong types, nonfinite values and unsupported IDs.
Original visual defaults (scale 1, no hidden parts) normalize to missing `visual`.
Seat coordinates/units and hip anchoring remain A's normalized vehicle-local
contract, not physical centimetres. Zero position/yaw remain valid.

Per-instance metadata never overwrites the shared GLB. Cloned Object3D transforms
and owned paint materials isolate owners/instances. Wheels scale around actual
mesh bounding-box centres rather than the vehicle origin; repeated apply does not
accumulate. Original seat bounds and automatic roof measurement are captured before
visual changes. Collision, speed, template attachments and passenger behavior stay
on existing game contracts. Preview/local/remote use the same renderer functions.
Saved visual edits travel in WebSocket `app.e`, with the existing revision fence.

## Explicit GLB role contract

Existing verified `vertex-weight-v1` body paint masks continue to work. The new
`material-role-v1` capability requires a material's extras:

```
"seoulislandEdit":{"schemaVersion":1,"role":"body","id":"main-body","label":"차체"}
```

Separate mesh leaf nodes can declare the same object with role `wheel` or `part`.
IDs are globally unique `[a-z][a-z0-9_-]{0,39}`; labels are optional strings <=40.
No mesh/material names, colours or geometric positions are used to infer roles.
The producer must supply reliable separation; the renderer does not assign these
tags automatically to a fused mesh or claim their semantic accuracy was measured.

The server reads declarations from the actual GLB in required validation, checks
referenced active nodes/materials, a single nonempty primitive per tagged mesh,
static leaf nodes and opaque non-transmissive body materials. Capability copies
only the server-validated report into the owned instance. Worker/LLM claims cannot
create capability. Unsupported files still load/ride with their original appearance.
Malformed newly declared metadata fails required validation.

This version requires all node transforms baked into vehicle-local POSITION,
with identity node matrix/TRS and no animation. This matches existing required
bounds validation; unbaked/animated role declarations are rejected explicitly.
Game root rotation/scale and different fitted model sizes remain supported.
No new model or semantic segmentation dependency is installed.

## LLM and independent configuration

Existing local Qwen/Ollama, seat relay and `vehicle_seat_v1` purpose are reused.
The server supplies only draft settings, selected seat point and verified allowed
IDs/labels. The closed additions are `bodyColor`, `wheelScale`, `partVisibility`,
`visualReset`. Both server and client validate the command; unsupported capability
returns an explanation without a preview change. The model cannot save, execute
code, choose another asset/file/URL, change physics or create/delete geometry.
No HTML insertion, conversation logging or new paid API is introduced.

Existing limits remain: text <=400, serialized interpretation <=2048 characters,
response <=2048, one in flight/player, ten new requests/minute/player, bounded
expiring cache, 12 second model timeout. Errors/timeouts leave manual editing,
cancel and explicit save usable. Local synthetic probes are real-provider calls,
not an operational owned-car/relay roundtrip. A measured initial cold load timed
out at 12 seconds; final integration must handle relay model readiness explicitly
before all-account enablement. Warm tests do not erase that failure.

`VEHICLE_APPEARANCE_CHAT_ENABLED=false` is the default (or
`app.vehicle-seat.appearance-enabled=false`): new colour/material/visual changes
are unavailable; existing A seating/manual legacy paint remains independent.
The existing seat chat flag controls interpretations independently. New appearance
functionality must stay disabled until the final integration/release gate.

## Verification and rollback

`vehicle-explicit-parts.glb` is a hand-authored isolated fixture, not an AI result.
Tests exercise the real GLB loader, distinct window/body materials, offset wheel
centre, hidden part, source/instance isolation, shared history, remote consumer,
save failure/conflict, late responses, ownership and WebSocket replay. Fresh photo
preview source resources are disposed without disposing global toon materials.
Browser and multi-account screen inspection remain user tasks.

No migration is needed: existing JSON columns and appearance revision are reused.
Disable appearance editing before rolling back to older code. Older code ignores
`visual`; it cannot reproduce these new visual changes, and its legacy save path
does not preserve unknown fields, so leave edits disabled during rollback. Keep
the additive prior migrations and original GLBs. GPU/AI visual quality is unverified.
