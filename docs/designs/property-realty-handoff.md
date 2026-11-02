# 부동산 화면 인계 (문종빈 → 고나현)

상태: **확정** (2026-11-01, 11번 a !1198 · b !1203 · c !1207 머지 뒤 코드 기준으로 맞춤). 6장 질문 Q1~Q6 의 고나현 답만 남았다.
설계 · 근거: [`문종빈/1031/11번작업-추가할일-진행중.md`](../../문종빈/1031/11번작업-추가할일-진행중.md) · 과거 설계 [`property-economy-mvp.md`](property-economy-mvp.md)

## 1. 누가 무엇을

| 고나현 | 문종빈 (서버) |
|---|---|
| 부동산 화면 `components/RealtyShop.jsx`, `game/housing.js`, `game/loans.js`, `game/propertyDashboard.js`, 가구 · 홈데코 · 단독주택 넓히기 UX | 매매 · 대출 · 유지비 · 판매 견적 · 압류 규칙, 서버 검증, 오류 코드, 설정 키 |
| **차 · 집 가격 숫자** (새 Flyway 로 `property_parcels.base_price` 수정, `shared/home-sites.json`) | 가격 *계산식* (판매 견적 · LTV · 이자) |

화면은 가격 · 금액 · 소유자를 **계산하지 않는다.** 서버 응답 값을 그대로 보여 주고, 버튼을 누를 때 id 와 금액(대출 · 상환만)만 보낸다.

## 2. API (모두 `/api/v1`, 쓰기는 `Idempotency-Key` 필수 · 재시도는 같은 키)

| 화면 동작 | API | 보내는 것 | 받는 것 (주요 필드) |
|---|---|---|---|
| 매물 목록 | `GET /properties` | — | `maxProperties`, `heldProperties`, `items[]{parcelId, parcelCode, name, district, propertyType, propertyClass, classDisplayName, price, incomePerMinute, maintenancePerMinute, netIncomePerMinute, paybackMinutes, status(AVAILABLE·SOLD·MINE·UNAVAILABLE), ownerName, spaceId(남의 집이고 구경 가능할 때만), buildingCode, unitLabel, requirements{maxProperties, heldProperties, coinBalance, blockers[]}, furnitureAllowance}` |
| 매물 상세 (구매 확인 직전) | `GET /properties/{parcelId}` | — | 위 항목 하나 (서버 가격 재확인) |
| 시세 이력 | `GET /properties/{parcelId}/market` | — | `parcelId`, `currentPrice`, `history[]{price, recordedAt}`, `pricingModel: SYSTEM_QUOTE`, `asOf`, `ownerName` |
| 현금 구매 | `POST /property-parcels/{parcelId}/purchase` | 본문 없음 | 201 `{operationId, propertyId, parcelId, spaceId, price, coinBalance, releasedFloors?}` |
| 대출 끼고 구매 | `POST /loans/mortgage` | `{parcelId, loanAmount}` | 201 위 + `loan`(대출 한 건, 아래 `loans[]` 모양) |
| 단독주택 사기 / 대출로 | `POST /home-sites/purchase` / `POST /loans/mortgage-home` | `{roof, wall}` / `+loanAmount` | 201 현금 구매 응답 + `homeSite: true`, `look{roof, wall}`, `placement: null` (+ 대출이면 `loan`) |
| 내 부동산 | `GET /me/properties` | — | `serverTime`, `maxProperties`, `heldProperties`, `items[]{propertyId, parcelId, name, propertyClass, status, purchasePrice, purchasedAt, spaceId, layoutVersion, homeSite, placement, homeLevel, wallpaper, floor, claimableIncome, sellQuote{currentPrice, purchasePrice, basis(견적 기준 가격), gross, fee, payout, paybackMinutes}, canSell, sellBlockers[]{code, message, details}}` |
| 판매 | `POST /me/properties/{id}/sell` | 본문 없음 | 200 `{operationId, propertyId, name, currentPrice, purchasePrice, basis, gross, fee, payout, settledIncome, coinBalance}` |
| 거래 내역 | `GET /me/property-transfers` | — | `items[]{transferId, propertyId, propertyName, transferType: CREATE·SALE, counterparty, createdAt, ...}` |
| 대출 현황 · 규칙 | `GET /loans` | — | `rules{dailyRatePct, termDays, graceDays, ltvPct, minCash, maxCash, maxActive, dayMinutes}`, `serverTime`, `overdue`, `loans[]{loanId, kind, propertyId, propertyName, principal, principalLeft, interestLeft, owed, interestPaid, dailyRatePct, status: ACTIVE·OVERDUE·PAID·FORECLOSED, createdAt, dueAt, forecloseAt, closedAt}`, `collateral[]{propertyId, name, price, outstanding, cashLimit}` |
| 현금 대출 | `POST /loans/cash` | `{propertyId, amount}` | 201 `{operationId, loan, coinBalance}` |
| 상환 | `POST /loans/{loanId}/repayments` | `{amount}` | 201 `{operationId, paid, interestPaid, principalPaid, coinBalance, loan}` |
| 유지비 | `GET /me/upkeep`, `POST /me/upkeep/settle` | 본문 없음 | `bill{weekStart, homes, homeAmount, vehicles, vehicleAmount, total, premiumApartment}`, `settledThisWeek`, `recent[]`, `rates{homeWeekly{STUDIO,DELUXE,PENTHOUSE}, vehicleWeekly, maxBilledVehicles}`, `coinBalance` |
| 들어가기 / 나가기 | `POST /spaces/{id}/enter` `{returnPosition{x,z,ry}}` / `POST /spaces/{id}/exit` | | `canEdit`(주인만 true) |
| 가구 배치 | `GET/PUT /spaces/{id}/placements` | `{layoutVersion, items[]}` | 409 `STALE_VERSION` 이면 다시 불러오기 |
| 단독주택 넓히기 | `POST /me/properties/{id}/home-expansion` | `{level}` (다음 단계) | |
| 지역 요약 | `GET /property-market/summary` | — (쿼리 값 무시) | `asOf`, `tradeWindowDays`(7), `cacheSeconds`(60), `districts[]{district, parcels, remaining, minPrice, maxPrice, recentTrades}` |

