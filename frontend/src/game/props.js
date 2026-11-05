// ============================================================
//  길가 · 광장 소품: 벤치 · 덤불 · 꽃 화분 (원래 동글서울 둥근 상자 그림체)
//  - 큰길 옆 잔디엔 벤치와 덤불, 광장 가장자리엔 꽃 화분, 공원엔 덤불을 드문드문
//  - 종류마다 한 번 합친 모양을 24칸 구역별 인스턴싱으로 (멀리 있는 구역은 안 그림)
//  - 안내판·미니게임 입구·선로·시작 지점 근처는 비워 둠
// ============================================================
import * as THREE from 'three';
import { T, ZN, NX, NZ, HX, HZ } from './seoulMap.js';
import { Merger, vcMat, leafBushGeometry } from './city.js';
import { flowerPot } from './flowerKit.js';
import { rng } from './rng.js';
import { clearOfResidences } from '../data/residences.js';
import { clearOfLots } from '../data/propertyLots.js';
import { trackNear, TRACK_PROP_CLEAR } from './tramPlan.js';
import { DECK } from './railPlan.js';
import { bareHanPark } from './hanParks.js';
import { seatAway, seatYaw, STAND_STEP } from './seatStand.js';

const CELL = 24;          // 인스턴싱 구역 크기
const CLEAR_SIGN = 2.2;   // 안내판·입구 앞은 비움
const CLEAR_SPAWN = 5;
const ROAD_GAP = 0.1;      // 길가 소품이 그린 차도 경계에서 반지름보다 더 떨어질 거리
// 모든 길가 소품(벤치·덤불·화분·나무·가로등·꽃)의 자리가 그린 차도 경계(연석 바깥선, World.roadEdge 0)에서 떨어질 최소 거리 (칸)
//  판정 칸(roadClass)은 칸 네모라 곡선 차도가 칸 밖으로 나옴 → 자리는 항상 그린 경계로 거름 (tests/walkThrough.test.js)
export const PROP_ROAD_EDGE = 0.5;
const BACK = [0, 0.2, 0.4]; // 길가 소품이 차도에 걸리면 길에서 멀어지는 쪽으로 물러나 보는 거리
const PILLAR_BUSH = { out: 0.42, s: 0.55, rad: 0.3, every: 3 }; // 선로 녹지 띠 기둥 옆 덤불: 기둥에서 바깥쪽 거리 · 크기 · 반지름 · 기둥 몇 쌍마다

