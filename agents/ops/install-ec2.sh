#!/usr/bin/env bash
# ============================================================
#  AI 에이전트 실행기를 운영 EC2 에 켠다 (설계 docs/designs/ai-agent-users.md).
#  처음 설치 · 새 버전으로 바꾸기 모두 이 스크립트를 다시 돌리면 된다.
#
#  하는 일
#    1. 저장소(/srv/s15p31b206)에서 master 의 agents/ 만 꺼내 /srv/seoulisland-agents 에 둔다
#       (저장소 작업 폴더 · 게임 서버는 건드리지 않는다)
#    2. 비밀번호 파일(.env)이 없으면 한 번 묻고 만든다 (화면에 안 보임, 권한 600)
#    3. Docker 로 실행기를 켠다. 서버가 다시 켜지거나 실행기가 죽어도 Docker 가 다시 켠다
#       Node 는 서버에 설치하지 않는다 (배포 스크립트가 이미 쓰는 node 이미지)
#       기본 CPU 0.5 · 메모리 1GB 로 묶고 CPU 우선순위를 낮춰 게임 서버와 배포 빌드에 영향이 없게 한다
#
#  사용 (ubuntu 사용자):
#    cd /srv/s15p31b206 && git fetch origin +master:refs/remotes/origin/master \
#      && git show origin/master:agents/ops/install-ec2.sh > /tmp/install-agents.sh \
#      && bash /tmp/install-agents.sh
#  끄기:   sudo docker rm -f seoulisland-agents
#  로그:   sudo docker logs --tail 50 seoulisland-agents
# ============================================================
set -euo pipefail

REPO=${AGENT_REPO:-/srv/s15p31b206}
DIR=${AGENT_DIR:-/srv/seoulisland-agents}
REF=${AGENT_REF:-origin/master}
BASE=${AGENT_BASE:-https://k15b206.p.ssafy.io}
NAME=seoulisland-agents
IMAGE=node:22-bookworm-slim
CPUS=${AGENT_CPUS:-0.5}
MEMORY=${AGENT_MEMORY:-1g}
CPU_SHARES=${AGENT_CPU_SHARES:-128}
MAX_AGENTS=${AGENT_MAX:-10}
SEA_FISHING_RESIDENTS=${AGENT_SEA_FISHING_RESIDENTS:-0}

[[ "$MAX_AGENTS" =~ ^[1-9][0-9]*$ ]] || { echo "!! AGENT_MAX 는 1 이상의 정수여야 합니다"; exit 1; }
[[ "$SEA_FISHING_RESIDENTS" =~ ^[0-6]$ ]] || { echo "!! AGENT_SEA_FISHING_RESIDENTS 는 0~6 정수여야 합니다"; exit 1; }

echo "== 1/3 실행기 파일 받기 ($REF) =="
# 운영 저장소는 원격 이름표(origin/*)를 따로 두지 않는다 (배포는 git pull origin master). 이름을 붙여서 받는다
git -C "$REPO" fetch --quiet origin +master:refs/remotes/origin/master
sudo mkdir -p "$DIR"
sudo chown "$(id -u):$(id -g)" "$DIR"
find "$DIR" -mindepth 1 -maxdepth 1 ! -name .env -exec rm -rf -- {} +
git -C "$REPO" archive "$REF" agents | tar -x --strip-components=1 -C "$DIR"
test -s "$DIR/runner.mjs"
echo "   $(git -C "$REPO" rev-parse --short "$REF") → $DIR"

echo "== 2/3 비밀번호 =="
if [ -s "$DIR/.env" ]; then
  echo "   이미 있음 (바꾸려면 $DIR/.env 를 지우고 다시 실행)"
else
  read -r -s -p "   에이전트 비밀번호 (8자 이상, 화면에 안 보임): " PW; echo
  [ "${#PW}" -ge 8 ] || { echo "!! 8자 이상이어야 합니다"; exit 1; }
  umask 077
  printf 'AGENT_BASE=%s\nAGENT_PASSWORD=%s\n' "$BASE" "$PW" > "$DIR/.env"
  unset PW
  echo "   저장함 ($DIR/.env)"
fi

echo "== 3/3 실행기 켜기 =="
# 먼저 SIGTERM 으로 끈다: 실행기가 하던 행동을 서버에 취소로 닫을 시간 (rm -f 만 하면 바로 죽어 STARTED 기록이 남는다)
sudo docker stop -t 15 "$NAME" >/dev/null 2>&1 || true
sudo docker rm -f "$NAME" >/dev/null 2>&1 || true
sudo docker run -d --name "$NAME" --restart unless-stopped \
  --cpus "$CPUS" --cpu-shares "$CPU_SHARES" \
  --memory "$MEMORY" --memory-swap "$MEMORY" --pids-limit 256 \
  --log-opt max-size=10m --log-opt max-file=3 \
  -e AGENT_MAX="$MAX_AGENTS" -e AGENT_SEA_FISHING_RESIDENTS="$SEA_FISHING_RESIDENTS" \
  -v "$DIR:/app:ro" -w /app "$IMAGE" node runner.mjs >/dev/null
sleep 15
sudo docker logs --tail 20 "$NAME"
echo
echo "끝. 자원 상한: CPU $CPUS · 메모리 $MEMORY · CPU shares $CPU_SHARES"
echo "실행 상한: 에이전트 $MAX_AGENTS 명 · 바다 상주 $SEA_FISHING_RESIDENTS 명"
echo "위에 '섬 입장' 로그가 보이면 성공입니다."
