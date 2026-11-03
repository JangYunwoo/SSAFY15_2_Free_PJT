# Release branch workflow

## Branches

- `develop`: default development integration branch. Start normal work here and target merge requests here.
- `master`: production branch. Every update deploys to EC2.
- `main`: legacy transition branch. Do not target new work here.
- `hotfix/*`: branch from `master`, merge into `master`, then immediately merge the same hotfix back into `develop`.

## Nightly promotion

GitLab runs the `develop` schedule every day at 03:00 Asia/Seoul with `SYNC_MASTER=1`.
The pipeline runs the full test suite, then fast-forwards `master` to the verified `develop` commit and triggers the `master` deployment pipeline.

Promotion fails instead of overwriting history when `master` is not an ancestor of `develop`. This means a production hotfix still needs its back-merge into `develop` before the next nightly promotion.

## Normal development

```bash
git fetch origin --prune
git switch develop
git pull --ff-only origin develop
git switch -c feat/example
# create an MR targeting develop
```

## Hotfix

```bash
git fetch origin --prune
git switch -c hotfix/example origin/master
# create an MR targeting master
# after merge, create a second MR from master (or the hotfix commit) into develop
```
