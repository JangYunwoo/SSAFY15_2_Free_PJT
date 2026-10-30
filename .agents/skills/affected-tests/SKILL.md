---
name: affected-tests
description: Select and run the smallest safe test scope for repository code changes and CI work. Use while implementing, reviewing, or preparing a merge request; use full suites only for build dependency changes or the `full-tests` label.
---

# Affected tests

Run tests that cover changed behavior before commit. Prefer the repository selectors; do not guess a narrower scope than they return.

## Commands

- Backend related tests: `bash scripts/run-backend-tests.sh related`
- Backend full tests: `bash scripts/run-backend-tests.sh full`
- Frontend related tests: `cd frontend && npm run test:related`
- Frontend full tests: `cd frontend && npm test`

Selection rules (do not widen unknown changes to the full suite):

- Backend: changed test classes; for test helpers, tests that reference them; changed main Java files select their domain package (`com.ssafy.seoulisland.<domain>.*`) only when that package has tests; `shared/*` selects tests and domain packages whose Java references the file; Flyway SQL selects `*Migration*Test`. Changes with no matching test return `none`.
- Frontend: tests whose relative import graph reaches a changed file, including `shared/` and `assets/`. Unknown or unreferenced changes select nothing.
- Selector scripts and CI config (`.gitlab-ci.yml`, `.gitlab/ci/`) run only the selector self-tests (`scripts/test-backend-test-plan.sh`, `frontend/tests/test-selection.test.js`).

CI notes: Draft MRs get no pipeline; after marking ready, the auto-merge helper starts one. MR pipelines run main's `.gitlab/ci/pipeline.yml` unless the MR edits CI config, so new CI scripts must be guarded with `[ -f ... ]` for older branches. A job that already passed on identical inputs (Git tree of its paths, diff base, test mode) is skipped by `scripts/ci-pass-cache.sh`; bump `PASS_CACHE_VERSION` when test commands or criteria change.
- Full suite only for build dependencies (`backend/build.gradle`, `settings.gradle`, `gradle.properties`, Gradle wrapper, `frontend/package.json`, `package-lock.json`) or a missing diff base.

Add regression tests for new behavior and both sides of new branches. A passing narrow suite does not authorize ignoring a known failure. Use the `full-tests` MR label when broad integration risk warrants every suite.

When changing selection rules, run `bash scripts/test-backend-test-plan.sh` and the selected real test command.

## Merge requests

After creating or updating an MR, enable verified auto-merge with `powershell -ExecutionPolicy Bypass -File scripts/Enable-MrAutoMerge.ps1 <MR_IID>`. This helper refuses MRs without a pending, running, or successful pipeline and pins the expected source SHA.

Never use `glab mr merge --auto-merge` in this repository. The installed CLI can miss merge-request pipelines and merge immediately. Project settings must keep `only_allow_merge_if_pipeline_succeeds` enabled.
