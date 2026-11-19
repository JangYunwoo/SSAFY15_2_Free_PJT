# 백엔드 로그 보관 (main blue/green)

운영 EC2 배포 구조는 `exec/01_빌드_및_배포_가이드.md` 5 · 6장.

`seoulisland-backend-blue` · `-green` 의 stdout/stderr 를 Docker `journald` 로깅 드라이버로 **EC2 호스트의 journald** 에 남긴다.
배포 때 옛 색 컨테이너를 `docker rm` 해도 로그는 journald 에 남는다. 매일 어제 로그를 txt 로 쓰고, 일주일 지난 것은 지운다.

| 항목 | 값 |
|---|---|
| 1차 보관 | journald (`/var/log/journal`, 재부팅해도 남음). 7일 · 최대 20G (`/etc/systemd/journald.conf.d/seoulisland.conf`) |
| txt | `/var/log/seoulisland/backend/<YYYY-MM-DD>/seoulisland-backend-blue.txt` · `-green.txt`. 매일 00:10(KST) 어제 것, 7일치 |
| 로그 이름표 | `<컨테이너 이름>/<릴리스 TAG>/<컨테이너 ID 12자>` 예: `seoulisland-backend-green/20261119-130508-a8a453a05/3f2a9c1d0b7e` |
| 자격 증명 | 없음. AWS 계정 · 키가 필요 없다 |
| 설정 위치 | `/usr/local/bin/seoulisland-activate.sh` 의 새 색 `docker run` 다음 줄 (견본 `deploy/activate-drain.sh.sample`) |
| 에러 알림 · 파일 | ERROR 로그 → Mattermost 채널 (1분 묶음 · 같은 에러 10분에 한 번) + `errors/<YYYY_MMDD_HHMM>_errorlog.txt` (AI 분석용, 7일). 아래 "에러 알림" |
| 설치 | `sudo bash deploy/roles/ec2/install-backend-logs.sh` (여러 번 돌려도 같다) |

AWS CloudWatch 로 보내는 방법(`awslogs` 드라이버)은 EC2 에 IAM Role 을 붙일 AWS 계정 권한이 있어야 한다.
지금은 pem 키만 있어 쓰지 않는다. 계정 권한이 생기면 아래 "CloudWatch 로 바꾸려면" 을 본다.

한계: 로그가 같은 EC2 디스크에 있다. 컨테이너 삭제 · 재배포 · 재부팅에는 남지만, EC2 자체가 사라지면 같이 사라진다.
필요한 날은 아래 `scp` 로 내 PC 에 받아 둔다. **로그를 git 저장소에 커밋하지 않는다** — 히스토리에 영원히 남아 7일 삭제가 안 되고,
사용자 활동 기록이 저장소 권한자 모두에게 복제된다.

## 로그 보기 (EC2 에서)

| 목적 | 명령 |
|---|---|
| 지금 켜진 색 실시간 | `sudo journalctl -f CONTAINER_NAME=seoulisland-backend-$(cat /srv/releases/COLOR)` |
| 색별 최근 1시간 | `sudo journalctl --since "1 hour ago" CONTAINER_NAME=seoulisland-backend-green` |
| 지운 컨테이너 포함 특정 시각 | `sudo journalctl --since "2026-11-19 13:00" --until "2026-11-19 13:10" CONTAINER_NAME=seoulisland-backend-blue` |
| 한 배포(릴리스 TAG)만 | `sudo journalctl -t 'seoulisland-backend-blue/20261119-130508-a8a453a05/<ID>'` 또는 `\| grep 20261119-130508` |
| 오류만 | 위 명령 뒤에 `\| grep '"ERROR"'` (`prod` 로그는 한 줄 JSON, `log.level` 필드) |
| 어떤 컨테이너들이 남아 있나 | `sudo journalctl -F CONTAINER_NAME` · `sudo journalctl -F SYSLOG_IDENTIFIER \| grep backend` |
| txt 날짜 목록 | `ls /var/log/seoulisland/backend/` |
| 어제 green 오류 | `grep '"ERROR"' /var/log/seoulisland/backend/$(date -d yesterday +%F)/seoulisland-backend-green.txt` |
| 떠 있는 컨테이너 | `sudo docker logs --tail 100 seoulisland-backend-<색>` (journald 드라이버도 `docker logs` 가 된다) |

txt 는 `adm` 그룹(ubuntu 포함)이 읽을 수 있어 sudo 없이 `grep` · `scp` 가 된다.

## 내 PC 로 받기

```powershell
scp -i <키>.pem -r ubuntu@k15b206.p.ssafy.io:/var/log/seoulisland/backend/2026-11-18 .
```

## 장애 때 blue / green 구분하기

