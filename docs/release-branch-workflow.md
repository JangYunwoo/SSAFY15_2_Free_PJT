# Release branch workflow

## Branches

- `develop`: default development integration branch. Start normal work here and target merge requests here.
- `main`: production branch. Every push created by an approved merge request deploys to EC2.
- `master`: retained branch. It is not used for development or deployment.
- `hotfix/*`: branch from `main`, merge into `main`, then immediately merge the same hotfix back into `develop`.

## Production release

Create an approved merge request from `develop` to `main`. A successful merge push deploys that exact `main` commit to EC2. There is no nightly automatic production promotion.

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
git switch -c hotfix/example origin/main
# create an MR targeting main
# after merge, create a second MR from main (or the hotfix commit) into develop
```
