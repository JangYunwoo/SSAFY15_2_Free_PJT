#!/bin/bash
# 1번 작업 장애 주입 · 배포 리허설 순서. mark.txt 에 단계 이름을 써서 sampler 표본에 붙인다.
cd "$(dirname "$0")"
K=~/.ssh/K15B206T.pem
H=ubuntu@k15b206.p.ssafy.io
S="https://k15b206.p.ssafy.io"
mark() { echo "$1" > mark.txt; echo "$(date +%T) == $1"; }
code() { curl -s -o /dev/null -w "%{http_code}" "$S/$1"; }
probe() { echo "$(date +%T) kart=$(code api/v1/kart-rooms) soccer=$(code api/v1/soccer/rooms) csrf=$(code api/v1/auth/csrf)"; }
r() { ssh -i $K $H "$@"; }

mark base; probe; sleep 180; probe

mark racing-cpu100
r 'sudo docker exec -d seoulisland-racing-blue sh -c "for i in 1 2 3 4; do (timeout 180 sh -c \"while :; do :; done\") & done; wait"'
for i in 1 2 3 4 5 6; do sleep 30; probe; r 'sudo docker stats --no-stream --format "{{.Name}} {{.CPUPerc}}" | grep -E "racing|arena|backend"' | tr '\n' ' '; echo; done
mark recover1; sleep 120

mark arena-pause10s
for i in 1 2 3; do r 'sudo docker pause seoulisland-arena-blue; sleep 10; sudo docker unpause seoulisland-arena-blue'; echo "$(date +%T) paused 10s #$i"; probe; sleep 30; done
mark recover2; sleep 120

mark racing-kill
r 'sudo docker kill seoulisland-racing-blue >/dev/null; echo killed'
for i in 1 2 3; do sleep 20; probe; done
mark racing-redeploy
r 'sudo DRAIN_WAIT_SECONDS=60 seoulisland-activate-role.sh racing "$(cat /srv/releases/CURRENT)" 2>&1 | tail -4'
probe
mark recover3; sleep 90

mark arena-deploy-drain
r 'sudo DRAIN_WAIT_SECONDS=150 seoulisland-activate-role.sh arena "$(cat /srv/releases/CURRENT)" 2>&1 | grep -v "^{" | tail -20'
probe
mark recover4; sleep 90

mark rollback-unified
MAINPORT=$(r 'grep -o "127.0.0.1:[0-9]*" /etc/nginx/conf.d/seoulisland-upstream.conf | cut -d: -f2')
echo "main port $MAINPORT"
r "sudo cp /etc/nginx/conf.d/seoulisland-roles-upstream.conf /tmp/roles-upstream.keep && sudo sed -i -E '/upstream seoulisland_(arena|racing) /s/127.0.0.1:[0-9]+/127.0.0.1:$MAINPORT/' /etc/nginx/conf.d/seoulisland-roles-upstream.conf && sudo nginx -t -q && sudo systemctl reload nginx && echo unified"
for i in 1 2 3; do sleep 20; probe; curl -s -D - -o /dev/null "$S/api/v1/kart-rooms" | grep -i "set-cookie: si_" | tr -d '\r'; done
mark restore-split
r 'sudo cp /tmp/roles-upstream.keep /etc/nginx/conf.d/seoulisland-roles-upstream.conf && sudo nginx -t -q && sudo systemctl reload nginx && grep "upstream seoulisland_" /etc/nginx/conf.d/seoulisland-roles-upstream.conf | head -2'
probe; curl -s -D - -o /dev/null "$S/api/v1/kart-rooms" | grep -i "set-cookie: si_"
mark after; sleep 150
echo "$(date +%T) DONE"