1. 그 시각에 켜져 있던 색과 TAG: `/srv/releases/HISTORY` (전환 시각 · TAG · 색), `/srv/releases/COLOR` (지금 색).
2. 로그마다 `CONTAINER_NAME`(색) 과 이름표(색/TAG/컨테이너 ID) 가 붙어 있다. txt 는 파일이 색별로 나뉘고, 줄마다 이름표가 있다.
3. 배포 도중 장애라면 두 색을 모두 본다. `seoulisland-activate.sh` 는 nginx 를 넘긴 뒤 10초 기다렸다가 옛 색을 `docker stop` · `docker rm` 한다.
   그 사이 두 색 로그를 시각으로 맞춰 본다:
   `sudo journalctl --since "<전환 1분 전>" --until "<전환 1분 뒤>" CONTAINER_NAME=seoulisland-backend-blue CONTAINER_NAME=seoulisland-backend-green`
   (같은 필드를 두 번 주면 OR. 줄의 이름표로 색이 보인다)
4. 새 색이 준비 확인에서 실패해 지워졌어도 그 컨테이너의 기동 로그(Flyway 오류 등)는 journald 에 남는다.

## 설치 (EC2, 한 번)

```bash
cd /srv/s15p31b206 && git pull --ff-only origin master
sudo bash deploy/roles/ec2/install-backend-logs.sh
```

이 스크립트가 하는 일:

1. `deploy/roles/ec2/seoulisland-journald.conf` → `/etc/systemd/journald.conf.d/seoulisland.conf`, journald 재시작.
   디스크 보관 · 7일 · 최대 20G · 속도 제한 완화(컨테이너 로그는 모두 `docker.service` 한 묶음으로 세므로 기본 30초 10000줄은 모자랄 수 있다).
   **이 EC2 의 시스템 로그 전체가 7일 보관이 된다** (sshd · sudo 기록 포함).
2. `seoulisland-logs-archive.sh` → `/usr/local/bin/`, `.service` · `.timer` → `/etc/systemd/system/`, 타이머 켜기.
3. 에러 알림: `seoulisland-error-alert.sh` → `/usr/local/bin/`, `.service` → `/etc/systemd/system/`, 켜고 다시 시작.
   웹훅 URL 파일(`/etc/seoulisland/alert.env`)은 만들지 않는다 — 아래 "에러 알림" 대로 손으로.
4. `/usr/local/bin/seoulisland-activate.sh` 의 `docker run -d --name "$NEW_NAME"` 바로 다음에 한 줄을 넣는다.
   원본은 `seoulisland-activate.sh.bak-<시각>` 로 남기고, 새 파일로 바꿔 끼운다(돌고 있는 배포는 옛 파일을 끝까지 읽음).
   그 줄을 하나로 찾지 못하면 아무것도 바꾸지 않고 멈춘다 → 손으로 넣는다:

   ```bash
     --log-driver journald --log-opt tag="{{.Name}}/$TAG/{{.ID}}" --log-opt mode=non-blocking --log-opt max-buffer-size=25m \
   ```

그다음 컨테이너를 새로 띄운다 (평소 배포와 같은 블루그린 전환):

```bash
sudo /usr/local/bin/seoulisland-activate.sh "$(cat /srv/releases/CURRENT)"
sudo docker inspect -f '{{.HostConfig.LogConfig.Type}}' seoulisland-backend-$(cat /srv/releases/COLOR)   # → journald
sudo systemctl start seoulisland-logs-archive.service; sudo journalctl -u seoulisland-logs-archive -n 5 --no-pager
```

되돌리기: `sudo cp /usr/local/bin/seoulisland-activate.sh.bak-<시각> /usr/local/bin/seoulisland-activate.sh` 후 위 활성화를 다시 실행.
txt 만 끄려면 `sudo systemctl disable --now seoulisland-logs-archive.timer`.

### 컨테이너를 다시 만들어야 하는 이유

로깅 드라이버는 **컨테이너를 만들 때** 정해지고, `docker restart` · `docker update` 로는 바뀌지 않는다.
스크립트만 고치면 지금 떠 있는 색은 계속 `json-file` 이다(지우면 로그도 사라짐). 활성화를 한 번 돌리면 새 색이 `journald` 로 뜨고,
그 뒤 배포마다 새로 뜨는 색이 모두 `journald` 다. 적용 전 `json-file` 로그는 journald 로 옮겨지지 않는다.

## txt 보관 (seoulisland-logs-archive)

