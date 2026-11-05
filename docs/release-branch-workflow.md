# Release branch workflow

## Branches

- `develop`: development integration branch. Start normal work here and target merge requests here.
- `master`: default and production branch. Every push created by an approved merge request deploys to EC2.
- `main`: retained former production branch. It is not the default, is never an MR target, and does not deploy.
- `hotfix/*`: branch from `master` and merge into `master`. After production deployment succeeds, CI automatically opens a `master → develop` backmerge MR and enables auto-merge after its pipeline succeeds.

## Production release

At 01:00 KST every day, the active GitLab schedule creates or reuses a `develop → master` MR. The automation starts its affected-test pipeline and enables SHA-pinned auto-merge. A successful merge push deploys that exact `master` commit to EC2. A conflict or failed pipeline blocks the release.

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
# after the master deployment succeeds, CI creates and verifies the develop backmerge MR
```
