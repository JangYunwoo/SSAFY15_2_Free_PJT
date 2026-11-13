import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SeoulMap, LANDMARKS, T, WK, EX, NX, NZ, HX, HZ, GANGWON_ISLAND, nearLandmark } from '../src/game/seoulMap.js';
import { groundMasks, visibleTerrain, walkableSurface } from '../src/game/terrainSurface.js';
import { passableAt, clearOfColliders } from '../src/game/collision.js';
import { buildProps, PROP_ROAD_EDGE } from '../src/game/props.js';
import { readFileSync } from 'node:fs';
import { findWalkingRoute, routeTo, walkingStep } from '../src/game/navigation.js';
import { smoothRoads, bakeRoads } from '../src/game/roadNetwork.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };
import { RESIDENCE_CLEAR, clearOfResidences } from '../src/data/residences.js';

const map = new SeoulMap();
const { land, stream } = groundMasks(map);

test('the 63 Building bank cut is water while the adjacent road bridge stays open', () => {
  for (const [x, z] of [[-26.5, 75.5], [-25.5, 75.5], [-26.5, 76.5], [-27.5, 77.5]]) {
    const tile = map.i(...map.t(x, z));
    assert.equal(map.tile[tile], T.WATER);
    assert.equal(map.wk[tile], WK.STREAM);
    assert.equal(map.bkind[tile], 0);
    assert.equal(visibleTerrain(map, land, stream, x, z), false);
    assert.equal(walkableSurface(map, land, stream, x, z), false);
  }
  assert.equal(map.tileAt(-28.6, 77), T.BRIDGE);
  assert.equal(walkableSurface(map, land, stream, -28.6, 77), true);
  assert.equal(visibleTerrain(map, land, stream, -33.5, 75.5), true);
});
const center = (k) => ({ x: (k % NX) + 0.5 - HX, z: ((k / NX) | 0) + 0.5 - HZ });
// World.roadEdge 와 같은 그린 차도 경계 거리 (1칸 4px 거리장, 랜드마크 앞마당 칸 포함)
const RQ = 4, apron = [];
for (let k = 0; k < NX * NZ; k++) if (map.tile[k] === T.ROAD && map.express[k] === EX.NONE && !map.roadClass[k]) apron.push(k);
const baked = bakeRoads(smoothRoads(ROADS.roads), NX * RQ, NZ * RQ, RQ, { extraTiles: apron });
const roadEdge = (x, z) => { const px = Math.floor((x + HX) * RQ), py = Math.floor((z + HZ) * RQ); return px < 0 || py < 0 || px >= NX * RQ || py >= NZ * RQ ? 0.6 : baked.e[py * NX * RQ + px]; };

// World 의 충돌체 격자와 같은 4칸 격자 (World.addCollider 와 같은 방식)
function fakeWorld(placing = false) {
  const w = { map, landField: land, streamField: stream, walkRects: [], cgrid: new Map(), colliders: [], placing, roadEdge };
  w.addCollider = (c) => {
    w.colliders.push(c);
    const [x0, x1, z0, z1] = c.type === 'c' ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
    for (let gz = Math.floor(z0 / 4); gz <= Math.floor(z1 / 4); gz++) for (let gx = Math.floor(x0 / 4); gx <= Math.floor(x1 / 4); gx++) {
      const key = gx * 1000 + gz;
      if (!w.cgrid.has(key)) w.cgrid.set(key, []);
      w.cgrid.get(key).push(c);
    }
  };
  w.canWalk = (x, z, rad = 0.3) => passableAt(w, x, z, rad, false);
  w.canDrive = (x, z, rad = 0.12) => passableAt(w, x, z, rad, true);
  return w;
}

// 사방 1칸이 다 잔디인 칸 (땅 판정이 확실히 통과하는 자리)
function openGrass() {
  for (let k = 0; k < map.tile.length; k++) {
    const tx = k % NX, tz = (k / NX) | 0;
    if (tx < 2 || tz < 2 || tx > NX - 3 || tz > NZ - 3) continue;
    let ok = true;
    for (let dz = -1; dz <= 1 && ok; dz++) for (let dx = -1; dx <= 1; dx++) if (map.tile[map.i(tx + dx, tz + dz)] !== T.GRASS) { ok = false; break; }
    if (ok) return center(k);
  }
  throw new Error('no open grass');
}