**성공 뒤 다시 받기:** 구매 · 판매 · 대출 · 상환 뒤에는 지갑 + `GET /properties` + `GET /me/properties` + `GET /loans` 를 다시 받는다 (화면에서 숫자를 더하고 빼지 않는다).

## 3. 화면 상태

| 상태 | 조건 (서버 값) | 보여 줄 것 |
|---|---|---|
| 살 수 있음 | `status=AVAILABLE`, `blockers=[]` | 가격, [사기] [대출로 사기] |
| 냥 부족 | `blockers` 에 `INSUFFICIENT_COIN` | 모자란 금액, [대출로 사기] (계약금 = 가격 × (100 − `rules.ltvPct`)%) |
| 한도 | `PROPERTY_LIMIT_REACHED` | "부동산은 {maxProperties}개까지" (숫자는 응답 값) |
| 내 집 | `status=MINE` | [들어가기] [관리] |
| 남의 집 | `status=SOLD` | 주인 이름, `spaceId` 있으면 [구경하기] |
| 판매 중지 | `UNAVAILABLE` | 회색 |
| 팔 수 있음 | `canSell=true` | `sellQuote.payout` (받는 돈), `fee`, `purchasePrice`(산 값) · `currentPrice`(지금 값) · `basis` |
| 담보라 못 팖 | `sellBlockers[].code=PROPERTY_COLLATERALIZED` `details{loanStatus, activeLoans}` (판매 API 409 의 details 는 `{loans[]{loanId, status}}`) | `details.loanStatus=OVERDUE` 면 압류 경고 + [은행 가기] |
| 재판매 대기 | `sellBlockers[].code=PROPERTY_RESALE_COOLDOWN` `details.availableAt` | 남은 시간 (기본 꺼짐이라 보통 안 나옴) |
| 연체 | `GET /loans` `status=OVERDUE` | 압류 시각 `forecloseAt`, [갚기] |
| 요청 중 | — | 버튼 잠금, 같은 키로 재시도 |

## 4. 오류 코드 → 문구

이미 `game/housing.js` `PROPERTY_MESSAGES`, `game/loans.js` `MESSAGES` 에 대부분 있다. 전체 표는 11번 문서 5-2.
추가할 것: `PROPERTY_RESALE_COOLDOWN` ("산 지 얼마 안 된 집은 {남은 시간} 뒤에 팔 수 있어요"), `IDEMPOTENCY_KEY_REUSED` (일반 오류 문구).
고칠 것: `loans.js` 의 `TOO_MANY_LOANS: '대출은 동시에 3건까지예요'`, housing 의 "5개까지" — 숫자를 응답(`rules.maxActive`, `maxProperties`)에서 읽기 (서버 값이 설정으로 바뀔 수 있음).

## 5. 필요한 자산

