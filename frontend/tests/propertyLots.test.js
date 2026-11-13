import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROPERTY_CLASS_LAYOUTS, PROPERTY_LOTS, PROPERTY_SCALE, mapParcelsToLots,
  propertyLotBounds, propertyLotDoor, propertyLotPoint, propertyStatusDisplay,
} from '../src/data/propertyLots.js';
import { GU, LANDMARKS, SeoulMap, T, ZN } from '../src/game/seoulMap.js';
import { planHash } from '../src/game/transportPlan.js';

const map = new SeoulMap();
const jongno = GU.findIndex((gu) => gu.name === '종로구');

function footprint(lot) {
  const layout = PROPERTY_CLASS_LAYOUTS[lot.propertyClass], w = layout.width * PROPERTY_SCALE, d = layout.depth * PROPERTY_SCALE, points = [];
  for (let z = -d / 2; z <= d / 2 + 0.001; z += 0.4)
    for (let x = -w / 2; x <= w / 2 + 0.001; x += 0.4) points.push(propertyLotPoint(lot, x, z));
  return points;
}

test('all seeded parcels have one class-specific Jongno lot beside a road (or a walk-in lot on open ground)', () => {
  // 북악 팔각정 뒤 차고 101 · 102호 · 정비소 202호 · 잠실~천호 강동 정비소 201호를 지도에서 지움 → 섬 위 매물 건물 없음
  assert.deepEqual(PROPERTY_LOTS.map((lot) => lot.parcelCode).sort(), []);
  assert.equal(new Set(PROPERTY_LOTS.map((lot) => lot.parcelCode)).size, PROPERTY_LOTS.length);

  for (const lot of PROPERTY_LOTS) {
    const center = map.i(...map.t(lot.x, lot.z));
    assert.equal(map.gu[center], lot.gu ? GU.findIndex((g) => g.name === lot.gu) : jongno, `${lot.parcelCode}: center is outside ${lot.gu || 'Jongno'}`); // 201호(정비소)는 강동구
    for (const point of footprint(lot)) {
      const k = map.i(...map.t(point.x, point.z));
      assert.equal(map.tile[k], T.GRASS, `${lot.parcelCode}: footprint is not open land`);
      assert.notEqual(map.zone[k], ZN.LANDMARK, `${lot.parcelCode}: overlaps landmark zone`);
      assert.equal(map.railReserve[k], 0, `${lot.parcelCode}: overlaps railway reserve`);
    }
    // 건물 바닥(= 충돌 상자) 사각형 전체가 차도 칸에 걸치지 않음 (차가 바깥 차로에 설 수 있게)
    const b = propertyLotBounds(lot);
    for (let z = Math.floor(b.z0) - 1; z <= Math.ceil(b.z1); z++) for (let x = Math.floor(b.x0) - 1; x <= Math.ceil(b.x1); x++) {
      if (!map.roadClass[map.i(...map.t(x + 0.5, z + 0.5))]) continue;
      const gap = Math.hypot(Math.max(x - b.x1, b.x0 - (x + 1), 0), Math.max(z - b.z1, b.z0 - (z + 1), 0));
      assert.ok(gap >= 0.1, `${lot.parcelCode}: building touches the road at ${x}, ${z}`);
    }
    const door = propertyLotDoor(lot), doorTile = map.i(...map.t(door.x, door.z));
    if (lot.walkIn) assert.ok(map.tile[doorTile] === T.GRASS || map.tile[doorTile] === T.PATH, `${lot.parcelCode}: walk-in entrance is not on open ground`); // 찻길 없는 북쪽 잔디 (걸어서 들어감)
    else assert.ok(map.roadClass[doorTile] > 0, `${lot.parcelCode}: entrance is not beside a road`);
  }
});