test('decor colliders (trees, bushes, planters, benches) let people and cars through, buildings still block', () => {
  const p = openGrass(), w = fakeWorld();
  assert.ok(w.canWalk(p.x, p.z) && w.canDrive(p.x, p.z));
  w.addCollider({ type: 'c', x: p.x, z: p.z, r: 0.42, decor: true }); // 나무
  assert.equal(w.canWalk(p.x, p.z), true);
  assert.equal(w.canDrive(p.x, p.z), true);
  w.addCollider({ type: 'r', x0: p.x - 0.5, x1: p.x + 0.5, z0: p.z + 0.6, z1: p.z + 1.6 }); // 건물 벽
  assert.equal(w.canWalk(p.x, p.z + 1.1), false);
  assert.equal(w.canDrive(p.x, p.z + 1.1), false);
  w.addCollider({ type: 'c', x: p.x - 1.2, z: p.z, r: 0.14, decor: true }); // 가로등
  assert.equal(w.canWalk(p.x - 1.2, p.z), true);
  assert.equal(w.canDrive(p.x - 1.2, p.z), true);
});

test('길가·주거 단지·장미공원 가로등은 모두 통과하지만 배치 간격은 유지한다',()=>{
  const source=readFileSync(new URL('../src/game/world.js',import.meta.url),'utf8');
  const lamps=source.slice(source.indexOf('  buildLamps('),source.indexOf('// 가로등 3종'));
  const registrations=[...lamps.matchAll(/this\.addCollider\((\{[^}]+\})\)/g)];
  assert.equal(registrations.length,3);
  const p=openGrass();
  for(const [,definition] of registrations){
    const collider=new Function('x','z','p',`return (${definition})`)(p.x,p.z,p);
    const w=fakeWorld();w.addCollider(collider);
    assert.equal(w.canWalk(p.x,p.z),true);assert.equal(w.canDrive(p.x,p.z),true);
    assert.equal(clearOfColliders(w.cgrid,p.x,p.z,.3,true),false,'배치 시 가로등 위치를 비워 둔다');
  }
});

test('while the island is being built, decor still takes up room (no overlapping trees or props)', () => {
  const cgrid = new Map([[0, [{ type: 'c', x: 1, z: 1, r: 0.42, decor: true }]]]);
  assert.equal(clearOfColliders(cgrid, 1, 1, 0.3), true);
  assert.equal(clearOfColliders(cgrid, 1, 1, 0.3, true), false);
  const p = openGrass(), w = fakeWorld(true);
  w.addCollider({ type: 'c', x: p.x, z: p.z, r: 0.42, decor: true });
  assert.equal(w.canWalk(p.x, p.z), false);
  w.placing = false;
  assert.equal(w.canWalk(p.x, p.z), true);
});

