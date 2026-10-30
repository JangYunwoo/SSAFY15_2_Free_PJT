---
name: affected-tests
description: Select and run the smallest safe test scope for repository code changes and CI work. Use while implementing, reviewing, or preparing a merge request; use full suites for shared or uncertain impact.
---

# Affected tests

Run tests that cover changed behavior before commit. Prefer the repository selectors; do not guess a narrower scope than they return.

## Commands

- Backend related tests: `bash scripts/run-backend-tests.sh related`
- Backend full tests: `bash scripts/run-backend-tests.sh full`
- Frontend related tests: `cd frontend && npm run test:related`
- Frontend full tests: `cd frontend && npm test`

The backend selector currently recognizes battle-only Java changes. It returns the full backend suite for shared files, CI configuration, mixed domains, or uncertain impact. Keep this fail-safe behavior when extending it.

Add regression tests for new behavior and both sides of new branches. A passing narrow suite does not authorize ignoring a known failure. Use the `full-tests` MR label when broad integration risk warrants every suite.

When changing selection rules, run `bash scripts/test-backend-test-plan.sh` and the selected real test command.

## Merge requests

After creating or updating an MR, enable verified auto-merge with `powershell -ExecutionPolicy Bypass -File scripts/Enable-MrAutoMerge.ps1 <MR_IID>`. This helper refuses MRs without a pending, running, or successful pipeline and pins the expected source SHA.

Never use `glab mr merge --auto-merge` in this repository. The installed CLI can miss merge-request pipelines and merge immediately. Project settings must keep `only_allow_merge_if_pipeline_succeeds` enabled.
