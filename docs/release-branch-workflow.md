# Release branch workflow

## Branches

- `develop`: development integration branch. Start normal work here and target merge requests here.
- `master`: default and production branch. Every push created by an approved merge request deploys to EC2.
- `main`: retained former production branch. It is not the default, is never an MR target, and does not deploy.
- `hotfix/*`: branch from `master` and merge into `master`. The next nightly release backmerges deployed `master` into `develop` before promotion.

## Production release

At 01:00 KST every day, the active GitLab schedule first creates or reuses a `master → develop` backmerge MR. It waits for the affected-test pipeline and merge, refreshes the resulting `develop` SHA, then creates or reuses the `develop → master` promotion MR. A backmerge conflict, failed pipeline, or timeout blocks promotion. A successful promotion merge push deploys that exact `master` commit to EC2.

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
# the next 01:00 KST release backmerges master before promoting develop
```