// 길가 벤치·덤불·화분이 곡선으로 그린 차도 안으로 들어가지 않음 (판정 칸 옆 풀밭이라도 곡선 차도가 칸 안까지 나올 수 있음)
test('roadside benches, bushes and planters stay off the drawn road', () => {
  const w = fakeWorld(true);
  Object.assign(w, { scene: new THREE.Scene(), signSpots: [], markers: [], interactables: [], spawn: (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)) });
  buildProps(w);
  const into = w.colliders.filter((c) => c.type === 'c' && roadEdge(c.x, c.z) < c.r);
  assert.deepEqual(into.slice(0, 5).map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`), [], `${into.length} props stick into the road`);
});

test('same seed gives the same benches, bushes and planters as before (golden)', () => {
  const w = fakeWorld(true);
  Object.assign(w, { scene: new THREE.Scene(), signSpots: [], markers: [], interactables: [], spawn: (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)) }); // World.spawn
  // 나무 대신 고정 규칙으로 심은 장식 충돌체 (배치 간격이 장식을 계속 보는지 확인)
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < 396; tx++) {
    if (map.tile[map.i(tx, tz)] === T.GRASS && (tx * 31 + tz * 17) % 23 === 0) w.addCollider({ type: 'c', x: tx + 0.5 - HX, z: tz + 0.5 - HZ, r: 0.42, decor: true });
  }
  const seeded = w.colliders.length;
  buildProps(w);
  const props = w.colliders.slice(seeded);
  assert.ok(props.every((c) => c.decor), 'every bench/bush/planter collider is decor');
  const s = props.map((c) => `${c.x},${c.z},${c.r}`).join(';');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  // 섬을 1.5배 넓히고(WORLD_SCALE) 동글서울 은행을 여의도로 옮긴 뒤의 동일 시드 배치 기준값.
  // 광화문 옆 협동 공사 현장(LANDMARKS 'coopsite') 광장이 생겨 그 자리의 장식이 바뀜.
  // 차도를 2차선(2칸)·4차선(4칸)으로 넓히고 차도 옆 덤불을 드문드문하게 한 뒤의 기준값 (잔디 칸이 줄고 길가 장식이 1653 → 1378개)
  // 한강을 약 40칸으로 넓히고(남쪽 땅이 24칸 아래로) 다리를 4차선으로 넓힌 뒤 (잔디 칸·길가가 달라짐)
  // 실제 서울 도로망(roads.json)으로 판정 칸을 칠한 뒤 (차도 칸 약 12,700 → 7,500 · 잔디가 늘어 길가 장식이 1320개에서 줄어듦 · 길가 장식은 곡선 차도 경계에서 떨어진 자리만)
  // 송파 주거 단지(src/data/residences.js): 단지 길이 생기고 건물 바닥·출입구 앞마당의 장식을 비움
  // 모든 길가 소품을 그린 차도 경계에서 0.5칸(PROP_ROAD_EDGE) 넘게 띄움: 차도 가까이(경계 0.4~0.5칸) 놓이던 덤불이 빠짐 (754 → 706개)
  // 랜드마크를 실제 경위도 자리로 옮기고 건물형 1.5배로 키움 (src/data/landmarkSites.js): 잔디 칸 2013 → 1947 · 도로망·주거 단지 자리가 바뀌어 길가 장식 706 → 753개
  // 한강 다리 도로를 땅 위 4차선 폭으로 줄이고 옆구리 연결로를 다리 끝 노드로 옮김: 잔디 칸 1947 → 1954 · 길가 장식 753 → 776개
  // 2호선을 땅 위 전용 선로(도로는 고가로 넘음)로 바꾸고 광화문광장을 넓히며 도로를 다시 뽑음 (철도가 도로를 자르지 않음 · 정류장 연결로): 잔디 칸 1954 → 1964 · 길가 장식 776 → 768개
  // 2호선 선로 중심선에서 2.4칸(TRACK_PROP_CLEAR) 안엔 길가 소품을 놓지 않음 · 광진구 S자 구간을 펴며 선로가 옮겨감: 길가 장식 768 → 734개
  // 협동 공사 현장을 시청 남쪽에서 중랑구 빈 땅으로 옮김: 잔디 칸 1964 → 1963 · 길가 장식 734 → 736개
  // 명동을 2호선 철길 남쪽으로 (광화문 둘레를 비움): 잔디 칸 1963 → 1961 · 길가 장식 736 → 740개
  // 세빛섬을 반포대교 남단 서쪽 강가로 옮기고 보행 다리 끝 출입구 연결로(반포대로 끝 → 강둑)를 냄: 길가 장식 740 → 745개
  // 중랑 장미공원을 화랑대 철도공원 남쪽 18×18칸 잔디 정원으로 (옛 흙길 장미 터널 자리가 잔디가 되고 동부간선도로가 이어짐): 길가 장식 745 → 776개
  // 한강 다리를 강둑에 직각으로 기울이고(진입로·다리 끝 도로) 당산·잠실철교 경로를 바꿔 도로를 다시 뽑음: 잔디 칸 1961 → 1969 · 길가 장식 776 → 749개
  // 장미터널 옆 동부간선도로(중랑천 양쪽 4차선 둘)를 편도 1차선 하나로 · 터널 자리 잔디는 비움: 잔디 칸 1961 → 1978 · 길가 장식 776 → 732개
  // 화랑대 철도공원 아스팔트 연결로를 지우고 장미공원 둘레 돌길·화랑대 돌길을 깔음: 잔디 칸 1978 → 1979 · 길가 장식 732 → 743개
  // 장미터널 아치를 촘촘하게(0.8칸) · 터널·둘레 돌길 둘레 1칸을 나무·길가 소품 없이 비움: 길가 장식 743 → 758개
  // 비스듬한 한강 다리(main)와 장미터널·둘레 돌길을 합쳐 도로를 다시 뽑음: 잔디 칸 1988 · 길가 장식 734개
  // 노들섬을 넓힌 한강 가운데로 옮기고 크게 · 남북 강둑으로 나무 보행교: 잔디 칸 1988 → 1991 · 길가 장식 734 → 746개
  // 2호선 잠실·송파 구간을 석촌호수 동쪽으로 크게 돌아 잠실야구장 남쪽으로 · 올림픽공원 출입구를 남쪽으로: 잔디 칸 1988 → 1985 (길가 장식 734개 그대로)
  // main(노들섬을 한강 가운데로 등)과 합쳐 도로를 다시 뽑음: 잔디 칸 1988 · 길가 장식 735개
  // 내 집 · 성수 옷가게을 건물형 1.5배에서 1.0배로 줄임 (은행보다 커 보여서): 잔디 칸 1988 → 1990 · 길가 장식 735 → 752개
  // 성수 스타벅스 커브 DT 를 목동 서쪽 빈 들판으로 · 성수 옷가게을 그 자리(카페거리 북쪽)로: 잔디 칸 1990 → 1982 · 길가 장식 752 → 789개
  // 경복궁을 22×22칸으로 넓히고 광화문광장 동쪽에 청계광장(청계천 시작을 그 동쪽 끝으로): 잔디 칸 1982 → 1971 · 길가 장식 789 → 778개
  // 길가 장식이 부동산 필지 바닥·출입구 앞도 비움 (종로 201호를 경복궁 남동쪽 큰길가로): 잔디 칸 1971 그대로 · 길가 장식 778 → 765개
  // 강변북로·올림픽대로를 옛 강변 전용 띠 위에 2차선으로: 잔디 칸 1971 → 1967 · 길가 장식 765 → 763개
  // 가양대교 · 천호대교 + 강변도로가 새 다리 끝까지: 잔디 칸 1967 → 1961 · 길가 장식 763 → 743개
  // 석촌호수(18×15칸)·롯데월드(12×11칸)를 넓히고 2호선을 호수 남쪽으로 · 송파 주거 단지를 송파구 남쪽 끝으로: 잔디 칸 1961 → 1945 · 길가 장식 743 → 751개
  // 한강공원 6곳 (공원 구역 · 강변도로를 공원 너머로 · 공원 안 길·광장): 잔디 칸 1945 → 1930 · 길가 장식 751 → 790개
  // 한강공원 고가 밑을 차도 칸 대신 공원 땅으로 · 세빛섬 출입구 차도 연결로를 뺌: 길가 장식 790 → 820개
  // 난지·뚝섬한강공원 · 서울숲을 넓혀 중랑천 동쪽으로 · 월드컵경기장·성수 카페거리·옷가게를 옮김 · 중랑천 보행 다리 둘: 잔디 칸 1930 → 1936 · 길가 장식 820 → 834개
  // 코엑스를 잠실야구장 서쪽 · 봉은사 바로 남쪽으로 (12×11칸 · 사이 도로 없앰) · 봉은사 10×8칸: 잔디 칸 1936 → 1930 · 길가 장식 834 → 806개
  // 서울숲 서쪽 차도를 빼고 중랑천 보행 다리 둘 (항목 1): 잔디 칸 1930 → 1931 · 길가 장식 806 → 808개
  // 흥인지문뷰 201호(정비소)를 강동구로 (예전 종로 자리 길가 장식이 돌아옴) (항목 2): 잔디 칸 1931 → 1931 · 길가 장식 808 → 814개
  // 광화문·독립문 쪽 갈래 차도를 뺌 (항목 3): 잔디 칸 1931 → 1931 · 길가 장식 814 → 827개
  // 역 진입로를 뺌 (항목 4): 잔디 칸 1931 → 1931 · 길가 장식 827 → 810개
  // 난지 이중 도로를 하나로 · 공원 넓힘 · 월드컵경기장 이동 (항목 5·6): 잔디 칸 1931 → 1926 · 길가 장식 810 → 804개
  // 샛강 남쪽 이동 · 여의도 넓힘 (항목 7): 잔디 칸 1926 → 1919 · 길가 장식 804 → 807개
  // 탄천을 서쪽으로 꺾어 잠실한강공원을 온전히 · 벚나무 뺌 (항목 8): 잔디 칸 1919 → 1918 · 길가 장식 807 → 815개
  // 공원 정리(입구 연결로 없앰·광나루 옮김): 잔디 칸 1918 → 1916 · 길가 장식 815 → 825개
  // 성수 일대 재배치·뚝섬 메운 땅·광나루 넓힘: 잔디 칸 1916 → 1929 · 길가 장식 825 → 838개
  // 성수대교 북단·아차산로·서울숲 군마상 뺌: 잔디 칸 1929 → 1927 · 길가 장식 838 → 828개
  // 도로 정리·강남 도심·두 사람 벤치(양 끝 장식 충돌체): 잔디 칸 1927 → 1929 · 길가 장식 828 → 1089개
  // 도로 다듬기(잔디로 되돌린 차도 조각): 잔디 칸 1929 → 1928 · 길가 장식 1089 → 1056개
  // 도로 다듬기 2 · 뚝섬한강공원 넓힘 · 석촌호수 벚꽃길: 잔디 칸 1928 → 1941 · 길가 장식 1056 → 1053개
  // 가산디지털단지 산업단지 바닥(포장): 잔디 칸 1941 → 1919 · 길가 장식 1053 → 1048개
  // 서울창포원 정원 (남서쪽 빈 잔디까지 · 연못): 잔디 칸 1919 → 1916 · 길가 장식 1048 → 1063개
  // 양화한강공원 바닥 잔디 (보도블록·모래 → 잔디): 잔디 칸 1916 → 1922 · 길가 장식 1063 → 1071개
  // 홍대 거리 재배치 · 홍대 놀이터: 잔디 칸 1922 → 1922 · 길가 장식 1071 → 1055개
  // 운전면허시험장 연습 코스 마당 · 창포원 정원 넓힘: 잔디 칸 1922 → 1903 · 길가 장식 1055 → 1082개
  // 난지·강서 한강공원 바닥 잔디 (보도블록·모래 → 잔디): 잔디 칸 1903 → 1909 · 길가 장식 1082 → 1055개
  // 서울식물원 정원 · 스타벅스 가든 DT 남쪽으로: 잔디 칸 1909 → 1905 · 길가 장식 1055 → 1048개
  // 석촌호수 불규칙한 둥근 호수: 잔디 칸 1905 → 1903 · 길가 장식 1048 → 1048개
  // 중랑장미공원 서쪽 중랑천을 두 번 건너던 화랑로·북부간선도로 다리와 그 사이 길을 뺌: 잔디 칸 1903 → 1907 · 길가 장식 1048 → 1067개
  // 독립문 자리 서울역을 서쪽 빈 땅까지 넓힘 (16×11칸): 잔디 칸 1907 → 1901 · 길가 장식 1067 → 1072개
  // 서울역 부지를 의주로와 1칸 띄워 서쪽으로 (역사는 남북으로 길게 서쪽 끝 · 동쪽은 역 광장): 잔디 칸 1901 그대로 · 길가 장식 1072 → 1054개
  // 은평한옥마을을 36×28칸으로 넓히고(서쪽 바닷가 ~ 남쪽 개울 머리) 스타벅스 팀버 DT 를 마을 동쪽으로: 잔디 칸 1901 → 1901 · 길가 장식 1054 → 1062개
  // 서울아레나 이전·서울역 확장과 은평한옥마을 변경을 함께 반영한 기준값.
  // 흥인지문 · 숭례문을 지움 (부지가 시가지로 · 옛 숭례문 자리는 차도 없이)
  // DDP 를 청계천에서 떼어 북쪽으로 (13×6칸 · 옛 부지 남쪽이 잔디 · 청계천이 제 폭): main(서울아레나)과 합쳐 잔디 칸 1896 → 1895 · 길가 장식 1059 → 1110개
  // 뚝섬한강공원 물가 쪽을 보도블록 광장으로 (분수를 물가 가까이 · 자벌레 전망대는 뺌): 잔디 칸 1895 → 1892 · 길가 장식 1110 → 1095개
  // 운전면허시험장 연습 마당을 장내기능시험 코스로 넓힘 (서쪽 · 남쪽 · 북쪽 잔디까지 · 바닥은 포장 대신 잔디 화단): 잔디 칸 1892 → 1911 · 길가 장식 1095 → 1038개
  // 송파 단독주택 3채 철거(빈 잔디 · 배치형 단독주택 자리)를 main 과 합침: 잔디 칸 1911 그대로 · 길가 장식 1038 → 1050개
  // 운전면허시험장 뒤 창포원 고지대 (licenseHill.js · 부지 뒤쪽 언덕 띠 바닥을 보도블록 → 잔디): 잔디 칸 1911 → 1914 · 길가 장식 1050 → 1047개
  // 농부의마켓을 동쪽 빈 땅까지 23×8칸으로 넓혀 해당 부지 장식과 진입로 주변 소품이 빠짐.
  // 농부의마켓을 23×23 정사각형 광장으로 (북쪽으로 넓힘) · 내부순환로 시작 구간을 광장 서쪽으로 옮기고 율곡로에서 갈라지는 하위 도로로 이음: 잔디 칸 1909 → 1893 · 길가 장식 1030 → 1040개
  // 이태원 지구촌 축제 마당을 예전 자리 북동쪽 빈 잔디로 옮기며 15×8칸으로 (녹사평대로 옆 길가가 부지가 됨): 잔디 칸 1893 → 1890 · 길가 장식 1040 → 1023개
  // DDP 북쪽 '내 집' 명소 건물을 지움 (부지가 시가지로): 잔디 칸 1890 → 1891 · 길가 장식 1023 → 1050개
  // 홍대 인형뽑기 부지를 코인노래방과 같은 5×4칸으로 (동쪽으로 1칸 · 잔디 1줄이 부지로): 잔디 칸 1891 그대로 · 길가 장식 1050 → 1073개 (같은 시드 차례가 밀려 남쪽 배치가 다시 섞임)
  // 논현 가구점 서쪽 길 건너 빈 잔디에 논현 홈데코 (6×7칸 · 문 앞은 잔디 그대로): 잔디 칸 1891 → 1889 · 길가 장식 1073 → 1064개
  // 명동 가게 거리(8×5칸)를 관광안내소 부스 하나(4×3칸)로 줄이고 둘레에 화단 · 벤치 · 가로등: 잔디 칸 1889 → 1891 · 길가 장식 1064 → 1040개
  // 북악 팔각정 뒤 차고 101 · 102호 · 정비소 202호를 지움 (필지 바닥 · 문 앞이 빈 잔디로): 잔디 칸 1891 그대로 · 길가 장식 1040 → 1102개
  // 2026-10-29 지도 정리 (경복궁 · 팔각정 · 월드컵경기장 이동 · 은평한옥마을 · 서울역 · 스타벅스 팀버 DT · 불광천 삭제 · 북쪽 도로 다시 그림): 잔디 칸 1891 → 1934 · 길가 장식 1102 → 974개
  // 올림픽공원 · 잠실~천호 강동 정비소 201호를 지움: 잔디 칸 1934 그대로 · 길가 장식 974 → 959개
  // 광화문광장을 경복궁 앞 큰길 밑부터 청계천까지 분수 정원(14×17칸 · 바닥은 잔디 칸에 벽돌 마당)으로 · 청계천을 서쪽으로 곧게 이음 · 청계광장도 같이 · 명동 부지를 지움: 잔디 칸 1934 → 1935 · 길가 장식 959 → 946개
  // 홍대 거리를 서쪽부터 놀이터 · 코인노래방 · 인형뽑기로 · 미용실을 2호선 철길 북쪽으로 (입구 앞 3칸 비움) · 마포대로가 하나로 이어짐: 길가 장식 946 → 957개
  // 2차 지도: 율곡로 직선화 · 옛 사선 도로 · 아차산로 삭제 · 농부의마켓 16×16 · 2호선 곡선: 잔디 칸 1935 → 1946 · 길가 장식 957 → 960개
  // 광화문광장 앞 2호선을 광장과 나란히 곧게 · 물길 앞 보도 넓힘 · 시청 정류장을 서쪽으로: 잔디 칸 1946 → 1943 · 길가 장식 960 → 948개
  // 광화문광장 서쪽 빈 잔디에 서울시청 (10×17칸 · 바닥은 잔디 칸에 벽돌 앞마당 · 부지 안 통일로 토막이 빠짐): 잔디 칸 1943 그대로 · 길가 장식 948 → 940개
  // 북악 팔각정을 지움 (야경 전망은 남산타워 전망대로 · 언덕과 북악스카이웨이는 그대로 · 옛 부지가 잔디로): 잔디 칸 1943 → 1944 · 길가 장식 940 → 937개
  // 용산 국립중앙박물관 광장(12×7칸 보도블록)을 지우고 같은 자리에 남산 숲속 카페 (바닥은 잔디 칸 · 테라스 돌바닥은 모델): 잔디 칸 1944 → 1947 · 길가 장식 937 → 938개
  // 뚝섬한강공원 물가 광장을 잘라 강으로 되돌리고 남은 잔디 띠를 정원(흩어 놓는 장식 없음 · bare)으로: 잔디 칸 1947 → 1946 · 길가 장식 932 → 905개 (성수 옷가게 이동과 합친 값)
  // 잠실야구장을 롯데월드 동쪽 잔디로 (9×10칸 · 옛 자리로 남부순환로가 이어짐): 잔디 칸 1946 → 1941 · 길가 장식 905 → 932개
  // 뚝섬 정원 둘레 옛 강둑 모래 · 지천 끝 웅덩이를 잔디로: 잔디 칸 1941 → 1945 · 길가 장식 932 → 934개
  // 빈 땅(구역 없음)의 한강 · 지천 강둑 모래를 잔디로 (집 지을 땅 · seoulMap.grassEmptySand) · 성수대교 남단 고리 도로 뺌: 잔디 칸 1941 → 2024
  // DDP 바닥을 보도블럭 대신 잔디로 (부지 78칸 중 광장이던 칸): 잔디 칸 2024 → 2028
  // 은행 광장을 넓히고 덤불을 둘러 노량진수산시장을 동쪽 3칸 (옛 자리 서쪽 끝은 잔디 · 새 자리 동쪽 끝이 부지로): 잔디 칸 2038 → 2036
  // 송파 보행교·주거단지 직선 도로와 develop의 최신 도로 수정을 함께 반영.
  // 성수대교 남단·가양대교 북단의 실제 도로 중심선 이동을 반영한 배치 기준.
  // develop의 탄천 건너편 포장 복구 및 잠실로 합류도 반영.
  assert.equal(seeded, 2037);
  // 시청 정류장을 광장 다리 앞 예전 자리로 · N서울타워를 남쪽으로 5칸 (main 기준 948 → 936개) + 서울시청: 길가 장식 940개
  // 서울시청을 90° 돌려 광화문광장을 보게 · 광장과 사이 한 칸 잔디 띠까지 부지를 넓혀 벽돌로 이음 (부지 10 → 11칸 · 같은 시드 차례가 밀려 다시 섞임): 남산 카페와 합쳐 길가 장식 938 → 957개
  // 성수 옷가게 부지를 서쪽으로 한 칸 (카페거리 건물에 맞붙임 · 사이 잔디 줄이 벽돌로 · 옷가게 동쪽 한 줄이 잔디로): 길가 장식 957 → 932개
  // 반포한강공원 잔디를 강변도로 앞까지 모두 보도블록으로 (서쪽 강변 띠까지): 잔디 칸 1945 → 1941 · 길가 장식 934 → 912개
  // 반포한강공원 양 끝 다리(동작대교 · 반포대교) 쪽 남던 잔디 귀퉁이도 보도블록으로: 길가 장식 912 → 909개
  // 공원 밖 길가 벤치를 모두 뺌 (벤치 하나 = 충돌체 셋 · 주민이 나중에 직접 배치) · 빈 땅 모래를 잔디로: 길가 장식 909 → 476개
  // DDP 바닥 잔디 (잔디 칸이 늘어 같은 시드 차례가 밀림): 길가 장식 476 → 472개
  // 샛강 서쪽 하구를 한강까지 열어 국회의사당 서쪽 옛 강변도로 띠 땅이 물로 (잔디 칸이 줄어 같은 시드 차례가 밀림): 길가 장식 472 → 476개
  // 여의도 보도블록과 맞닿은 광장 가장자리 화분을 뺌 (화분 난수는 그대로 써서 다른 곳 장식은 같은 자리): 길가 장식 476 → 470개
  // 은행 금융가 광장 · 노량진 새벽 골목을 깔고 두 건물을 한 줄로 나란히 옮김 (앞마당 자리는 비우고 옛 자리 잔디에 새로 놓임): 길가 장식 470 → 483개
  // 한강대교 남단 · 관악구: 비스듬한 연결로를 빼고 다리에서 곧게 내려가는 한강대로로 (길가 칸이 바뀌어 같은 시드 차례가 밀림): 길가 장식 483 → 480개
  // 홍대 미용실을 1.5배 → 1.0배 · 부지 8×7 → 6×7칸으로 (옷가게 · 가구점과 같은 크기 · 양옆 1칸씩 잔디로 · 같은 시드 차례가 밀림): 길가 장식 426 → 466개
  // 은행 광장 덤불 울타리 · 노량진수산시장 동쪽 3칸 (울타리 띠는 비우고 같은 시드 차례가 밀림): 길가 장식 466 → 465개
  // 장미터널을 차도에서 띄워 예약 영역이 이동하면서 잔디 칸의 난수 소비 순서가 달라짐.
  // 송파 보행교·주거단지 직선 도로와 develop의 최신 도로 수정을 함께 반영.
  // 운전면허시험장 대각선 연결로 제거·S자 완만한 접속을 최신 도로에 함께 반영.
  // 성수대교 남단 오른쪽 도로의 경계를 다리 오른쪽에 맞춘 뒤의 배치.
  assert.equal(props.length, 437);
  assert.equal((h >>> 0).toString(16), '5ac4d15c');
});

// 길가 벤치·덤불·화분은 장미공원 안에 들어가지 않음 (정원 안 벤치·가로등은 roseGarden.js 가 따로 놓음)
test('no roadside bench, bush or planter lands inside the rose garden', () => {
  const w = fakeWorld(true);
  Object.assign(w, { scene: new THREE.Scene(), signSpots: [], markers: [], interactables: [], spawn: (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)) });
  buildProps(w);
  const g = LANDMARKS.find((l) => l.id === 'rosepark');
  const inside = w.colliders.filter((c) => c.type === 'c' && Math.abs(c.x - g.x) < g.hw + c.r && Math.abs(c.z - g.z) < g.hd + c.r);
  assert.deepEqual(inside.map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`), []);
});