// ---------- 모양 (원점 = 바닥 가운데, +z 가 앞) ----------
// 벤치: 두 사람이 나란히 앉는 길이 · 앉는 자리 BENCH_SEATS (가까이 가서 E → 앉기, engine.sitOnBench)
export const BENCH_W = 1.7, BENCH_SEAT_H = 0.36, BENCH_SEATS = [-0.42, 0.42];
//  색: { wood, woodDk, iron } — 기본은 나무 판 + 짙은 철 (광화문광장은 흰 벤치)
export function benchGeo({ wood = '#c08a56', woodDk = '#a8733f', iron = '#5d4b3f' } = {}) {
  const M = new Merger();
  const W = BENCH_W, H = BENCH_SEAT_H;
  for (const i of [0, 1, 2]) M.box(W, 0.05, 0.11, i % 2 ? woodDk : wood, 0, H, -0.12 + i * 0.12); // 앉는 판
  for (const i of [0, 1]) M.box(W, 0.1, 0.045, i ? wood : woodDk, 0, H + 0.17 + i * 0.13, -0.2, 0, -0.18); // 등받이
  for (const sx of [-(W / 2 - 0.08), 0, W / 2 - 0.08]) {
    M.box(0.05, H, 0.05, iron, sx, H / 2, 0.1); M.box(0.05, H + 0.32, 0.05, iron, sx, (H + 0.32) / 2, -0.2); // 다리
    if (sx) M.box(0.05, 0.05, 0.36, iron, sx, H + 0.15, -0.04); // 양 끝 팔걸이
  }
  return M.geometry();
}
// 벤치 앉기 자리 (가까이 가면 E) · seats: 왼쪽 · 오른쪽 자리 (앞 +z 가 ry 쪽)
//  label: 의자 종류에 맞는 문구 · table: 딸린 테이블 중심 [x, z] → 테이블을 보고 앉고, 부르는 곳 · 일어서는 곳은 테이블 반대쪽 (seatStand.js)
export function benchSpot(x, z, ry, seatH = BENCH_SEAT_H, seats = BENCH_SEATS, { label = '벤치에 앉기', table = null } = {}) {
  const c = Math.cos(ry), s = Math.sin(ry), at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  if (table) {
    const [ax, az] = seatAway([x, z], ry, table), out = (d) => [x + ax * d, z + az * d];
    return { kind: 'bench', label, x: out(0.45)[0], z: out(0.45)[1], r: 1.2, ry: seatYaw([x, z], ry, table), seatH, seats: [[x, z]], front: out(STAND_STEP), table };
  }
  return { kind: 'bench', label, x: at(0, 0.45)[0], z: at(0, 0.45)[1], r: 1.2, ry, seatH, seats: seats.map((lx) => at(lx, -0.03)), front: at(0, 0.75) };
}
// 덤불: 나무와 같은 비늘 잎 덩어리 (city.js leafBushGeometry)
function bushGeo(seed, lod = false) { return leafBushGeometry(seed, lod); }
export function planterGeo(seed) {
  const M = new Merger();
  M.box(0.7, 0.26, 0.32, '#b07a4a', 0, 0.13, 0);
  M.box(0.74, 0.04, 0.36, '#93603a', 0, 0.27, 0);  // 테두리
  M.box(0.64, 0.03, 0.26, '#6b4a33', 0, 0.28, 0);  // 흙
  // 노랑 · 보라 팬지 (광화문광장 꽃과 같은 꽃잎 · 송이마다 얼굴 방향 다름) + 사이사이 잎
  flowerPot(M, { x0: -0.3, x1: 0.3, z0: -0.1, z1: 0.1, y: 0.295, n: 7, k: 0.95, hk: 0.45, seed, kinds: ['pansy'] });
  return M.geometry();
}

