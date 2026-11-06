# 제한된 경험 학습 (로드맵 9단계)

처음부터 자기 프롬프트나 코드를 고치게 하지 않는다. 숫자 몇 개만, 정해진 범위 안에서, 천천히 배운다.

## 배우는 것 (허용 이름공간)

| 키 | 범위 | 쓰는 곳 |
|---|---|---|
| `success.<활동>` | 0~1 | 행동 선택 가중치 |
| `duration_ms.<활동>` | 0~6시간 | 시간당 벌이 · 계획 |
| `income.<활동>` | ±10만 냥 | 시간당 벌이 · 하루 수입 추정(목표 관리자 단기 목표) |
| `cost.<활동>` | 0~100만 냥 | 비용 추정 |
| `strategy.minigame.<게임>` | 0~10만 | 미니게임 고르기 (벌이 좋은 게임 0.6~1.6 배, 안 해 본 게임 1) |
| `interest.<활동>` | −1~1 | 취향 · 관심 |
| `partner.<상대>` | −1~1 | 상대별 선호 (같이 놀면 +) — 서버가 닉네임을 플레이어 id 로 바꿔 저장 |

## 배우지 않는 것 (금지)

키 이름에 `limit` · `cap` · `budget` · `economy` · `price` · `reward` · `auth` · `role` · `admin` · `permission` · `password` · `prompt` · `system` · `code` · `safety` · `rule` 이 들어가면 서버가 `FORBIDDEN_LEARNING_KEY` 로 거절한다. 허용 이름공간 밖의 키도 거절한다 (DB 제약도 같음).
즉 안전 한도 · 경제 규칙 · 인증 · 권한 · 자기 코드 · 장기 프롬프트는 학습 경로가 없다.

## 어떻게 바뀌나

- 이동 평균: `새 값 = 옛 값 + 학습률 × (관찰 − 옛 값)`, 학습률은 0.05~0.3 으로 자른다. 관찰값도 범위로 자른다.
- 행동 선택에 주는 영향은 0.7~1.3 배 (표본 3개 전엔 영향 없음). 성격 · 목표 · 경제 한도 · 서버 규칙보다 앞서지 않는다.
- 관리자: `GET /api/v1/admin/agents/{id}/learning`, 잘못 배운 값 지우기 `DELETE …/learning?namespace=&reason=` (감사 기록).

## API

```text
POST /api/v1/agent/learning/observations   { observations:[{ key, value, weight?, partnerName? }] }  (1~30개, 한 묶음은 한 트랜잭션)
GET  /api/v1/agent/learning
```