// 길가 소품 자리는 그린 차도 경계(roads.json 곡선 · 연석 바깥선)에서 PROP_ROAD_EDGE(0.5칸) 넘게 떨어짐 (다리·교차로·송파 단지 길 포함)
test('no roadside prop stands within half a tile of the drawn road edge', () => {
  const w = fakeWorld(true);
  Object.assign(w, { scene: new THREE.Scene(), signSpots: [], markers: [], interactables: [], spawn: (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)) });
  buildProps(w);
  const near = w.colliders.filter((c) => c.decor && roadEdge(c.x, c.z) < PROP_ROAD_EDGE);
  assert.deepEqual(near.map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`), []);
  // 나무·가로등·꽃은 World(브라우저)에서 놓임 → 같은 기준(PROP_ROAD_EDGE)으로 거르는지 코드로 확인
  const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  assert.match(src, /const LAMP_EDGE_CLEAR = PROP_ROAD_EDGE, TREE_EDGE_CLEAR = PROP_ROAD_EDGE;/);
  const flowers = src.slice(src.indexOf('buildFlowers() {'), src.indexOf('const geo = flowerGeometries()'));
  assert.match(flowers, /this\.roadEdge\(fx, fz\) >= PROP_ROAD_EDGE/);
  // 미니게임 안내 주민(npcs.js)도 그린 차도 경계 기준으로 먼저 자리를 찾음 (못 찾을 때만 판정 칸 기준 → 아무 데나)
  const npcs = readFileSync(new URL('../src/game/npcs.js', import.meta.url), 'utf8');
  assert.match(npcs, /for \(const edge of \[PROP_ROAD_EDGE \+ 0\.3, PROP_ROAD_EDGE, -Infinity, null\]\)/);
  assert.match(npcs, /world\.roadEdge\(x, z\) >= edge/);
});

// 벤치·덤불·화분이 주거 건물 바닥과 출입구 앞마당(단지 길 건너편까지)에 놓이지 않음
test('benches, bushes and planters keep off residence footprints and entrance aprons', () => {
  const w = fakeWorld(true);
  Object.assign(w, { scene: new THREE.Scene(), signSpots: [], markers: [], interactables: [], spawn: (([x, z]) => ({ x, z }))(nearLandmark('gwanghwamun', 0.5, 1)) });
  buildProps(w);
  assert.ok(RESIDENCE_CLEAR.length >= 4); // 아파트 · 오피스텔 (단독주택 3채는 2026-10-26 철거)
  const inside = w.colliders.filter((c) => c.decor && !clearOfResidences(c.x, c.z, c.r));
  assert.deepEqual(inside.map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`), []);
});

