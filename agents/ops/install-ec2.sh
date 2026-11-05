#!/usr/bin/env bash
# ============================================================
#  AI 에이전트 실행기를 운영 EC2 에 켠다 (설계 docs/designs/ai-agent-users.md).
#  처음 설치 · 새 버전으로 바꾸기 모두 이 스크립트를 다시 돌리면 된다.
#
#  하는 일
#    1. 저장소(/srv/s15p31b206)에서 develop 의 agents/ 만 꺼내 /srv/seoulisland-agents 에 둔다
#       (게임 서버 배포 · master 와 상관없다. 저장소 작업 폴더는 건드리지 않는다)
#    2. 비밀번호 파일(.env)이 없으면 한 번 묻고 만든다 (화면에 안 보임, 권한 600)
#    3. Docker 로 실행기를 켠다. 서버가 다시 켜지거나 실행기가 죽어도 Docker 가 다시 켠다
#       Node 는 서버에 설치하지 않는다 (배포 스크립트가 이미 쓰는 node 이미지)
#       CPU 0.5 · 메모리 256MB 로 묶어 게임 서버에 영향이 없게 한다
#
#  사용 (ubuntu 사용자):
#    cd /srv/s15p31b206 && git fetch origin +develop:refs/remotes/origin/develop \
#      && git show origin/develop:agents/ops/install-ec2.sh > /tmp/install-agents.sh \
#      && bash /tmp/install-agents.sh
#  끄기:   sudo docker rm -f seoulisland-agents
#  로그:   sudo docker logs --tail 50 seoulisland-agents
# ============================================================
set -euo pipefail

REPO=${AGENT_REPO:-/srv/s15p31b206}
DIR=${AGENT_DIR:-/srv/seoulisland-agents}
REF=${AGENT_REF:-origin/develop}
BASE=${AGENT_BASE:-https://k15b206.p.ssafy.io}
NAME=seoulisland-agents
IMAGE=node:22-bookworm-slim

echo "== 1/3 실행기 파일 받기 ($REF) =="
# 서버 저장소는 master 만 따라가게 받아져 있어 origin/develop 이 따로 없다. 이름을 붙여서 받는다
git -C "$REPO" fetch --quiet origin +develop:refs/remotes/origin/develop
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
sudo docker rm -f "$NAME" >/dev/null 2>&1 || true
sudo docker run -d --name "$NAME" --restart unless-stopped \
  --cpus 0.5 --memory 256m --log-opt max-size=10m --log-opt max-file=3 \
  -v "$DIR:/app:ro" -w /app "$IMAGE" node runner.mjs >/dev/null
sleep 15
sudo docker logs --tail 20 "$NAME"
echo
echo "끝. 위에 '섬 입장' 이 3줄 보이면 성공입니다."