| 항목 | 값 |
|---|---|
| 언제 | 매일 00:10 (KST). 그 시각에 EC2 가 꺼져 있었으면 켜진 뒤 한 번 (`Persistent=true`) |
| 무엇을 | 어제 00:00~24:00 (KST) 의 `CONTAINER_NAME=seoulisland-backend-<색>` 로그, 시각순 |
| 한 줄 | `<시각> <호스트> <컨테이너 이름>/<릴리스 TAG>/<컨테이너 ID>[pid]: <로그 한 줄(JSON)>` |
| 권한 | `root:adm`, 폴더 750 · 파일 640 (로그는 가려져 있지만 사용자 활동이 담겨 있다) |
| 지우기 | 오늘 기준 7일 전보다 이른 `YYYY-MM-DD` 폴더와 `errors/YYYY_MMDD_HHMM_errorlog.txt` 만. 그 밖의 파일 · 폴더는 건드리지 않는다 |
| 바꿀 수 있는 값 | 환경 변수 `LOG_KEEP_DAYS`(기본 7) · `LOG_ARCHIVE_DIR` · `LOG_READ_GROUP`(기본 adm) |

- 오늘 로그는 내일 00:10 에 파일이 된다. 지금 것은 `journalctl` 로 보거나 `sudo seoulisland-logs-archive.sh <오늘 날짜>` (그 시각까지만 담긴다. 다음 날 하루치로 덮어씀).
- 빠진 날 다시 받기 (journald 에 남아 있는 7일 안): `sudo seoulisland-logs-archive.sh 2026-11-18`
- 실패하면 반쯤 쓴 파일은 지우고 전에 쓴 txt 는 그대로 둔다. 원인: `sudo journalctl -u seoulisland-logs-archive`
- 다음 실행 시각: `systemctl list-timers seoulisland-logs-archive.timer` · 디스크: `sudo du -sh /var/log/seoulisland/backend /var/log/journal`

## 에러 알림 (Mattermost)

`seoulisland-error-alert.service` 가 늘 켜져 있으면서 blue · green 로그를 `journalctl -f` 로 따라 읽고,
`log.level` 이 `ERROR` 인 줄(과 JSON 이 아닌 `OutOfMemoryError` · `Exception in thread` 같은 JVM 출력)을 Mattermost 채널로 보낸다.
백엔드 코드 · 배포와 따로 돌아서, 이 서비스가 멈춰도 게임 서버에는 영향이 없다.

| 항목 | 값 |
|---|---|
| 묶음 | 첫 에러부터 1분(`ALERT_WINDOW_SEC`) 동안 난 에러를 한 메시지로 |
| 반복 억제 | 같은 에러(색 + 로거 + 예외 종류)는 10분(`ALERT_REPEAT_SEC`)에 한 번만 자세히. 그 사이엔 다음 알림에 건수만 |
| 메시지 | 건수 · 색 · 시각(KST) · 에러 종류별 로거 · 예외 · 메시지 · 스택 앞 12줄 (종류 최대 5개, `ALERT_MAX_ITEMS`) + 에러 파일 경로 + 확인 명령 |
| 에러 파일 | 묶음마다 `/var/log/seoulisland/backend/errors/<YYYY_MMDD_HHMM>_errorlog.txt` (예: `2026_1119_1308_errorlog.txt`, 묶음 시작 시각 KST). 아래 "에러 파일" |
| 실행 | root 로 journal 을 읽되 디스크는 `errors/` 폴더에만 쓴다 (`ProtectSystem=strict` · `ReadWritePaths`). 0번 코어는 쓰지 않는다 |
| 웹훅 URL | `/etc/seoulisland/alert.env` 의 `MATTERMOST_WEBHOOK_URL` (root 만 읽음). **저장소 · 문서 · 채팅에 붙여 넣지 않는다**. 없으면 에러 파일만 남긴다 |
| 못 하는 것 | 이 서비스가 꺼져 있던 동안 난 에러는 알리지 않고 파일도 안 남긴다 (로그는 journald 에 그대로 있다) |

### 에러 파일 (AI 분석용)

에러가 난 1분 묶음마다 txt 파일이 하나 생긴다. Mattermost 로 안 보낸 반복 에러도 파일에는 모두 적는다.

```
/var/log/seoulisland/backend/errors/2026_1119_1308_errorlog.txt
```

| 들어 있는 것 | 설명 |
|---|---|
| 머리말 | 기간(KST) · 에러 건수 · 종류 수 · 서버(색) · 앞뒤 로그를 보는 `journalctl` 명령 |
| 요약 | 건수 · 서버 · 위치(로거) · 예외, 많은 순 |
| 에러마다 | 시각 · 서버 · 릴리스 TAG · 위치 · 예외 · 메시지 · 원인 · **전체 스택** (한 파일에 최대 300건, `ALERT_FILE_MAX`) |

