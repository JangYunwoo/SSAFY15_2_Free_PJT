#!/bin/bash
# 사용법: seoulisland-deploy.sh   (ubuntu 사용자로, sudo 없이)
set -euo pipefail
REPO=/srv/s15p31b206
R=/srv/releases
C=/srv/cache
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# 빌드는 0번 코어를 건드리지 않고, 1~3번에서도 서비스 중인 백엔드·DB(1024)에 밀린다
BUILD_CPUS="${BUILD_CPUS:-1-3}"
BUILD_LIMITS=(--cpuset-cpus "$BUILD_CPUS" --cpu-shares 512 --memory 4g)
KEEP=5
LOG_F=/tmp/seoulisland-build-frontend.log
LOG_B=/tmp/seoulisland-build-backend.log
AGENT_CONTAINER=seoulisland-agents
AGENTS_PAUSED_BY_DEPLOY=no
cd "$REPO"

# 에이전트 실행기는 웹 빌드와 같은 EC2 CPU를 쓴다. 빌드 중에만 멈춰 배포 시간을 안정시키고,
# 실패·중단으로 스크립트가 끝나도 EXIT trap에서 반드시 다시 움직이게 한다.
resume_agents() {
  if [ "$AGENTS_PAUSED_BY_DEPLOY" = yes ]; then
    if ! sudo docker unpause "$AGENT_CONTAINER" >/dev/null; then
      echo "!! AI 에이전트 실행기 재개 실패 — 수동 실행: sudo docker unpause $AGENT_CONTAINER" >&2
      return 1
    fi
    AGENTS_PAUSED_BY_DEPLOY=no
    echo "AI 에이전트 실행기 재개"
  fi
}

pause_agents_for_build() {
  local state
  state="$(sudo docker inspect -f '{{.State.Running}} {{.State.Paused}}' "$AGENT_CONTAINER" 2>/dev/null || true)"
  if [ "$state" = "true false" ] && sudo docker pause "$AGENT_CONTAINER" >/dev/null; then
    AGENTS_PAUSED_BY_DEPLOY=yes
    trap resume_agents EXIT
    echo "AI 에이전트 실행기 일시정지 (웹 빌드 CPU 보호)"
  fi
}

echo "== 1/5 최신 master 받기 =="
git pull --ff-only origin master
SHA="$(git rev-parse --short HEAD)"
TAG="$(date +%Y%m%d-%H%M%S)-$SHA"
PREV="$(cat "$R/CURRENT" 2>/dev/null || true)"
PREV_SHA="$(echo "$PREV" | cut -d- -f3)"

# 이전 배포 이후 주어진 경로가 바뀌었으면 0(참)
changed() {
  [ -n "$PREV_SHA" ] || return 0
  git cat-file -e "$PREV_SHA^{commit}" 2>/dev/null || return 0
  ! git diff --quiet "$PREV_SHA" HEAD -- "$@"
}

FRONT=build
BACK=build
if [ -n "$PREV" ] && [ -d "$R/frontend/$PREV" ] && ! changed frontend shared agents/license; then FRONT=reuse; fi
if [ -n "$PREV" ] && [ -f "$R/backend/$PREV.jar" ] && ! changed backend shared ':(exclude)backend/src/test'; then BACK=reuse; fi
echo "프론트: $FRONT / 백엔드: $BACK (이전: ${PREV:-없음})"

