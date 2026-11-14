// ============================================================
//  2호선 트램 노선 값 (서버 IslandTram 과 같이 씀 → shared/tram-line.json)
//  - 지도(map.transport)에서: 선로 한 바퀴 길이 · 역마다 "맨 앞 칸이 설 자리"(가운데 칸이 승강장 앞)
//  - 규칙 숫자: 속도 · 출발/정차에 걸리는 시간 · 역에 서 있는 시간 · 열차 사이 최소 간격 · 열차 수
//  지도나 숫자를 바꾸면: node scripts/export-tram-line.mjs (tests/tramSim.test.js 가 파일 = 지금 지도인지 검사)
// ============================================================
import { TRAM_STEP } from './tramPlan.js';
import { WORLD_SCALE } from './mapConst.js';

export const CAR_GAP = 3.1; // 열차 칸 사이 (railway.js 와 같음)
export const TRAM_RULES = Object.freeze({
  speed: 11 * WORLD_SCALE, // 달리는 속도 (칸/초)
  ramp: 1.5,               // 멈춰 있다가 다 빨라질 때까지 · 다 달리다 설 때까지 (초)
  dwell: 6,                // 승객이 있는 역에 서 있는 시간 (초)
  minGap: 14,              // 앞 열차(맨 앞 칸끼리)와 이보다 가까우면 뒤 열차가 섬
  trains: 1,               // 한 대만 돌림 (여러 대면 배차 간격 · 겹쳐 보임이 애매했음)
});

export function tramLine(map) {
  const T = map.transport, len = T.railSamples.length * TRAM_STEP;
  const wrap = (d) => Math.round((((d % len) + len) % len) * 100) / 100;
  const stations = T.stationAnchors.map((a) => ({
    id: a.id,
    d: wrap(a.sample * TRAM_STEP + CAR_GAP),
    ...(a.id === 'cityhall' ? { scheduledDwell: 10 } : {}), // 시청역은 승객이 없어도 10초 정차
  })).sort((a, b) => a.d - b.d);
  return { len, ...TRAM_RULES, stations };
}