test('property lots do not overlap each other or landmark footprints', () => {
  const bounds = PROPERTY_LOTS.map((lot) => [lot, propertyLotBounds(lot)]);
  for (let i = 0; i < bounds.length; i++) {
    const [lot, a] = bounds[i];
    for (const landmark of LANDMARKS) {
      const separated = a.x1 + 0.5 <= landmark.x - landmark.hw || a.x0 - 0.5 >= landmark.x + landmark.hw
        || a.z1 + 0.5 <= landmark.z - landmark.hd || a.z0 - 0.5 >= landmark.z + landmark.hd;
      assert.ok(separated, `${lot.parcelCode}: overlaps ${landmark.id}`);
    }
    for (let j = i + 1; j < bounds.length; j++) {
      const [other, b] = bounds[j];
      const separated = a.x1 + 0.5 <= b.x0 || a.x0 - 0.5 >= b.x1 || a.z1 + 0.5 <= b.z0 || a.z0 - 0.5 >= b.z1;
      assert.ok(separated, `${lot.parcelCode}: overlaps ${other.parcelCode}`);
    }
  }
});

// 실제 서울 도로망(roads.json)으로 판정 칸을 칠한 뒤의 기준값 · 랜드마크 실제 자리·크기(landmarkSites.js)와 부지를 피하는 선로 예약대로 다시 잼
//  · 한강 다리 도로를 땅 위 4차선 폭으로 줄이고 다리 끝을 끝 노드로 이음 (roadSource.joinBridgeEnds)
test('property lot overlay does not change the real-road, east-expanded, wide-river deterministic transport plan', () => {
  //  · 2호선을 땅 위 전용 선로(도로는 고가로 넘음)로 · 광화문광장 넓히기 · 도로를 다시 뽑음 (철도가 도로를 자르지 않음)
  //  · 광진구 S자 구간을 펴며 2호선이 천호대로 끝을 비켜 감 · 고가 기둥은 기둥 자리마다 길에서 떨어지면 세움
  //  · 협동 공사 현장을 중랑구 빈 땅으로 (출입구 연결로가 바뀜)
  //  · 명동을 2호선 철길 남쪽으로
  //  · 세빛섬 보행 다리 끝 출입구 연결로 (반포대로 끝 → 강둑)
  //  · 중랑 장미공원을 화랑대 철도공원 남쪽 큰 정원으로 · 화랑대를 북쪽으로 (옛 장미 터널에 끊겼던 동부간선도로가 이어짐)
  //  · 한강 다리를 강둑에 직각으로 기울이고 당산·잠실철교를 강을 가로지르게 (트램 경로·도로 다시 뽑음)
  //  · 장미터널 옆 동부간선도로를 편도 1차선으로 · 장미공원 출입구는 터널로 (차도 연결로 없음)
  //  · 화랑대 철도공원 차도 연결로를 지움 (걸어서 · 장미공원 둘레 돌길)
  //  · 비스듬한 한강 다리(main)와 장미터널 쪽 도로를 합쳐 다시 뽑음
  //  · 노들섬을 한강 가운데로 크게 · 남북 보행교 (북쪽 강변 건널목)
  //  · 2호선 잠실·송파 구간을 석촌호수 동쪽으로 돌아 잠실야구장 남쪽으로 (올림픽공원 출입구는 남쪽 면)
  //  · main(노들섬을 한강 가운데로 등)과 합쳐 도로를 다시 뽑음
  //  · 내 집 · 성수 옷가게을 1.0배로 줄이고 도로를 다시 뽑음
  //  · 성수 스타벅스 커브 DT 를 목동 서쪽 빈 들판으로 · 성수 옷가게을 그 자리(카페거리 북쪽)로 옮기고 도로를 다시 뽑음
  //  · 강변북로·올림픽대로를 옛 강변 전용 띠 위에 2차선으로 (다리 끝 노드로 들어갔다 나옴)
  //  · 가양대교(서쪽 끝) · 천호대교(동쪽 끝) · 강변북로·올림픽대로가 새 다리 끝까지
  //  · 석촌호수·롯데월드를 넓히고 2호선을 호수 남쪽으로 · 송파 주거 단지를 송파구 남쪽 끝으로
  //  · 한강공원 6곳 (강변북로·올림픽대로를 공원 너머로 · 양화·마포·반포대교 남단은 공원 위 고가)
  //  · 코엑스를 잠실야구장 서쪽 · 봉은사 바로 남쪽으로 (사이 도로 없앰) · 봉은사 10×8칸
  //  · 서울숲 서쪽 중랑천 둘레 차도를 뺌 (roadCuts.js · 강변북로만 성수대교 북단으로) · 보행 다리 둘
  //  · 광화문광장·독립문으로 갈라져 들어가던 차도를 뺌 (걸어서만 · 통일로 하나가 시청 앞을 위아래로)
  //  · 역으로 가는 막다른 진입로를 뺌 (trimStationStubs)
  //  · 난지한강공원을 북쪽으로 넓혀 강변북로를 위쪽 길 자리 하나로 · 월드컵경기장을 공원 북쪽(불광천 동쪽)으로
  //  · 샛강을 남쪽으로 옮겨 여의도를 넓힘 · 은행·노량진수산시장 남쪽으로
  //  · 탄천을 잠실한강공원 서쪽 끝으로 꺾음 · 공원 둘레 벚나무 없음
  //  · 옷가게·서울숲·어린이대공원 입구 연결로 없앰 · 광나루한강공원을 천호동 강가로
  //  · 성수동·서울숲·어린이대공원 재배치 · 뚝섬한강공원을 강을 메운 땅으로 · 광나루 넓힘
  //  · 성수대교 북단 중랑천 하구 · 아차산로 · 잠실~천호 강변북로 하나로
  //  · 도로 폭 통일 · 출입구 연결로 없앰(운전면허시험장만) · 갈림길·고리 합침 · 율곡로·소월로·올림픽로 · 강남 도심 · 4.19묘지·고려대·서울대 뺌
  //  · 튀어나온 도로 조각·세모 길·두 갈래 정리 · 잠실로·천호대로 돌림 · 성북 사거리 · 언주로
  //  · 도로 다듬기 2 (양화대교 북단 네 갈래 · 의주로 · 가산 오각형 · 안양천로 · 석촌호수로 · 뚝섬한강공원 넓힘)
  //  · 홍대 거리 한 줄 (코인노래방·인형뽑기·미용실 옮김 · 홍대 놀이터 · 인형뽑기 옆 잇는 길 뺌)
  //  · 중랑장미공원 서쪽 중랑천 고리 (화랑로·북부간선도로 다리와 그 사이 길) 뺌
  //  · 독립문 자리 서울역을 서쪽 빈 땅까지 넓힘 (16×11칸 · 통일로 끝이 의주로 위 노드로)
  // 서울아레나는 기존 도로를 보존하고 빈 부지만 사용한다.
  //  · 흥인지문 · 숭례문을 지움 (두 출입구 연결로가 빠짐 · 옛 숭례문 자리는 roadCuts 로 차도 없이)
  //  · 농부의마켓 23×23 광장 · 내부순환로 시작 구간을 광장 서쪽으로 옮김 (율곡로에서 갈라지는 하위 도로로 이음)
  // 멀티캠퍼스 앞 철도 상판을 높여 보행 통과 공간 확보.
  //  · 2026-10-29 지도 정리: 경복궁 · 북악 팔각정 · 월드컵경기장 이동 · 은평한옥마을 · 서울역 삭제 · 외곽 순환도로 · 율곡로 · 성북 남북 길을 목표 지도대로
  //  · 올림픽공원 · 강동 정비소 201호를 지움 (올림픽공원 출입구 연결로가 빠짐)
  //  · 광화문광장을 큰길 바로 밑으로 올리고 앞에 청계천 물길 (옛 광장 자리 잔디 · 2호선이 그 옆을 땅 높이로 · 시청 정류장 자리를 직접)
  //  · 홍대 거리 재배치 (서쪽부터 놀이터 · 코인노래방 · 인형뽑기 · 미용실은 철길 북쪽): 옛 놀이터 자리가 비며 마포대로가 하나로 이어짐 · 트램 궤도 칸 몇 곳 1칸씩
  //  · 2차 지도 (2026-10-30): 율곡로 직선화 · 왕십리로 · 아차산로 삭제 · 2호선 왕십리 서쪽 곡선 · 고가를 사람 머리 위(1.85)로
  //  · 광화문광장 앞 2호선을 광장 남쪽 덤불 담장과 나란히 곧게 (물길 앞 보도를 넓힘) · 시청 정류장을 남산 비탈에서 떨어진 서쪽으로
  //  · 잠실야구장을 롯데월드 동쪽 잔디로 (옛 자리로 남부순환로가 하나로 이어짐)
  //  · 성수대교 남단: 다리 끝에서 강가를 돌아 도산대로와 고리를 만들던 올림픽대로 토막을 뺌 (도산대로가 올림픽대로로 곧게)
  //  · 한강대교 남단 · 관악구: 남서쪽으로 비스듬히 남부순환로까지 가던 연결로를 빼고 다리에서 곧게 내려가는 한강대로로 (2026-11-06)
  // 송파 보행교·주거단지 직선 도로와 develop의 최신 도로 수정을 함께 반영.
  // 운전면허시험장 대각선 연결로 제거·S자 완만한 접속을 최신 도로에 함께 반영.
  // 성수대교 남단 언주로 우측 이동 · 가양대교 북단 강변북로 곡선 접속.
  // develop의 코엑스 동쪽 잠실로 합류와 탄천 주변 수정도 함께 반영.
  assert.equal(planHash(map.transport), '965429fb');
});

