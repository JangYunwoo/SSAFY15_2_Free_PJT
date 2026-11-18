# 3. DB 덤프 파일 (최신본)

| 파일 | 내용 | 크기 |
|---|---|---|
| `seoulisland_dump_20261118.sql` | **스키마 + 기준 데이터** 전체 덤프 (pg_dump plain SQL, UTF-8) | 약 0.9 MB |
| `seoulisland_schema_only_20261118.sql` | 스키마만 (ERD 를 다시 그릴 때 참고용) | 약 0.6 MB |

## 무엇을 담았나

- 기준 소스: `master` 브랜치 `0587fe568` (2026-11-18)
- DBMS: PostgreSQL 16.15 (`postgres:16` 도커 이미지)
- 만든 방법: 빈 PostgreSQL 16 에 `backend/src/main/resources/db/migration` 의 Flyway 마이그레이션 **352개**를
  운영과 같은 설정(`out-of-order=true`)으로 모두 적용한 뒤 `pg_dump --no-owner` 로 떴다.
- 결과: 스키마 `public`(테이블 310개) + `admin_ro`(관리자 읽기 전용 뷰), Flyway 최신 버전 `20261114052710`

들어 있는 기준 데이터(마이그레이션이 넣는 값) 예:

| 테이블 | 행 수 | 설명 |
|---|---|---|
| `flyway_schema_history` | 352 | 적용된 마이그레이션 이력 |
| `agent_utterance_templates` | 295 | AI 주민 대사 틀 |
| `activity_spots` | 216 | 활동 지점 |
| `fish_species` | 200 | 물고기 도감 |
| `property_parcels` · `property_price_history` | 47 · 58 | 부동산 매물 · 시세 |
| `story_discoverable_places` | 43 | 발견할 명소 |
| `quest_definitions` · `quest_checkpoints` | 21 · 41 | 퀘스트 |
| `vehicle_models` | 25 | 차량 모델 |

> **운영 서버의 회원 데이터는 들어 있지 않다.** `accounts` · `players` 등 사용자 테이블은 비어 있다.
> 운영 DB 에는 실제 회원의 아이디 · 비밀번호 해시 · 채팅 기록이 있어 저장소에 올리지 않았다.
> 이 덤프만으로 서비스는 정상 기동하며, 회원가입부터 새로 시작하면 된다.
> 운영 데이터가 필요하면 아래 "운영 DB 에서 직접 뜨기"를 따른다.

## 복원 방법

마이그레이션이 `admin_readonly` 라는 DB 역할에 권한을 주기 때문에, **새 PostgreSQL 에는 그 역할을 먼저 만들어야** 한다
(없으면 `ERROR: role "admin_readonly" does not exist` 로 멈춘다).

```bash
# 1) PostgreSQL 16 준비 (프로젝트 루트의 compose.yml — .env 에 DB_PASSWORD 필요)
docker compose up -d postgres

# 2) 읽기 전용 역할 만들기 (한 번만)
docker compose exec postgres psql -U seoulisland -d postgres -c \
  "CREATE ROLE admin_readonly LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION CONNECTION LIMIT 3"

# 3) 덤프 넣기 (비어 있는 seoulisland DB 에)
docker compose cp exec/03_DB_덤프/seoulisland_dump_20261118.sql postgres:/tmp/dump.sql
docker compose exec postgres psql -U seoulisland -d seoulisland -v ON_ERROR_STOP=1 -f /tmp/dump.sql

# 4) 확인: 테이블 310 · 마이그레이션 352
docker compose exec postgres psql -U seoulisland -d seoulisland -Atc \
  "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'; select count(*) from flyway_schema_history"
```

- 위 순서로 완전히 새 PostgreSQL 16 컨테이너에 복원해 테이블 310개 · 이력 352행 · `fish_species` 200행이 그대로 들어가는 것을 확인했다 (2026-11-18).
- 이미 테이블이 있는 DB 에는 넣지 않는다. 지우고 다시 하려면 `docker compose down -v` (볼륨 삭제 — 되돌릴 수 없음) 뒤 1) 부터.
- 관리자 콘솔의 "읽기 전용 SQL 창"까지 쓰려면 `ALTER ROLE admin_readonly PASSWORD '<값>'` 으로 비밀번호를 정하고
  같은 값을 백엔드 환경 변수 `ADMIN_READONLY_DB_PASSWORD` 에 넣는다. 안 쓰면 생략해도 된다.

### 덤프 없이도 된다

덤프를 넣지 않고 빈 DB 로 백엔드를 켜도 Flyway 가 같은 스키마 · 기준 데이터를 만든다 (`ddl-auto` 는 `validate`).
덤프는 "백엔드를 켜지 않고 DB 만 보고 싶을 때"와 제출용이다.

## 운영 DB 에서 직접 뜨기

운영 EC2 에 접속할 수 있는 사람만 할 수 있다. 자세한 절차는 `01_빌드_및_배포_가이드.md` 의 "DB 백업 · 복구"를 본다.

```bash
# 운영 EC2 에서
sudo /usr/local/bin/seoulisland-db-backup.sh        # 덤프 파일 경로를 출력한다
```

운영 덤프에는 개인정보(이메일 · 비밀번호 해시 · 채팅)가 있으므로 Git 에 올리지 않는다.