# 1번 작업 역할 분리 (docs/ops/server-roles.md): 바뀐 백엔드 파일로 다시 띄울 서버를 고른다.
#   미니게임 서버(arena) = soccer · survival(배틀로얄 포함) · duckboat 패키지만 바뀜
#   레이싱 서버(racing) = racing/multi(카트 방) · racing/league/RacingRoom* 만 바뀜
#   섬 서버(main)      = island 패키지만 바뀜
#   그 밖(로그인 · 코인 · 보상 · DB 마이그레이션 · 공통 코드 · 빌드 설정 …) = 세 서버 모두
ROLES_ON=no
[ -f /etc/nginx/conf.d/seoulisland-roles-upstream.conf ] && ROLES_ON=yes
DO_MAIN=yes; DO_ARENA=no; DO_RACING=no
if [ "$BACK" = build ] && [ "$ROLES_ON" = yes ]; then
  if [ -n "$PREV_SHA" ] && git cat-file -e "$PREV_SHA^{commit}" 2>/dev/null; then
    DO_MAIN=no
    J=backend/src/main/java/com/ssafy/seoulisland
    while read -r f; do
      [ -n "$f" ] || continue
      case "$f" in
        $J/soccer/*|$J/survival/*|$J/duckboat/*) DO_ARENA=yes ;;
        $J/racing/multi/*|$J/racing/league/RacingRoom*) DO_RACING=yes ;;
        $J/island/*) DO_MAIN=yes ;;
        *) DO_MAIN=yes; DO_ARENA=yes; DO_RACING=yes ;;
      esac
    done < <(git diff --name-only "$PREV_SHA" HEAD -- backend shared ':(exclude)backend/src/test')
  else
    DO_ARENA=yes; DO_RACING=yes
  fi
  echo "다시 띄울 서버: 섬(main)=$DO_MAIN 미니게임(arena)=$DO_ARENA 레이싱(racing)=$DO_RACING"
fi

if [ "$FRONT" = reuse ] && [ "$BACK" = reuse ]; then
  echo "프론트·백엔드 변경 없음 → 배포 생략"
  exit 0
fi

echo "== 2/5 빌드: $TAG =="
pause_agents_for_build
P_FRONT=""
P_BACK=""
if [ "$FRONT" = build ]; then
  sudo docker run --rm "${BUILD_LIMITS[@]}" --user "$(id -u):$(id -g)" -e HOME=/tmp -e NODE_OPTIONS=--max-old-space-size=3072 -e npm_config_cache=/cache/npm \
    -v "$REPO:/workspace" -v "$C/npm:/cache/npm" -w /workspace/frontend \
    node:22-bookworm-slim sh -lc 'npm ci --prefer-offline --no-audit --no-fund && npm run build' \
    > "$LOG_F" 2>&1 &
  P_FRONT=$!
fi
if [ "$BACK" = build ]; then
  sudo docker run --rm "${BUILD_LIMITS[@]}" --user "$(id -u):$(id -g)" -e HOME=/tmp -e GRADLE_USER_HOME=/cache/gradle \
    -v "$REPO:/workspace" -v "$C/gradle:/cache/gradle" -w /workspace/backend \
    eclipse-temurin:21-jdk-jammy ./gradlew --no-daemon --max-workers=3 --build-cache bootJar \
    > "$LOG_B" 2>&1 &
  P_BACK=$!
fi
if [ -n "$P_FRONT" ] && ! wait "$P_FRONT"; then
  echo "!! 프론트 빌드 실패"; tail -n 40 "$LOG_F"; exit 1
fi
if [ -n "$P_BACK" ] && ! wait "$P_BACK"; then
  echo "!! 백엔드 빌드 실패"; tail -n 40 "$LOG_B"; exit 1
fi
resume_agents
trap - EXIT
echo "빌드 완료"

echo "== 3/5 릴리스 보관 =="
if [ "$BACK" = build ]; then
  JAR_SRC="$(ls backend/build/libs/*.jar | grep -v -- '-plain.jar' | head -n1)"
  sudo cp "$JAR_SRC" "$R/backend/$TAG.jar"
else
  sudo cp "$R/backend/$PREV.jar" "$R/backend/$TAG.jar"
fi
sudo mkdir -p "$R/frontend/$TAG"
if [ "$FRONT" = build ]; then
  sudo cp -a frontend/dist/. "$R/frontend/$TAG/"
else
  sudo cp -a "$R/frontend/$PREV/." "$R/frontend/$TAG/"
fi

# Start and health-check the authoritative FPS worker before any Java process
# with BattleFpsBridge is activated. The activator also writes the shared
# bridge secret into the backend runtime environment and validates public SSE.
sudo "$SCRIPT_DIR/seoulisland-fps-activate.sh" "$TAG"

if [ "$BACK" = reuse ]; then
  echo "== 4/5 DB 백업 생략 (백엔드 변경 없음) =="
  echo "== 5/5 프론트만 교체 (백엔드 재시작 없음) =="
  sudo rsync -a --delete "$R/frontend/$TAG"/ /var/www/html/
  echo "$TAG" | sudo tee "$R/CURRENT" > /dev/null
  echo "$(date '+%F %T') $TAG (front only)" | sudo tee -a "$R/HISTORY" > /dev/null
  echo "OK: $TAG 프론트 적용"
else
  echo "== 4/5 배포 전 DB 백업 =="
  DUMP="$(sudo /usr/local/bin/seoulisland-db-backup.sh)"
  sudo cp "$DUMP" "$R/db/before-$TAG.dump"

  if [ "$DO_MAIN" = yes ]; then
    echo "== 5/5 새 버전 적용 (블루그린) =="
    if ! sudo /usr/local/bin/seoulisland-activate.sh "$TAG"; then
      echo "!! 새 버전 실패. 전환하지 않았으므로 기존 버전 ${PREV:-} 계속 서비스 중"
      echo "※ 새 버전이 DB 마이그레이션을 이미 적용했을 수 있음. 필요하면: sudo seoulisland-db-restore.sh $R/db/before-$TAG.dump"
      sudo rm -rf "$R/backend/$TAG.jar" "$R/frontend/$TAG"
      exit 1
    fi
  else
    echo "== 5/5 섬(main) 은 그대로 (섬 · 공통 코드 변경 없음), 프론트만 교체 =="
    if [ "$FRONT" = build ]; then sudo rsync -a --delete "$R/frontend/$TAG"/ /var/www/html/; fi
    echo "$TAG" | sudo tee "$R/CURRENT" > /dev/null
    echo "$(date '+%F %T') $TAG (roles only)" | sudo tee -a "$R/HISTORY" > /dev/null
  fi
  # 역할 노드는 뒤에서 차례로 (돌던 방 drain 최대 11분씩). 로그: /var/log/seoulisland-roles-deploy.log
  ROLE_CMDS=""
  [ "$DO_RACING" = yes ] && ROLE_CMDS="$ROLE_CMDS /usr/local/bin/seoulisland-activate-role.sh racing $TAG;"
  [ "$DO_ARENA" = yes ] && ROLE_CMDS="$ROLE_CMDS /usr/local/bin/seoulisland-activate-role.sh arena $TAG;"
  if [ -n "$ROLE_CMDS" ]; then
    echo "== 역할 노드 배포 시작:$ROLE_CMDS =="
    # CI 작업이 끝나도 이어지게 systemd 단위로 따로 (로그 리다이렉트도 root 쪽에서)
    sudo systemd-run --unit "seoulisland-roles-$TAG" --collect --quiet       bash -c "{ $ROLE_CMDS } >> /var/log/seoulisland-roles-deploy.log 2>&1"       || echo "!! 역할 노드 배포 시작 실패 — 수동: sudo seoulisland-activate-role.sh racing|arena $TAG"
  fi
fi

# 오래된 릴리스 정리 (최근 KEEP개 보관, 실행 중인 백엔드가 쓰는 JAR 은 보존)
CUR="$(cat "$R/CURRENT")"
COLOR_NOW="$(cat "$R/COLOR" 2>/dev/null || true)"
INUSE="$(sudo docker inspect -f '{{range .Mounts}}{{.Source}} {{end}}' "seoulisland-backend-$COLOR_NOW" $(sudo docker ps -aq --filter label=seoulisland.role) 2>/dev/null || true)"
ls -1 "$R/backend" | sed 's/\.jar$//' | sort -r | tail -n +$((KEEP + 1)) | while read -r OLD; do
  [ "$OLD" = "$CUR" ] && continue
  case " $INUSE " in *" $R/backend/$OLD.jar "*) continue ;; esac
  sudo rm -rf "$R/backend/$OLD.jar" "$R/frontend/$OLD" "$R/db/before-$OLD.dump"
done
echo "완료: $TAG (이전: ${PREV:-없음})"
