#!/usr/bin/env bash
# ============================================================
#  QA 자동 작업 일꾼을 이 PC 에 켠다 (10분마다 ./scripts/qa-autofix.sh)
#    ./scripts/qa-autofix-install.sh          확인 후 켜기
#    ./scripts/qa-autofix-install.sh --off    끄기
#  Windows(Git Bash) 는 작업 스케줄러, 맥 · 리눅스는 crontab. 이 PC 가 켜져 있을 때만 돈다.
#  여러 팀원 PC 가 같이 켜져 있어도 이슈 하나는 한 PC 만 작업한다 (qa-autofix.sh "가져감" 댓글)
# ============================================================
set -euo pipefail

ROOT="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
TASK=SeoulIslandQaAutofix
LOG_DIR="$ROOT/../S15P31B206-autofix"
windows=false; command -v cygpath >/dev/null && windows=true

if [ "${1:-}" = "--off" ]; then
  if $windows; then schtasks //delete //tn "$TASK" //f; else crontab -l 2>/dev/null | grep -v "qa-autofix.sh" | crontab -; fi
  echo "껐어요."; exit 0
fi

# 1. 필요한 것 확인
ok=true
for c in git glab claude python; do
  command -v "$c" >/dev/null || { echo "✗ $c 이(가) 없어요"; ok=false; }
done
$ok || { echo "설치한 뒤 다시 해 주세요. (glab: https://gitlab.com/gitlab-org/cli · claude: https://claude.com/claude-code)"; exit 1; }
glab auth status --hostname lab.ssafy.com >/dev/null 2>&1 || { echo "✗ glab 로그인이 필요해요: glab auth login --hostname lab.ssafy.com"; exit 1; }
claude -p "OK 라고만 답해" >/dev/null 2>&1 || { echo "✗ claude 로그인이 필요해요: 터미널에서 claude 를 한 번 실행해 로그인"; exit 1; }
[ -d "$ROOT/frontend/node_modules" ] || echo "! frontend/node_modules 가 없어요. 프론트 수정 검사를 하려면 frontend 에서 npm ci 를 한 번 해 주세요."
"$ROOT/scripts/qa-autofix.sh" --dry >/dev/null || { echo "✗ GitLab 큐를 못 읽었어요 (프로젝트 권한 확인)"; exit 1; }
echo "✓ git · glab · claude · GitLab 큐 확인"

# 2. 10분마다 돌게 등록
mkdir -p "$LOG_DIR"
if $windows; then
  # 작업 스케줄러 명령줄 안에 따옴표를 또 넣으면 bash 가 잘못 읽는다: 경로에 빈칸이 없어야 한다
  case "$ROOT$LOG_DIR" in *" "*) echo "✗ 저장소 경로에 빈칸이 있으면 안 돼요: $ROOT"; exit 1;; esac
  # 경로는 C:/... 로 (작업 스케줄러에서 /c/... 가 안 풀리는 PC 가 있다). 로그를 맨 먼저 열어 cd 실패도 남긴다
  bash_exe="$(cygpath -w "$(command -v bash)")"
  schtasks //create //tn "$TASK" //sc minute //mo 10 //f \
    //tr "\"$bash_exe\" -lc 'exec >> $LOG_DIR/run.log 2>&1; date; cd $ROOT && ./scripts/qa-autofix.sh'" >/dev/null
  # 기본값은 "배터리면 시작 안 함" 이라 노트북에서는 줄만 서고 안 돈다. 끈다
  powershell.exe -NoProfile -Command "Set-ScheduledTask -TaskName $TASK -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2))" >/dev/null
else
  # cron 은 PATH 가 짧아서 지금 PATH 를 같이 적는다 (glab · claude 찾기)
  line="*/10 * * * * PATH=\"$PATH\" && cd \"$ROOT\" && ./scripts/qa-autofix.sh >> \"$LOG_DIR/run.log\" 2>&1"
  { crontab -l 2>/dev/null | grep -v "qa-autofix.sh" || true; echo "$line"; } | crontab -
fi
echo "✓ 켰어요. 10분마다 큐를 봐요. 로그: $LOG_DIR/run.log · 끄기: ./scripts/qa-autofix-install.sh --off"