- 펜트하우스 · 고급 매물 배지 (프리미엄 아파트 장기 목표 표시).
- 판매 확인 창의 "산 값 / 지금 값 / 받는 돈" 3단 표시 레이아웃.
- 연체 · 압류 경고 아이콘 (지금은 문구만).
- (선택) 지역 요약 카드 — 지역별 남은 매물 수.

## 6. 고나현 확인 (11번 문서 7장)

| # | 질문 | 상태 |
|---|---|---|
| Q1 | 펜트하우스 8,800 → 12,500 | 미답 (고나현 확인 필요) |
| Q2 | 첫 차 4,800 → 3,000~3,500 | 미답 (고나현 확인 필요) |
| Q3 | 유지비 표(80/150/400 · 차 60) 유지, 13번 재화 회수 표에서 결정 | 미답 (고나현 확인 필요) |
| Q4 | 펜트하우스 공급을 처음부터 1~2채 더 풀지 | 미답 (고나현 확인 필요) |
| Q5 | 판매 창에 산 값 · 지금 값 · 받는 돈 셋 다 보여 줄지 | 미답 (고나현 확인 필요) |
| Q6 | 고정 숫자 문구(`대출은 동시에 3건까지예요` 등)를 응답 `rules` 값으로 | 미답 (고나현 확인 필요) |

## 6-1. 설정 키 (서버 · 환경 변수, 기본값 = 예전 동작)

- `app.property.*`: `PROPERTY_SELL_BASIS`(CURRENT) · `PROPERTY_MAX_HELD`(5) · `PROPERTY_SELL_RATE_BP` · `PROPERTY_SELL_FEE_BP`(비우면 등급별 DB 값) · `PROPERTY_RESALE_COOLDOWN_MINUTES`(0=끔) · `PROPERTY_RELEASE_FLOORS`(3)
- `app.loan.*`: `LOAN_DAY_MINUTES`(1440) · `LOAN_LTV_PCT`(70) · `LOAN_DAILY_RATE_BPS`(100) · `LOAN_TERM_DAYS`(14) · `LOAN_GRACE_DAYS`(7) · `LOAN_MIN_CASH`(10) · `LOAN_MAX_CASH`(500) · `LOAN_MAX_ACTIVE`(3)
- `app.upkeep.*`: `UPKEEP_HOME_STUDIO`(80) · `UPKEEP_HOME_DELUXE`(150) · `UPKEEP_HOME_PENTHOUSE`(400) · `UPKEEP_VEHICLE_WEEKLY`(60) · `UPKEEP_MAX_BILLED_VEHICLES`(3)
- `app.story.*`: `STORY_FIRST_HOME_REPAY_BPS`(0) · `STORY_FIRST_HOME_MIN_LOAN`(100) · `STORY_PREMIUM_REQUIRES_NO_LOAN`(false). 켜면 화면은 메인 스토리 `stepProgress`(REPAY_STORY_LOAN: current=갚은 원금, target=갚아야 할 원금) 와 장기 목표 `premiumApartment.noCollateralLoan` 을 보여 줘야 한다 ("대출을 100냥 이상" · "전부 갚지 않아도" 고정 문구 주의).

가격을 바꿀 때 규칙: 새 Flyway (`./scripts/new-migration.sh property_price_<설명>`) 로 `base_price` 만 바꾼다. 이미 산 사람의 판매 대금은 서버 설정 `PROPERTY_SELL_BASIS=MIN_PURCHASE` 를 켠 뒤에는 "산 값과 지금 값 중 낮은 쪽"의 85% 라서 가격을 올려도 차익이 생기지 않는다. 기본값은 `CURRENT`(지금 값 기준 · 사용자 결정 2026-11-01) 이므로 **이 설정을 켜기 전에는 가격을 17.6% 넘게 올리지 말 것** (기존 보유자가 팔아서 이득).

## 7. 테스트 (화면)

- `frontend` Node 테스트: 재시도 때 같은 Idempotency-Key, 구매 · 판매 성공 뒤 4개 데이터 다시 받기, `sellBlockers` 문구(연체 구분), 냥 부족 시 대출 버튼 계약금 계산이 `rules.ltvPct` 를 씀, 409 `STALE_VERSION` 뒤 다시 불러오기.
- 실행: `cd frontend && npm run test:related` (전체 테스트는 필요할 때만).

## 8. 우선순위

1. (P1) 숫자 고정 문구 → 응답 값 (설정 바뀌어도 화면이 틀리지 않게).
2. (P1) 판매 창에 받는 돈 · 수수료 · 산 값 · 지금 값.
3. (P2) 연체 · 압류 경고.
4. (P2) 가격 결정(Q1 · Q2) 뒤 Flyway.
5. (P3) 지역 요약 카드, 배지.
