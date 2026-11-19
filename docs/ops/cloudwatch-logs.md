# 백엔드 로그 CloudWatch 보관 (main blue/green)

운영 EC2 배포 구조는 `exec/01_빌드_및_배포_가이드.md` 5 · 6장, 블루그린 견본은 `deploy/activate-drain.sh.sample`.

`seoulisland-backend-blue` · `-green` 의 stdout/stderr 를 Docker `awslogs` 로깅 드라이버로 CloudWatch Logs 에 보낸다.
컨테이너를 `docker rm` 해도 로그는 CloudWatch 에 남는다.

| 항목 | 값 |
|---|---|
| 리전 | `ap-northeast-2` (서울) |
| 로그 그룹 | `/seoulisland/backend` (없으면 드라이버가 만든다: `awslogs-create-group=true`) |
| 로그 스트림 | `<컨테이너 이름>/<릴리스 TAG>/<컨테이너 ID 12자>` 예: `seoulisland-backend-green/20261119-153012-af53715/3f2a9c1d0b7e` |
| 자격 증명 | **EC2 Instance Profile(IAM Role) 만.** Access Key 를 코드 · compose · env 파일에 넣지 않는다 |
| 설정 위치 | `/usr/local/bin/seoulisland-activate.sh` 의 새 색 `docker run` (견본 `deploy/activate-drain.sh.sample` 의 `--log-driver awslogs` ~ `max-buffer-size` 줄) |

스트림 이름을 이렇게 나눈 이유:

- 배포 중에는 blue 와 green 이 잠깐 같이 뜬다. 스트림에 색(컨테이너 이름)이 들어 있어 두 색이 한 스트림을 공유하지 않는다.
- 같은 색도 배포마다 새 컨테이너다. 릴리스 TAG 와 컨테이너 ID 가 붙어 있어 지난번 blue 와 이번 blue 의 로그가 섞이지 않는다.
- `mode=non-blocking` · `max-buffer-size=25m`: CloudWatch 로 못 보내는 동안 앱 stdout 이 멈추지 않는다. 25MB 버퍼가 차면 그 사이 로그만 버린다.

## EC2 IAM Role 최소 권한

