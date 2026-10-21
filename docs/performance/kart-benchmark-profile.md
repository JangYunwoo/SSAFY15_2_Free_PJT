# 카트 레이스 benchmark profile · 측정 결과

측정 스크립트: `frontend/scripts/kart-browser.mjs` (CDP · 추가 의존성 없음). 절차는 [../kart-racing.md](../kart-racing.md) "검증 방법".

## 측정 장비 (2026-10-21)

| 항목 | 값 |
|---|---|
| CPU | AMD Ryzen 5 5600 (6C/12T) |
| GPU / driver | NVIDIA GeForce RTX 4060 · 32.0.15.9186 (WebGL: ANGLE D3D11) |
| RAM | 15.9 GB |
| OS | Windows 11 Pro 10.0.26200 (build 26200) |
| Chrome | 155.0.8059.85 (임시 clean profile · 확장 끔 · DevTools 끔) |
| Node | v24.18.0 |
| Viewport / DPR | 1920×1080 / 1.0 (`--window-size=1920,1080 --force-device-scale-factor=1`) |
| Display refresh | 물리 모니터 60Hz · **원격 데스크톱 세션(Microsoft Remote Display Adapter)** |
| 전원 | 데스크톱 AC · 전원 구성표 "균형 조정" (고성능 아님) |
| Commit | `93202d8` (+ 측정 스크립트 커밋) |
| 서버 | 로컬 Spring Boot 18080 (별도 DB `seoulisland_kart_smoke`) + Vite dev 5173 |

**benchmark 조건 미충족:** 고성능 전원 모드가 아니고, 다른 사용자 앱을 끄지 않았으며, 원격 데스크톱 세션이라 화면 갱신이 약 32fps 로 묶여 있다. 그래서 아래 FPS 는 게임 성능이 아니라 세션 상한을 잰 값이며 **FPS gate 는 미검증**이다. 지정 장비의 로컬 콘솔에서 `node scripts/kart-browser.mjs perf` 를 다시 돌려 이 표를 채워야 한다.

## 결과

| 항목 | 기준 | 측정 | 판정 |
|---|---|---|---|
| 진입 → 첫 조작 가능 프레임 (3회 median) | ≤ 3.0초 | headed 3.003초 · headless 3.018초 | **미달(구조적)** — 카트 countdown 자체가 정확히 3.0초라 "시작 버튼 → 조작 가능"은 3.0초 + 1프레임보다 짧을 수 없다. 외형 준비는 소개 화면에서 끝나 countdown 에 시간을 더하지 않는다 (준비 상한 3초 · timeout 시 기본 카트) |
| 평균 FPS (warm-up 1 + 3회 median) | ≥ 59.5 | 31.98 (headed) · 31.93 (headless) | **미검증** — 원격 세션의 화면 상한 |
| 1% low = 1000/p99 frame time | ≥ 45 | 31.45 | **미검증** — 평균과 1% low 가 거의 같음 = 끊김이 아니라 고정 상한 |
| JS heap (2 warm-up · 5 baseline · 20경기 · 5 terminal, 매 sample 전 `gc()`) | 증가 ≤ 10% | baseline 256,590,731 B → terminal 256,686,125 B = **+0.037%** | **PASS** |
| `renderer.info.memory` geometry / texture | baseline 복귀 | 399 / 105 → 399 / 105 | **PASS** |
| GPU byte memory | — | 브라우저가 노출하지 않음 | **미측정** (PASS 에 포함하지 않음) |

계산식: `heapGrowthPct = (median(terminal) − median(baseline)) / median(baseline) × 100`. `--js-flags=--expose-gc` 로 `gc()` 사용 가능했다. 메모리 run 은 headless(같은 GPU 의 ANGLE)로 수행했다.

원시 값 (bytes): baseline `256491156, 256547265, 256650083, 256590731, 256714547` · terminal `256870036, 256592361, 256576125, 256686125, 256785725`.

## 자동 simulation budget

CI 에서 GPU FPS 는 믿을 수 없으므로 코어 비용은 Node 에서 잰다: 카트 4대 · 120Hz · 3바퀴 headless 경기 1회 ≈ 30ms (≈ 5,000 tick → tick 당 약 6µs), `tests/kartAI.test.js` 의 20경기 suite 약 1.1초. 렌더 프레임당 시뮬레이션은 최대 8 step 이라 60fps 기준 프레임당 1ms 미만이다.
