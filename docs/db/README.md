# DB 스키마 문서 안내

## 정본은 Flyway 마이그레이션이다

MVP 3부터 실제 스키마의 **단일 정본은 `backend/src/main/resources/db/migration/` 의 Flyway SQL** 이다.

| 파일 | 내용 |
|---|---|
| `V1__foundation.sql` | 콘텐츠 버전·월드·계정·인증·플레이어·아이템 정의·업무 작업·코인 원장·고유 자산·소유권 이전·outbox·Spring Session |
| `V2__mvp3_generation.sql` | MVP 3 업로드·생성 작업·검사 결과·차량 템플릿·스타일 프로필·영구 자산·차량·활성 차량 |
| `V3__legacy_demo.sql` | 레거시 `/api` 데모 테이블 (`player`, `player_item`, `game_record`) |
| `V4__seed_mvp3.sql` | 기본 콘텐츠 버전·월드·자동차 템플릿·스타일 프로필 |

`spring.jpa.hibernate.ddl-auto=validate` 이므로 엔티티가 이 SQL 과 어긋나면 애플리케이션이 뜨지 않는다.
`MigrationAndConstraintTest` 가 빈 DB 에 전부 적용되는지, 재실행이 안전한지, 제약조건이 실제로 막는지를 검증한다.

**이미 적용된 마이그레이션 파일은 수정하지 않는다.** 스키마를 바꿀 때는 새 버전을 추가한다
(`docs/convention/GIT_CONVENTION.md` §5).

## 마이그레이션 버전 규칙

V72 까지는 "마지막 번호 + 1" 로 붙였다. 그런데 여러 브랜치가 같은 main 에서 갈라지면 모두 같은
"마지막 + 1" 을 잡는다. 파일 이름이 달라 git 은 충돌로 잡지 못하고, 머지 뒤 Flyway 가 뜰 때 터져서
번호를 옮기는 커밋이 계속 생겼다.

**V73 부터는 버전에 UTC 타임스탬프를 쓴다.**

```bash
./scripts/new-migration.sh supercar_models
# → backend/src/main/resources/db/migration/V20261023153012__supercar_models.sql
```

- 형식: `V<yyyyMMddHHmmss>__<snake_case 설명>.sql` (UTC). 스크립트 없이 만들면 `date -u +%Y%m%d%H%M%S` 값을 쓴다.
- 기존 `V1`~`V72` 는 그대로 둔다. 타임스탬프가 훨씬 큰 수라 그 뒤에 적용된다.
- `spring.flyway.out-of-order: true` 이므로 먼저 만든 브랜치가 나중에 머지돼도 적용된다.
  대신 **브랜치끼리 적용 순서는 보장되지 않는다.** 다른 브랜치의 마이그레이션에 기대야 한다면
  그 브랜치가 main 에 머지된 뒤 main 을 반영하고 새 파일을 만든다.
- `MigrationVersionTest` 가 중복 버전과 형식 위반을 잡는다. 커밋 전 `./gradlew test` 로 확인한다.

## `mvp4-postgresql.sql` 의 위치

`docs/db/mvp4-postgresql.sql` 은 MVP 4 창작 거래소의 **구현 전 설계 초안**이다. 아직 마이그레이션으로
옮기지 않았으므로 실제 DB 에는 없다. MVP 4 구현 시 `V5__mvp4_marketplace.sql` 등으로 옮기고,
그 시점에 이 문서의 표를 갱신한다.

## MVP 3 스키마를 별도 `.sql` 문서로 두지 않는 이유

`docs/db/mvp3-postgresql.sql` 을 따로 만들면 마이그레이션과 내용이 둘로 갈라져 서로 어긋난다.
MVP 4 초안과 달리 MVP 3 은 이미 구현되어 적용 가능한 SQL 이 저장소 안에 있으므로,
설계 의도(컬럼 선택 이유·문서와 다른 결정)는 각 마이그레이션 파일 상단 주석과
`docs/mvp3/IMPLEMENTATION_CHECKLIST.md` §0.3 DELTA 표에 적고 DDL 은 복제하지 않는다.

스키마 전체를 한 파일로 보고 싶으면 다음으로 덤프한다.

```bash
docker compose exec postgres pg_dump -U seoulisland -d seoulisland --schema-only
```
