#!/bin/bash
# 분리 vs 통합 같은 조건 비교: 같은 봇 부하를 둔 채 nginx 게임방 upstream 만 바꾼다.
cd "$(dirname "$0")"
K=~/.ssh/K15B206T.pem; H=ubuntu@k15b206.p.ssafy.io
LOAD="$1"
mark() { echo "$1" > mark.txt; echo "$(date +%T) == $1"; }
r() { ssh -i $K $H "$@"; }
UP=/etc/nginx/conf.d/seoulisland-roles-upstream.conf
until grep -q "live " "$LOAD"; do sleep 5; done
mark settle; sleep 120
mark split1; sleep 480
MAINPORT=$(r 'grep -o "127.0.0.1:[0-9]*" /etc/nginx/conf.d/seoulisland-upstream.conf | cut -d: -f2')
r "sudo cp $UP /tmp/roles-upstream.keep && sudo sed -i -E '/upstream seoulisland_(arena|racing) /s/127.0.0.1:[0-9]+/127.0.0.1:$MAINPORT/' $UP && sudo nginx -t -q && sudo systemctl reload nginx && echo unified-$MAINPORT"
mark unified-settle; sleep 120
mark unified; sleep 480
r "sudo cp /tmp/roles-upstream.keep $UP && sudo nginx -t -q && sudo systemctl reload nginx && echo split-restored"
mark split2-settle; sleep 120
mark split2; sleep 480
mark end; touch stop.txt
echo "$(date +%T) DONE"