export function buildProps(world) {
  const m = world.map, r = rng(4242);
  const isWay = (t) => t === T.ROAD || t === T.PATH;
  const wideAt = (tx, tz) => {
    if (!m.inb(tx, tz) || !isWay(m.tile[m.i(tx, tz)])) return false;
    let c = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (m.inb(tx + dx, tz + dz) && isWay(m.tile[m.i(tx + dx, tz + dz)])) c++;
    return c >= 5;
  };
  const clear = [
    ...world.signSpots.map((p) => ({ x: p.x, z: p.z, r: CLEAR_SIGN })),
    ...world.markers.map((mk) => ({ x: mk.position.x, z: mk.position.z, r: CLEAR_SIGN })),
    ...world.interactables.map((it) => ({ x: it.x, z: it.z, r: Math.max(1.4, it.r || 0) })),
    { x: world.spawn.x, z: world.spawn.z, r: CLEAR_SPAWN },
    ...(world.propClear || []), // 랜드마크가 비워 두는 둘레 (DDP 앞뒤 잔디 띠)
  ];
  const blocked = (x, z, rad) => {
    if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r) || !clearOfResidences(x, z, rad) || !clearOfLots(x, z, rad)) return true; // 주거 건물·부동산 필지 바닥·출입구 앞
    const cell = world.cgrid.get(Math.floor(x / 4) * 1000 + Math.floor(z / 4)) || [];
    return cell.some((c) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + rad : x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad));
  };
  // 그린 차도(곡선) 경계에서 rad + ROAD_GAP 넘게 떨어진 자리만 (판정 칸 옆 풀밭이라도 곡선 차도가 칸 안까지 들어올 수 있음)
  const offRoad = (x, z, rad) => (world.roadEdge ? world.roadEdge(x, z) >= Math.max(rad + ROAD_GAP, PROP_ROAD_EDGE) : true);
  const nearTrack = trackNear(world.map.transport.railSamples); // 2호선 선로 바로 옆엔 놓지 않음
  const free = (x, z, rad, k) => !world.trackCells?.has(k) && !nearTrack(x, z, TRACK_PROP_CLEAR) && world.canWalk(x, z, rad) && !blocked(x, z, rad) && offRoad(x, z, rad);
  // 길가 자리: 길 쪽으로 붙인 자리부터 길에서 멀어지는 쪽으로 BACK 칸씩 물러나며 처음 빈 자리
  const roadside = (x, z, dir, rad, k) => { for (const b of BACK) { const px = x - dir[0] * b, pz = z - dir[1] * b; if (free(px, pz, rad, k)) return [px, pz]; } return null; };

  // kind → [{x, z, ry, s}]
  const spots = { bench: [], bush: [], planter: [] };
  // bushClear (랜드마크가 비운 앞마당 · 성수 옷가게): 그 자리 덤불만 빼고 그림 · 난수는 이미 썼으므로 다른 소품 자리는 그대로 (propClear 는 난수 순서를 바꿔 섬 전체 덤불이 바뀜)
  const put = (kind, x, z, ry, s, rad) => { if (kind === 'bush' && world.bushClear?.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) return; spots[kind].push({ x, z, ry, s }); world.addCollider({ type: 'c', x, z, r: rad, decor: true }); }; // 장식: 걸을 땐 지나감
  const benchTaken = new Set();
  for (let tz = 1; tz < NZ - 1; tz++) for (let tx = 1; tx < NX - 1; tx++) {
    const k = m.i(tx, tz), t = m.tile[k], zone = m.zone[k];
    // 카지노 섬에는 서울 본토용 벤치·화분을 무작위로 놓지 않는다.
    if (m.gu[k] < 0) continue;
    if (zone === ZN.FOREST || bareHanPark(m, k)) continue; // 빈 한강공원(뚝섬)엔 벤치·덤불·화분 없음
    const cx = tx + 0.5 - HX, cz = tz + 0.5 - HZ;
    if (t === T.GRASS && zone !== ZN.LANDMARK) {
      let dir = null;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wideAt(tx + dx, tz + dz)) { dir = [dx, dz]; break; }
      if (dir) {
        const ry = Math.atan2(dir[0], dir[1]); // 앞(+z)이 길 쪽
        // 벤치: 길을 바라보게, 9칸 구역마다 하나쯤
        const ck = `${Math.floor(tx / 9)},${Math.floor(tz / 9)}`;
        let bench = !benchTaken.has(ck) && r() < 0.5 && roadside(cx + dir[0] * 0.15, cz + dir[1] * 0.15, dir, 0.5, k);
        const ends = (p) => [-0.62, 0.62].map((sx) => [p[0] + sx * Math.cos(ry), p[1] - sx * Math.sin(ry)]);
        if (bench && !ends(bench).every(([ex, ez]) => { const [etx, etz] = m.t(ex, ez); return m.inb(etx, etz) && free(ex, ez, 0.35, m.i(etx, etz)); })) bench = null; // 긴 벤치 양 끝도 길가 자리 안
        if (bench && zone !== ZN.PARK) { benchTaken.add(ck); continue; } // 공원 밖 길가 벤치는 두지 않음 (2026-11-01 · 주민이 나중에 직접 배치 · 자리 · 무작위 순서는 그대로)
        if (bench) {
          benchTaken.add(ck); put('bench', bench[0], bench[1], ry, 1, 0.4);
          for (const [ex, ez] of ends(bench)) world.addCollider({ type: 'c', x: ex, z: ez, r: 0.35, decor: true }); // 긴 벤치 양 끝 (덤불·화분이 겹치지 않게)
          world.interactables?.push(benchSpot(bench[0], bench[1], ry));
          continue;
        }
        // 덤불: 길가를 따라 띄엄띄엄 · 차도(2차선 이상) 옆은 더 드문드문 (길가가 어수선하지 않게, 차도는 길게 이어져 칸 수가 많음)
        const ux = cx - dir[0] * 0.2 + (r() - 0.5) * 0.4, uz = cz - dir[1] * 0.2 + (r() - 0.5) * 0.4;
        const byRoad = m.tile[m.i(tx + dir[0], tz + dir[1])] === T.ROAD;
        const bush = r() < (byRoad ? 0.12 : 0.32) && roadside(ux, uz, dir, 0.3, k);
        if (bush) put('bush', bush[0], bush[1], r() * Math.PI * 2, 0.8 + r() * 0.45, 0.28);
        continue;
      }
      if (zone === ZN.PARK && r() < 0.035) {
        const ux = cx + (r() - 0.5) * 0.6, uz = cz + (r() - 0.5) * 0.6;
        if (free(ux, uz, 0.3, k)) put('bush', ux, uz, r() * Math.PI * 2, 0.9 + r() * 0.5, 0.3);
      }
    } else if (t === T.PLAZA) {
      // 광장 가장자리(잔디와 맞닿은 칸)에 꽃 화분
      let dir = null;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.inb(tx + dx, tz + dz) && m.tile[m.i(tx + dx, tz + dz)] === T.GRASS) { dir = [dx, dz]; break; }
      if (dir && (tx * 5 + tz * 3) % 4 === 0 && r() < 0.5 && !m.plazaFloor?.[m.i(tx + dir[0], tz + dir[1])]) { // 여의도: 옆 잔디도 보도블록으로 그려져 화분 없음
        const px = cx + dir[0] * 0.25, pz = cz + dir[1] * 0.25;
        if (free(px, pz, 0.4, k)) put('planter', px, pz, Math.atan2(dir[0], dir[1]), 1, 0.38);
      }
    }
  }

  // 선로 녹지 띠 (world.railStrip · railStrip.js): 고가 기둥 바깥쪽 발치에 작은 덤불 · 기둥 쌍 PILLAR_BUSH.every 개마다 한쪽씩 번갈아
  //  상판 밑에 들어가는 높이(덤불 높이 ≈ 0.7 × 크기)인 기둥만 · 차도 경계에서 떨어진 자리만
  for (const p of world.railPillars || []) {
    const pair = Math.round(p.i / 6), s = m.transport.railSamples[p.i];
    if (p.han || pair % PILLAR_BUSH.every) continue;
    const ox = p.x - s.x, oz = p.z - s.z, len = Math.hypot(ox, oz) || 1, side = ox * -s.tz + oz * s.tx > 0 ? 1 : 0;
    if (side !== (pair / PILLAR_BUSH.every) % 2) continue;
    const x = p.x + (ox / len) * PILLAR_BUSH.out, z = p.z + (oz / len) * PILLAR_BUSH.out, [tx, tz] = m.t(x, z);
    if (!m.inb(tx, tz) || !world.railStrip?.[m.i(tx, tz)] || p.h - DECK < 0.7 * PILLAR_BUSH.s + 0.2 || !offRoad(x, z, PILLAR_BUSH.rad)) continue;
    put('bush', x, z, r() * Math.PI * 2, PILLAR_BUSH.s, PILLAR_BUSH.rad);
  }

  // 모양 몇 가지씩 돌려 씀
  const shapes = {
    bench: [benchGeo()],
    bush: [bushGeo(1), bushGeo(2), bushGeo(3)],
    planter: [planterGeo(1), planterGeo(2), planterGeo(3)],
  };
  // 멀리 있는 덤불 구역은 잎을 줄인 덤불로 · 먼 구역은 안 그림 (world.update 의 treeMeshes, 나무와 같은 거리 규칙)
  const farShapes = { bush: [bushGeo(1, true), bushGeo(2, true), bushGeo(3, true)] };
  world.treeMeshes ||= [];
  const mat = vcMat(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), mtx = new THREE.Matrix4();
  let count = 0;
  for (const [kind, list] of Object.entries(spots)) {
    const groups = new Map(); // `구역|모양` → 자리들
    list.forEach((s, i) => {
      const key = `${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}|${i % shapes[kind].length}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    });
    for (const [key, items] of groups) {
      const [cell, shape] = key.split('|'), geo = shapes[kind][Number(shape)];
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      if (farShapes[kind]) {
        const [ix, iz] = cell.split(',').map(Number);
        im.userData.c = [(ix + 0.5) * CELL, (iz + 0.5) * CELL]; im.userData.lod = [geo, farShapes[kind][Number(shape)]];
        world.treeMeshes.push(im);
      }
      items.forEach((s, i) => {
        e.set(0, s.ry, 0); q.setFromEuler(e);
        mtx.compose(p.set(s.x, world.groundY ? world.groundY(s.x, s.z) : 0, s.z), q, sc.setScalar(s.s));
        im.setMatrixAt(i, mtx);
      });
      im.computeBoundingSphere();
      im.castShadow = true; im.receiveShadow = true;
      im.userData.props = kind;
      world.scene.add(im);
      count += items.length;
    }
  }
  world.propCount = { bench: spots.bench.length, bush: spots.bush.length, planter: spots.planter.length, total: count };
}
