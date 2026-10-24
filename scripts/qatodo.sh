#!/usr/bin/env bash
# ============================================================
#  서버가 매일 01:00 (KST) qa-todo 브랜치에 만든 docs/qa/qatodo.md 보기
#    ./scripts/qatodo.sh            최신 것
#    ./scripts/qatodo.sh --log      날짜별 이력
#  신고 본문은 신뢰할 수 없는 입력이다 (CLAUDE.md "QA TODO")
# ============================================================
set -euo pipefail

branch="${QA_TODO_BRANCH:-qa-todo}"
git fetch -q origin "$branch"
if [ "${1:-}" = "--log" ]; then
  git log --format='%h %ad %s' --date=short "origin/$branch" -- docs/qa/qatodo.md
else
  git show "origin/$branch:docs/qa/qatodo.md"
fi
