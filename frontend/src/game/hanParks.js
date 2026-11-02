// ============================================================
//  한강공원 (순수 데이터 — three 없이, node --test 로 검사)
//  - 강가 한 토막을 공원으로: 물가 → 안쪽 depth 칸까지 (그 너머로 강변북로·올림픽대로가 옮겨 감 · seoulMap.expressways)
//  - 공원 가운데에서 r 칸 안은 깊이 그대로, 그 밖 TAPER 칸 동안 원래 강변도로 자리(2칸)로 부드럽게 돌아옴
//  - 공원을 지나는 한강 다리 끝은 공원 위를 고가로 건너 안쪽에서 땅에 닿음 (seoulMap.hanBridges · bridgePiers)
//  - 모양(벤치·계단·물놀이장…)은 hanParkScene.js 가 style 대로
// ============================================================

export const HAN_ROAD_D = 2;   // 공원 밖 강변도로 자리 (한강에서 칸 · 예전 자전거길 바로 안쪽)
export const PARK_TAPER = 6;   // 공원 끝에서 강변도로가 원래 자리로 돌아오는 길이 (칸)
export const VIADUCT_MIN_D = 4; // 다리 끝 강가가 이만큼 깊은 공원이면 공원 위를 고가로 (seoulMap.hanBridges)

// 공원: 이름 · 강가 가운데 (x, z) · 반길이 r · 끝 비탈 taper (없으면 PARK_TAPER) · 깊이 depth (물가에서 강변도로 앞까지) · 모양 style
//  fill: 강을 메워 만든 공원 (타원 x·z·rx·rz + 네모 rects [x0, x1, z0, z1] · cut [nx, nz, c]: nx·x + nz·z <= c 쪽만) · 강변도로는 옮기지 않음 (seoulMap.reclaimHanParks)
//  bare: 흩어 심는 나무·꽃·길가 벤치·덤불·가로등을 두지 않음 (모양이 직접 꾸미는 공원 · 뚝섬)
//  paveKind: pave 범위 땅 그림 바닥 종류 (기본 보도블록 'plaza' · 반포는 밝은 회색 벽돌 'brickGray' · world.js PT)
//  pave: [x0, x1] 공원 둘레 강변 띠(강변도로 ~ 물가 · 공원 밖)도 이 x 범위 안은 공원과 같은 보도블럭 (seoulMap.paintHanParks)
export const HAN_PARKS = Object.freeze([
  { id: 'nanji', name: '난지한강공원', x: -76, z: 5, r: 12, depth: 15, style: 'nanji' },    // 가양대교 북단 ~ 양화대교 북단 사이 강북 강가 (월드컵경기장은 북서쪽으로) · 넓은 잔디·캠핑장·습지 연못 · 가양대교 북단은 공원 위 고가
  { id: 'gangseo', name: '강서한강공원', x: -114, z: 12, r: 9, depth: 8, style: 'meadow' },    // 가양대교 남단 서쪽 · 억새 들판과 나무 데크 길
  { id: 'yanghwa', name: '양화한강공원', x: -79, z: 48, r: 9, depth: 8, style: 'willow' },     // 안양천 하구 ~ 양화대교 남단 (다리는 공원 위 고가) · 버드나무 · 돌 강둑
  { id: 'yeouido', name: '여의도한강공원', x: -39, z: 62, r: 4, taper: 3, depth: 5, style: 'terrace' }, // 마포대교 남단 · 서쪽 국회의사당·동쪽 63빌딩 부지 사이라 짧게 (강변도로가 부지를 지나지 않게) · 물가 산책 광장은 나무 데크 (난간 · 여의도 수상택시 선착장)
  { id: 'banpo', name: '반포한강공원', x: 14, z: 92, r: 9, depth: 8, style: 'amphi', pave: [-10, 26], paveKind: 'brickGray' }, // 세빛섬 앞 · 반원 계단 광장 · 강변도로 ~ 물가는 서쪽 강변 띠까지 모두 보도블럭 (2026-11-01)
  { id: 'jamsil', name: '잠실한강공원', x: 98, z: 81, r: 8, depth: 8, style: 'pool', noBlossom: true }, // 탄천과 잠실대교 남단 사이 (탄천은 공원 서쪽 끝으로 꺾음) · 야외 수영장 · 공원과 둘레에 벚나무 없음 (world.scatter)
  { id: 'ttukseom', name: '뚝섬한강공원', x: 89, z: 42, r: 9, depth: 11, style: 'ttukseom', bare: true, fill: { x: 87, z: 41, rx: 10.5, rz: 12, rects: [[77, 85, 42.5, 46.5]], cut: [-0.133, 0.991, 32.85] } }, // 성수동 강변북로 남쪽 강을 메운 땅 (서쪽 끝 물가에 뚝섬 수상택시 선착장 ~ 잠실대교 서쪽 2칸 앞까지) · 강변도로는 옛 강둑 그대로 · 강 쪽 물가 광장(음악분수·계단)은 cut 으로 잘라 강으로 되돌리고 남은 잔디 띠는 작은 정원 (hanParkScene · 흩어 심는 나무·소품 없음 bare)
  { id: 'gwangnaru', name: '광나루한강공원', x: 132, z: 53, r: 9, taper: 3, depth: 8, style: 'poplar', open: true }, // 강동구 천호동 강가 (천호대교 남단 남쪽 ~ 잠실철교 남단 너머까지 길게 · 다리 끝은 공원 밖이라 고가 없음) · 탁 트인 잔디밭 + 미루나무 줄 (open: 흩어 심는 나무 없음) · 잠실철교 남단 북쪽 사이 동쪽 강둑) · 잔디밭과 굽은 산책로
].map((p) => Object.freeze(p)));

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// (x, z) 의 공원 무게 0..1 (가운데 r 안 1 · 끝에서 TAPER 칸 동안 0 으로) 와 그 공원
export function hanParkAt(x, z) {
  let best = null, wBest = 0;
  for (const p of HAN_PARKS) {
    if (p.fill) continue; // 메운 땅 공원은 강변도로를 옮기지 않음
    const w = 1 - smooth(p.r, p.r + (p.taper ?? PARK_TAPER), Math.hypot(x - p.x, z - p.z));
    if (w > wBest) { wBest = w; best = p; }
  }
  return best ? { park: best, w: wBest } : null;
}

// 강변도로가 지나는 한강에서 거리 (칸): 공원 밖 HAN_ROAD_D · 공원 안 depth
export function hanRoadDist(x, z) {
  const hit = hanParkAt(x, z);
  return hit ? Math.round(HAN_ROAD_D + (hit.park.depth - HAN_ROAD_D) * hit.w) : HAN_ROAD_D;
}

// 메운 땅 공원 모양 안인지
export const inParkFill = (p, x, z) => !!p.fill && (!p.fill.cut || p.fill.cut[0] * x + p.fill.cut[1] * z <= p.fill.cut[2]) && (((x - p.fill.x) / p.fill.rx) ** 2 + ((z - p.fill.z) / p.fill.rz) ** 2 <= 1 || (p.fill.rects || []).some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));

// 칸 k 가 빈 한강공원(bare) 땅인지 — 흩어 심는 나무·꽃·벤치·덤불·가로등을 비움 (world · props)
export const bareHanPark = (m, k) => !!HAN_PARKS[m.hanParkOf?.[k]]?.bare;
