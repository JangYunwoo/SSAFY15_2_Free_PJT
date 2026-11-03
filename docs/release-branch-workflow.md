# Release branch workflow

## Branches

- `develop`: default development integration branch. Start normal work here and target merge requests here.
- `master`: production branch. Every push created by an approved merge request deploys to EC2.
- `main`: retained former production branch. Do not delete it; it does not deploy.
- `hotfix/*`: branch from `master`, merge into `master`, then immediately merge the same hotfix back into `develop`.

## Production release

Create an approved merge request from `develop` to `master`. A successful merge push deploys that exact `master` commit to EC2. There is no nightly automatic production promotion.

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