// 한 줄로 7칸 이어진 강변도로 구간 { p, q } (6칸 떨어진 양 끝)
function expressStretch() {
  for (let k = 0; k < map.express.length; k++) {
    const tx = k % NX, tz = (k / NX) | 0;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      let ok = true;
      for (let i = 0; i <= 6 && ok; i++) ok = map.inb(tx + dx * i, tz + dz * i) && map.express[map.i(tx + dx * i, tz + dz * i)] === EX.ROAD;
      if (ok) { const p = center(k); return { p, q: { x: p.x + dx * 6, z: p.z + dz * 6 } }; }
    }
  }
  throw new Error('no expressway');
}

test('people can walk on the car-only riverside expressway (it stayed blocked only while building)', () => {
  const { p } = expressStretch();
  assert.equal(map.carOnly(p.x, p.z), true);
  const w = fakeWorld();
  assert.equal(w.canWalk(p.x, p.z), true);
  assert.equal(w.canDrive(p.x, p.z), true);
  w.placing = true; // 섬을 짓는 동안엔 예전처럼 강변도로에 아무것도 세우지 않음
  assert.equal(w.canWalk(p.x, p.z), false);
  assert.equal(w.canDrive(p.x, p.z), true);
});

test('click-to-walk routes along the riverside expressway', () => {
  const { p, q } = expressStretch(), w = fakeWorld();
  const route = findWalkingRoute((x, z) => w.canWalk(x, z), p, q, { step: 0.5, radius: 1.3 });
  assert.ok(route, 'walking route over the expressway');
  assert.ok(route.some((r) => map.carOnly(r.x, r.z)), 'route uses the expressway');
});

