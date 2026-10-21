"""Photo → vehicle customization analysis job (Customization v1 candidates).

A separate job branch from GLB generation: its own internal API
(`/internal/v1/vehicle-image-jobs`), its own error codes, and no GPU. Nothing
in this package imports a generation provider, torch or trimesh, so a worker
can run it on any machine.

    client      claim / heartbeat / complete / fail, lease + attempt fencing
    contract    reads shared/vehicle-customization (limits, schema, stock decals)
    schema      generic interpreter of the frozen JSON Schema subset
    intake      bytes → upright, metadata-free, fixed-size working image
    quality     dark / overexposed / blur gate
    segment     border background model → one vehicle mask
    style       body / secondary colour, finish, horizontal stripe
    candidates  Customization v1 candidates, validated before they leave
    pipeline    the four contract stages end to end
    runner      one claimed job: heartbeats, cancel, deadline, report
"""