- 같은 분에 묶음이 또 생기면 같은 파일 뒤에 이어 쓴다.
- `root:adm` 640 → ubuntu 가 sudo 없이 읽고 `scp` 로 받는다. 7일 지난 파일은 매일 00:10 `seoulisland-logs-archive` 가 지운다.
- AI 에게 넘길 때: 파일을 그대로 주고 "Spring Boot 게임 서버 에러 로그다. 원인과 고칠 곳을 찾아 달라" 고 묻는다.
  사용자 ID · 닉네임 같은 활동 기록이 있을 수 있으니 팀이 허용한 AI 도구에만 넣는다.
- 앞뒤 맥락(정보 · 경고 로그)이 필요하면 파일 머리말의 `journalctl` 명령을 그대로 실행한다.

```bash
ls -lt /var/log/seoulisland/backend/errors/ | head        # 최근 에러 파일
less /var/log/seoulisland/backend/errors/2026_1119_1308_errorlog.txt
```

내 PC 로 (PowerShell):

```powershell
scp -i K15B206T.pem ubuntu@k15b206.p.ssafy.io:/var/log/seoulisland/backend/errors/2026_1119_1308_errorlog.txt .
```

### 웹훅 만들기 (한 번)

1. Mattermost 에서 알림 받을 채널을 정한다.
2. 왼쪽 위 메뉴 → **통합(Integrations)** → **Incoming Webhooks** → **Add Incoming Webhook** → 채널 고르고 저장 → URL 복사.
   메뉴가 없으면 그 팀에서 웹훅이 꺼져 있다 — 팀 관리자에게 켜 달라고 한다.
3. EC2 에 저장하고 서비스를 다시 시작한다:

   ```bash
   sudo install -d -m 700 /etc/seoulisland
   sudo sh -c 'umask 077; echo "MATTERMOST_WEBHOOK_URL=https://<웹훅 URL>" > /etc/seoulisland/alert.env'
   sudo systemctl restart seoulisland-error-alert
   ```

4. 시험 알림: 에러 한 줄을 찍는 일회용 컨테이너로 확인한다 (이름이 감시 대상이 아니므로 잠깐 대상에 넣어 돌린다):

   ```bash
   sudo systemctl stop seoulisland-error-alert
   sudo bash -c 'set -a; . /etc/seoulisland/alert.env; ALERT_CONTAINERS=seoulisland-alerttest ALERT_WINDOW_SEC=3 timeout 15 /usr/local/bin/seoulisland-error-alert.sh' &
   sleep 3; sudo docker run --rm --name seoulisland-alerttest --log-driver journald eclipse-temurin:21-jre-jammy \
     echo '{"log":{"level":"ERROR","logger":"alert.test"},"message":"Mattermost 알림 시험"}'
   wait; sudo systemctl start seoulisland-error-alert
   ```

### 확인 · 끄기

| 목적 | 명령 |
|---|---|
| 상태 · 최근 기록 | `systemctl status seoulisland-error-alert` · `sudo journalctl -u seoulisland-error-alert -n 20` |
| 보내기 실패 | 위 기록에 `Mattermost 알림 보내기 실패` (URL · 네트워크 확인) |
| 묶음 · 반복 시간 바꾸기 | `/etc/seoulisland/alert.env` 에 `ALERT_WINDOW_SEC=120` · `ALERT_REPEAT_SEC=1800` 를 더하고 다시 시작 |
| 잠깐 끄기 · 다시 켜기 | `sudo systemctl stop seoulisland-error-alert` · `sudo systemctl start seoulisland-error-alert` |
| 아예 끄기 | `sudo systemctl disable --now seoulisland-error-alert` |

## CloudWatch 로 바꾸려면 (AWS 계정 권한이 생기면)

1. EC2 에 IAM Role(Instance Profile) 을 붙이고 `logs:CreateLogGroup` · `logs:CreateLogStream` · `logs:PutLogEvents` 를 준다
   (리소스 `arn:aws:logs:ap-northeast-2:<ACCOUNT_ID>:log-group:/seoulisland/backend` 와 `...:/seoulisland/backend:*`). Access Key 는 파일에 넣지 않는다.
2. 활성화 스크립트의 journald 줄을
   `--log-driver awslogs --log-opt awslogs-region=ap-northeast-2 --log-opt awslogs-group=/seoulisland/backend --log-opt awslogs-create-group=true --log-opt tag="{{.Name}}/$TAG/{{.ID}}" --log-opt mode=non-blocking --log-opt max-buffer-size=25m \`
   로 바꾸고 활성화를 한 번 돌린다. Role 이 없으면 `docker run` 이 실패해 배포가 멈추니(옛 색은 계속 서비스) 1번을 먼저 확인한다.
3. 로그 그룹 보관 기간을 콘솔에서 7일로. txt 가 필요하면 archive 스크립트를 `aws logs filter-log-events` 로 바꾸고 Role 에 `logs:FilterLogEvents` 를 더한다.