test('status maps only available and mine parcels to visible markers', () => {
  assert.deepEqual(propertyStatusDisplay('AVAILABLE', 1500), { kind: 'available', title: '분양 중', subtitle: '1,500냥' });
  assert.deepEqual(propertyStatusDisplay('MINE', 1500), { kind: 'mine', title: '내 집', subtitle: '' });
  assert.equal(propertyStatusDisplay('SOLD', 1500), null);
  assert.equal(propertyStatusDisplay('UNAVAILABLE', 1500), null);
});

test('a parcel without a coordinate is warned and not rendered', () => {
  const warnings = [];
  const mapped = mapParcelsToLots([
    { parcelCode: 'JONGNO-201', parcelId: 'removed' },
    { parcelCode: 'UNKNOWN-999', parcelId: 'missing' },
  ], (message) => warnings.push(message));
  assert.deepEqual(mapped.map(({ parcel }) => parcel.parcelId), []);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /JONGNO-201/);
  assert.match(warnings[1], /UNKNOWN-999/);
});

test('lot transforms keep the building footprint and road-facing entrance aligned after rotation', () => {
  const lot = { propertyClass: 'SMALL_GARAGE', x: 10, z: -4, rotY: Math.PI / 2 };
  const local = propertyLotPoint(lot, 2, 3);
  assert.ok(Math.abs(local.x - 13) < 1e-9);
  assert.ok(Math.abs(local.z - (-6)) < 1e-9);

  const bounds = propertyLotBounds(lot);
  const layout = PROPERTY_CLASS_LAYOUTS.SMALL_GARAGE, w = layout.width * PROPERTY_SCALE, d = layout.depth * PROPERTY_SCALE;
  assert.ok(Math.abs((bounds.x1 - bounds.x0) - d) < 1e-9);
  assert.ok(Math.abs((bounds.z1 - bounds.z0) - w) < 1e-9);
  const door = propertyLotDoor(lot, 1);
  assert.ok(Math.abs(door.x - (lot.x + d / 2 + 1)) < 1e-9);
  assert.ok(Math.abs(door.z - lot.z) < 1e-9);
});

test('seed lots expose two visually distinct classes and preserve parcel response order', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PROPERTY_CLASS_LAYOUTS).map(([key, value]) => [key, [value.label, value.icon]])), {
    SMALL_GARAGE: ['작은 차고', '🅿️'], WORKSHOP: ['정비소', '🔧'],
  });
  assert.equal(new Set(Object.values(PROPERTY_CLASS_LAYOUTS).map(({ width, depth, height }) => `${width}:${depth}:${height}`)).size, 2);
  assert.deepEqual(
    PROPERTY_LOTS.reduce((counts, lot) => ({ ...counts, [lot.propertyClass]: (counts[lot.propertyClass] || 0) + 1 }), {}),
    {},
  );
  const reversed = PROPERTY_LOTS.toReversed().map((lot, index) => ({ parcelCode: lot.parcelCode, parcelId: `p${index}` }));
  assert.deepEqual(mapParcelsToLots(reversed).map(({ parcel }) => parcel.parcelId), []);
  assert.deepEqual(mapParcelsToLots(null), []);
});