test('map navigation reaches the eastern side of Gangwon Island and detours around a wall', () => {
  const { x, z, rz } = GANGWON_ISLAND, w = fakeWorld();
  const start = { x: x + 8, z: z + rz * 0.5 }, target = { x: x + 20, z: start.z };
  assert.ok(start.x > NX / 2, 'regression: this area lay outside the old centered navigation grid');
  assert.ok(w.canWalk(start.x, start.z) && w.canWalk(target.x, target.z));
  w.addCollider({ type: 'r', x0: x + 13.5, x1: x + 14.5, z0: start.z - 1, z1: start.z + 1 });
  const canWalk = (x, z) => w.canWalk(x, z);
  const path = routeTo(canWalk, start, target, { heightAt: () => 0, smooth: true });
  assert.ok(path, 'the island must produce a walking route');
  const position = { ...start };
  let index = 1;
  for (let frame = 0; frame < 600 && index < path.length; frame++) {
    const step = walkingStep(path, position, index, frame % 7 === 0 ? 1.2 : 0.1);
    const next = { x: position.x + step.x, z: position.z + step.z };
    assert.ok(w.canWalk(next.x, next.z), 'walking must not cross the wall or enter the sea');
    Object.assign(position, next); index = step.index;
  }
  assert.equal(index, path.length);
  assert.ok(Math.hypot(position.x - target.x, position.z - target.z) < 0.01);
  assert.equal(routeTo(canWalk, position, { x: NX - HX + 5, z: position.z }), null);
});
