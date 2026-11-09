---
name: affected-tests
description: Select and run the smallest safe test scope for repository code changes and CI work. Use while implementing, reviewing, or preparing a merge request; the selector widens to full suites for build dependencies, hub packages, application config, the selector itself, or the `full-tests` label.
---

# Affected tests

Run tests that cover changed behavior before commit. Prefer the repository selectors; do not guess a narrower scope than they return.

## Commands

- Backend related tests: `bash scripts/run-backend-tests.sh related`
- Backend full tests: `bash scripts/run-backend-tests.sh full`
- Frontend related tests: `cd frontend && npm run test:related`
- Frontend full tests: `cd frontend && npm test`

Selection rules (10번 2-A; snapshot in `scripts/test-backend-test-plan.sh`):

- Backend plan is one of `full`, `tests` + class patterns, `compile`, `none`; extra lines `migration` / `python npc-relay` / `python ai-worker` are signals for other jobs.
- **간단 규칙 (2026-11-02): MR 은 바뀐 폴더(도메인 패키지) 테스트만.** 공통 패키지 목록 · 역참조 승격은 없다. 전체 테스트는 main 에서 하루 한 번(파이프라인 스케줄)과 `full-tests` 라벨.
- Backend `full`: build dependencies (`backend/build.gradle`, `settings.gradle`, `gradle.properties`, Gradle wrapper); a missing diff base; the daily schedule; the `full-tests` label. In CI the full run is split in two shards (`backend-test-full 1/2`, `2/2`); MR affected tests run in the single job `backend-test` (one Gradle compile, 2026-11-09).
- Backend `tests`: changed test classes; for test helpers, tests that reference them; a changed main class selects its own domain package (`com.ssafy.seoulisland.<domain>.*`, when it has tests); `shared/*` selects tests and domain packages whose Java references the file; Flyway SQL selects `*Migration*Test` plus the `migration` signal.
- Backend `compile`: backend code changed but nothing above selects a test, and `application*.yml` / `*.properties` / `SeoulIslandApplication.java`. CI compiles main + test and runs the context smoke `MigrationAndConstraintTest`. Only changes outside `backend/` (docs, frontend, CI config, the selector itself) give `none`.
- PostgreSQL-tagged tests (`*PostgresTest`, `postgresTest` task) and the upgrade-DB check (`migration-upgrade`) run inside `backend-test-full 2/2` (warning stage): migration tests on Flyway SQL changes, all of them on `full`.
- Flyway migrations (10번 D): `migration-guard` (inside the `checks` job) runs on every MR (main's copy of `scripts/check-migration-immutable.sh`) and fails when a migration already on main is modified, deleted or renamed, a new file is not `V<UTC yyyyMMddHHmmss>__<snake_case>.sql`, a version repeats, or `CONCURRENTLY` lacks `-- flyway:executeInTransaction=false`; contract statements (DROP/RENAME/TYPE/SET NOT NULL) only warn. On SQL changes `migration-upgrade` runs `scripts/migration-upgrade-check.sh` → Gradle `migrationUpgradeTest` (`MigrationUpgradeTest`, `@Tag("migration-upgrade")`, excluded from `test` and the shards like `*PostgresTest`): main schema + `db/upgrade-seed.sql` rows → branch migrations → same schema as a fresh DB → app context starts.
- MR report (10번 I-1): every test job moves its `ci-report/*.json` into `ci-report/jobs/<job>/` (after_script); the `.post` job `ci-report` renders `ci-report/summary.md` ("CI selection report" link on the MR) with `scripts/ci-report.mjs` — only whitelisted fields, no environment. Self-test: `node --test scripts/test-ci-report.mjs` (runs in `frontend-test`).
- Secret hygiene (10번 K-6): `deploy-script-test` (deploy/ changes, main's copy of `scripts/check-deploy-scripts.sh`, read-only) fails on `set -x` / `bash -x` / `env >` / `printenv` / `export -p` in `deploy/**/*.sh`; the `ci-report` job runs `scripts/check-ci-report-secrets.sh` and drops the summary when report files hold token-, key- or env-dump-shaped text. Self-tests run in `backend-test` (or `backend-test-full 1/2`).
- "Selected but 0 executed" fails (`scripts/ci-test-count.sh`); `none` passes with its reason in `ci-report/`.
- FPS tests run in the battle suite. Each selection reuses parsed import lists across test files; the next selection reads current sources again.
- Frontend: tests whose relative import graph reaches a changed file, including `shared/` and `assets/`; a quoted relative folder covers the files below it; `// @covers <path>` (trailing `/` for a folder) declares paths a test reads through assembled paths (`// @covers frontend/src/ .js .jsx` limits a folder to those extensions). A stylesheet reached only through `import './x.css'` is not a dependency (node has no CSS loader); tests that read it as text still select it. Name-level refinement (2026-11-09): when the base→head diff of a `frontend/src` JS file only adds, removes or changes properties of a static object literal (locale catalogs, `xxxApi` objects, lookup tables) or top-level functions / side-effect-free consts, a graph-reached test is kept only if its closure reads the file as data, imports it as a namespace / dynamically / via re-export, lets a changed object escape member access, enumerates catalogs (`LOCALES`, `auditCatalogs`), or contains a file that can produce a changed name (exact word, template / `+` / `.join` shape with 2+ static chars, or a literal that is a camelCase-aligned prefix/suffix). Anything else (imports, side effects, unparseable code, no `@babel/parser`) falls back to the whole graph; the locale rule re-checks `i18n/catalog.js` and `i18n.js` every run (`localeGuard`). CI uses develop's copy of `frontend/scripts/run-tests.mjs` unless the MR changes it. Full suite for `frontend/package.json`, `package-lock.json`, `frontend/vite.config.*`, `frontend/index.html`, `frontend/scripts/run-tests.mjs`. A `frontend/src` change that no test reaches selects nothing and is reported as build-only. The `frontend-build` CI job (`npm ci && npm run build`) runs on every `frontend/`, `shared/` or `assets/` change, so build-only changes are still built.
- CI config and cache scripts (`.gitlab-ci.yml`, `.gitlab/ci/`, `scripts/ci-pass-cache.sh`, `scripts/ci-diff-base.sh`, `scripts/ci-test-count.sh`) run only the self-tests (`scripts/test-*.sh`, `frontend/tests/test-selection.test.js`).
- `scripts/selection-audit.sh --changed` (CI job `selection-audit`) fails when a new backend/shared file selects no test and is not in `scripts/selection-none-baseline.txt`.

CI notes: Draft MRs get no pipeline; after marking ready, the auto-merge helper starts one. MR pipelines run main's `.gitlab/ci/pipeline.yml` unless the MR edits CI config, so new CI scripts must be guarded with `[ -f ... ]` for older branches. A job that already passed on identical inputs (Git tree of its paths, diff base, test mode, image, runtime, command, main's pipeline definition) is skipped by `scripts/ci-pass-cache.sh`; bump `PASS_CACHE_VERSION` when test commands or criteria change.

Add regression tests for new behavior and both sides of new branches. A passing narrow suite does not authorize ignoring a known failure. Use the `full-tests` MR label when broad integration risk warrants every suite.

When changing selection rules, run `bash scripts/test-backend-test-plan.sh`, `cd frontend && node --test tests/test-selection.test.js` and the selected real test command, and update this file in the same MR.

## Merge requests

After creating or updating an MR, enable verified auto-merge with `powershell -ExecutionPolicy Bypass -File scripts/Enable-MrAutoMerge.ps1 <MR_IID>`. This helper refuses MRs without a pending, running, or successful pipeline and pins the expected source SHA.

Never use `glab mr merge --auto-merge` in this repository. The installed CLI can miss merge-request pipelines and merge immediately. Project settings must keep `only_allow_merge_if_pipeline_succeeds` enabled.