EC2 에 붙은 IAM Role(Instance Profile)에 아래 정책을 넣는다. 로그는 컨테이너가 아니라 EC2 호스트의 Docker 데몬이 보내므로,
IMDSv2 hop limit 을 바꿀 필요가 없다. `<ACCOUNT_ID>` 는 AWS 계정 번호.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SeoulislandBackendLogs",
      "Effect": "Allow",
      "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents", "logs:FilterLogEvents"],
      "Resource": [
        "arn:aws:logs:ap-northeast-2:<ACCOUNT_ID>:log-group:/seoulisland/backend",
        "arn:aws:logs:ap-northeast-2:<ACCOUNT_ID>:log-group:/seoulisland/backend:*"
      ]
    }
  ]
}
```

- 로그 보내기에는 앞의 세 권한(`CreateLogGroup` · `CreateLogStream` · `PutLogEvents`)만 있으면 된다.
  `logs:FilterLogEvents` 는 아래 "EC2 에 일주일치 txt 로 남기기" 에서 하루치 로그를 읽어 올 때만 쓴다. txt 를 안 쓰면 뺀다.
- `logs:CreateLogGroup` 은 그룹이 없을 때 처음 한 번만 쓴다. 콘솔에서 그룹을 미리 만들었다면 빼도 된다.
- 드라이버가 만든 그룹은 보관 기간이 "만료 없음" 이다. 콘솔에서 **1주(7일)** 로 정한다 (아래 txt 보관과 같은 기간.
  EC2 Role 에는 `logs:PutRetentionPolicy` 를 주지 않는다).
- Role 이 없거나 권한이 모자라면 `docker run` 이 `failed to initialize logging driver` 로 실패한다.
  활성화 스크립트는 전환 전에 멈추므로 옛 색이 계속 서비스하지만, **배포는 실패한다.** 그래서 아래 1번 확인을 먼저 한다.

## 적용 순서 (EC2 에서)

1. Role · 권한 확인 — 일회용 컨테이너로 한 줄을 보내 본다. 실패하면 2번으로 가지 않는다.

   ```bash
   sudo docker version --format '{{.Server.Version}}'   # 20.10 이상이어야 docker logs 가 계속 된다 (dual logging)
   sudo docker run --rm --log-driver awslogs \
     --log-opt awslogs-region=ap-northeast-2 --log-opt awslogs-group=/seoulisland/backend \
     --log-opt awslogs-create-group=true --log-opt tag='preflight/{{.ID}}' \
     eclipse-temurin:21-jre-jammy echo cloudwatch-ok
   ```

   CloudWatch 콘솔의 `/seoulisland/backend` 에 `preflight/...` 스트림과 `cloudwatch-ok` 가 보이면 된다.
2. `sudo cp /usr/local/bin/seoulisland-activate.sh /usr/local/bin/seoulisland-activate.sh.bak` 로 백업한 뒤,
   새 색 `docker run -d --name "seoulisland-backend-$NEW"` 줄 바로 아래에 견본의 `--log-driver awslogs` ~ `max-buffer-size=25m` 6줄을 넣는다.
   `$TAG` 는 활성화 스크립트의 첫 인자(릴리스 TAG) 변수 이름에 맞춘다. 포트 · env 파일 · 이미지 · nginx 전환 줄은 건드리지 않는다.
3. 문법 확인: `sudo bash -n /usr/local/bin/seoulisland-activate.sh`
4. 컨테이너 다시 만들기: `sudo /usr/local/bin/seoulisland-activate.sh "$(cat /srv/releases/CURRENT)"`
   (같은 TAG 로 쉬는 색에 새 컨테이너를 띄우고 nginx 를 넘긴 뒤 옛 색을 내린다. 평소 배포와 같은 무중단 전환)
5. 확인: `sudo docker inspect -f '{{.HostConfig.LogConfig.Type}}' seoulisland-backend-$(cat /srv/releases/COLOR)` → `awslogs`

되돌리기: 백업(`.bak`)을 제자리에 복사하고 4번을 다시 실행한다.

## 컨테이너를 다시 만들어야 하는 이유

로깅 드라이버는 **컨테이너를 만들 때** 정해지고, `docker restart` · `docker update` 로는 바뀌지 않는다.
스크립트만 고치면 지금 떠 있는 색은 계속 `json-file` 로 남는다(지우면 로그도 사라짐).
4번처럼 활성화 스크립트를 한 번 돌려야 새 컨테이너가 `awslogs` 로 뜬다. 다음 배포부터는 새로 뜨는 색이 모두 `awslogs` 다.
적용 전 `json-file` 로그는 CloudWatch 로 옮겨지지 않으므로, 필요하면 옛 색을 내리기 전에 `docker logs` 로 따로 받아 둔다.

## CloudWatch 에서 로그 보기

- 콘솔: CloudWatch → 리전 **아시아 태평양(서울)** → 로그 → 로그 그룹 → `/seoulisland/backend` → 로그 스트림.
  스트림 검색칸에 `seoulisland-backend-blue` 또는 `-green` 을 넣으면 그 색만, 릴리스 TAG 까지 넣으면 그 배포만 보인다.
- Logs Insights: 로그 그룹 `/seoulisland/backend` 를 고르고 시간 범위를 정한 뒤 쿼리한다. `prod` 로그는 한 줄 JSON(ECS)이라
  `log.level` · `message` · `error.stack_trace` 같은 필드를 바로 쓴다.

  ```
  fields @timestamp, @logStream, log.level, message
  | filter @logStream like /seoulisland-backend-green/
  | filter log.level = "ERROR"
  | sort @timestamp desc
  | limit 200
  ```

- CLI (CloudWatch 읽기 권한이 있는 PC 에서):
  `aws logs tail /seoulisland/backend --region ap-northeast-2 --log-stream-name-prefix seoulisland-backend-blue --since 30m --follow`
- EC2 안에서는 `sudo docker logs` 도 그대로 된다 (Docker 가 로컬에 작은 사본을 따로 둔다). 컨테이너를 지우면 이 사본은 사라진다.
- 지난 7일 로그를 파일로 보려면 EC2 의 `/var/log/seoulisland/backend/<날짜>/` (아래).

## EC2 에 일주일치 txt 로 남기기

매일 00:10(한국 시간)에 systemd 타이머가 `seoulisland-logs-archive.sh` 를 돌린다. 이 스크립트는 다음을 한다.

1. CloudWatch 에서 **어제(00:00~23:59:59 KST)** 의 로그를 색별로 받아 txt 로 쓴다.
2. 오늘 기준 7일 전보다 오래된 날짜 폴더를 지운다. 늘 어제부터 7일치가 남는다.

CloudWatch 보관 기간도 7일로 두면 일주일이 지난 로그는 양쪽 모두에서 사라진다.

| 항목 | 값 |
|---|---|
| 파일 | `/var/log/seoulisland/backend/<YYYY-MM-DD>/seoulisland-backend-blue.txt` · `-green.txt` |
| 한 줄 | `<로그 스트림>` 탭 `<로그 한 줄(JSON)>`, 시각순. 스트림에 색 · 릴리스 TAG · 컨테이너 ID 가 들어 있다 |
| 권한 | root 소유, 폴더 750 · 파일 640 (로그는 가려져 있지만 사용자 활동이 담겨 있다) |
| 저장소 사본 | `deploy/roles/ec2/seoulisland-logs-archive.sh` · `.service` · `.timer` |
| 바꿀 수 있는 값 | 환경 변수 `LOG_KEEP_DAYS`(기본 7) · `LOG_ARCHIVE_DIR` · `LOG_GROUP` · `LOG_REGION` |

오늘 로그는 내일 00:10 에 파일이 된다. 오늘 것을 바로 봐야 하면 CloudWatch 콘솔을 쓰거나, 날짜를 줘서 손으로 돌린다
(그 시각까지의 로그만 담긴다. 다음 날 타이머가 하루치로 덮어쓴다).

### 설치 (EC2 에서, 한 번)

1. EC2 Role 정책에 `logs:FilterLogEvents` 가 들어 있는지 확인하고(위 정책), CloudWatch 콘솔에서 `/seoulisland/backend` →
   작업 → 보존 설정 편집 → **1주(7일)**.
2. aws CLI: `aws --version` 이 없으면 `sudo snap install aws-cli --classic`
3. 스크립트와 타이머 설치:

   ```bash
   cd /srv/s15p31b206
   sudo install -m 755 deploy/roles/ec2/seoulisland-logs-archive.sh /usr/local/bin/
   sudo install -m 644 deploy/roles/ec2/seoulisland-logs-archive.service deploy/roles/ec2/seoulisland-logs-archive.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now seoulisland-logs-archive.timer
   ```

4. 바로 한 번 돌려 확인: `sudo systemctl start seoulisland-logs-archive.service && sudo journalctl -u seoulisland-logs-archive -n 20 --no-pager`
   → `.../seoulisland-backend-blue.txt: N줄` 이 나오면 된다. 다음 실행 시각은 `systemctl list-timers seoulisland-logs-archive.timer`.

### 쓰는 법

| 목적 | 명령 (EC2) |
|---|---|
| 남아 있는 날짜 | `ls /var/log/seoulisland/backend/` |
| 어제 green 의 오류만 | `sudo grep '"ERROR"' /var/log/seoulisland/backend/$(date -d yesterday +%F)/seoulisland-backend-green.txt` |
| 빠진 날 다시 받기 (CloudWatch 에 남아 있는 7일 안) | `sudo seoulisland-logs-archive.sh 2026-11-18` |
| 내 PC 로 가져오기 | `scp -i <키>.pem ubuntu@k15b206.p.ssafy.io:/var/log/seoulisland/backend/<날짜>/*.txt .` (먼저 EC2 에서 `sudo cp` 로 ubuntu 가 읽을 수 있는 곳에 복사) |
| 디스크 사용량 | `sudo du -sh /var/log/seoulisland/backend` |

- 실패하면(권한 · 네트워크) 반쯤 받은 파일은 지우고, 전에 받은 txt 는 그대로 둔다. 원인은 `journalctl -u seoulisland-logs-archive`.
- 7일보다 오래된 날짜를 손으로 받으면 같은 실행의 정리 단계에서 바로 지워진다.
- 지우는 것은 날짜 이름(`YYYY-MM-DD`) 폴더뿐이다. 그 밖의 파일 · 폴더는 건드리지 않는다.

## 장애 때 blue / green 구분하기

1. 그 시각에 켜져 있던 색과 TAG: `/srv/releases/HISTORY` (배포 시각 · TAG), `/srv/releases/COLOR` (지금 색),
   nginx `/etc/nginx/conf.d/seoulisland-upstream.conf` 의 포트(8081 = blue, 8082 = green).
2. 스트림 이름에 색과 TAG 가 들어 있으므로, 그 색 · TAG 의 스트림만 고르거나 Insights 에서 `@logStream like /<색>\/<TAG>/` 로 거른다.
3. 배포 도중 장애라면 두 색을 모두 본다. 옛 색은 drain 중(남은 방만 처리), 새 색은 nginx 가 막 넘어온 상태다.
   Insights 에서 `stats count(*) by @logStream` 으로 시각별 어느 색에서 오류가 났는지 나눠 본다.
4. 새 색이 준비 확인에서 실패해 지워졌어도 그 컨테이너의 기동 로그(Flyway 오류 등)는 CloudWatch 스트림에 남아 있다.
