# 작업 규칙 (AI 에이전트 공통)

## DB 마이그레이션 (Flyway)

- 새 마이그레이션은 **반드시** `./scripts/new-migration.sh <snake_case_설명>` 으로 만든다.
  버전은 UTC 타임스탬프다: `V20261023153012__supercar_models.sql`.
- "마지막 번호 + 1"(`V73__...`) 로 만들지 않는다. 브랜치끼리 번호가 겹친다.
- 이미 적용된 마이그레이션 파일은 수정하거나 이름을 바꾸지 않는다. 고칠 게 있으면 새 파일을 추가한다.
- 다른 브랜치의 마이그레이션에 기대야 하면 그 브랜치가 develop 에 머지된 뒤에 만든다 (적용 순서가 보장되지 않는다).
- 일반 개발 기준선과 MR 대상은 `develop`이다. 운영 배포는 `develop → main` MR 또는 `main` 핫픽스로만 진행한다. 상세: `docs/release-branch-workflow.md`.
- 자세한 내용: `docs/db/README.md` "마이그레이션 버전 규칙"

## Testing

- 백엔드 전체 테스트: `cd backend && ./gradlew test` (`gradlew.bat test` on Windows)
- 프론트엔드 전체 테스트: `cd frontend && npm test`
- 새 함수와 버그 수정에는 대응하는 회귀 테스트를 추가한다.
- 조건 분기가 추가되면 성공·실패 경로를 모두 검증한다.
- 기존 테스트를 깨뜨리는 변경은 커밋하지 않는다.

## Affected-test skill

- 코드 구현, 리뷰, MR 준비, CI 변경 시 `.agents/skills/affected-tests/SKILL.md`를 읽고 따른다.
- 관련 테스트 선택기가 전체 테스트를 요구하면 임의로 축소하지 않는다.
