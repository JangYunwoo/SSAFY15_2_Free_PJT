// ============================================================
//  🌱 농장 빌딩 한 층 = 하늘이 트인 야외 테라스 (다른 건물 안과 같은 따라가기 카메라 · C 테라스 전체 보기)
//  - 배치: farmTowerLayout.js — 텃밭 16개(4 × 4, 각 최대 16칸) · 흙길 · 북쪽 엘리베이터 건물
//  - 1층: 잔디 마당이 섬까지 이어지고 남쪽 출입문으로 나감 · 2층부터: 난간 너머로 아래 바다 · 섬이 보임 (나가려면 엘리베이터로 1층)
//  - 남의 텃밭은 이름표와 작물 모형만 (E 없음) · 내 텃밭 칸 앞 E → FarmField.interact (engine.interactInside)
//  - 데이터: 들어올 때 서버 /me/farm-lots?floor=N (setLots) · 내 텃밭이 바뀌면 FarmField 데이터로 다시 그림 (syncMine)
//  - Interior(주민 · 이동 · E 대상 고르기 · 카메라)를 그대로 쓰고, 방(buildRoom) · 문 발판(buildEntrance) · 카메라 범위 · 걷는 범위만 바꾼다
// ============================================================
import * as THREE from 'three';
import { Interior, SHOP_INFO } from './interior.js';
import { ResidenceInterior } from './residenceInterior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { plotModel, animateMarkers } from './farm.js';
import { plotPrompt } from './farmView.js';
import { FARM_TOWER } from './farmIsland.js';
import { LOT_SITES, LOT_W, LOT_D, LOT_GAP, TERRACE, ELEVATOR, EXIT_GATE, lotCell, indexOnFloor } from './farmTowerLayout.js';

const ACCENT = '#6E9E3A', WOOD = '#8a5a32', GRASS = '#86c95f', PATH = '#e3c995', SOIL = '#a5774c', SKY = '#a9dcf5', SEA = '#5bb8e8';
const CROP_SCALE = 2.2;   // 실내 단위(주민 키 1.7)에서 섬 바깥 작물과 비슷한 크기
const PLOT_REACH = 1.05;  // 칸 1.5 × 1.3 — 이웃 칸과 겹쳐도 가까운 쪽이 잡힘
const WALK = 1.6;         // 넓은 테라스라 실내 기본 걸음(3.8/s)보다 빠르게
const FLOOR_DROP = FARM_TOWER.floorHeight * 2; // 한 층 높이 (실내 단위 = 섬 단위 × 2)

// 실내 색 · 제목 (가게 목록 SHOP_INFO 에 한 줄 — 공용 파일을 고치지 않고 여기서 등록)
SHOP_INFO.farmtower ||= { title: '농장 빌딩', floor: '#e2d3b0', wall: '#f4f8ec', accent: ACCENT, panel: null };

const G = { trunk: new THREE.CylinderGeometry(0.22, 0.3, 1, 7), crown: new THREE.IcosahedronGeometry(1, 1), lamp: new THREE.SphereGeometry(0.22, 10, 8) };
for (const g of Object.values(G)) g.userData.shared = true;

function plane(w, d, color, x, y, z, S) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), toonMat(color));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; S.add(m);
  return m;
}

function tree(S, x, z, s = 1, y = 0) {
  const t = new THREE.Mesh(G.trunk, toonMat('#8a5a36')); t.scale.set(s, 1.4 * s, s); t.position.set(x, y + 0.7 * s, z); t.castShadow = true; S.add(t);
  const c = new THREE.Mesh(G.crown, toonMat((x * 7 + z * 3) % 2 > 0 ? '#5fae45' : '#74c255')); c.scale.setScalar(1.3 * s); c.position.set(x, y + 2.2 * s, z); c.castShadow = true; S.add(c);
}

export class FarmTowerInterior extends Interior {
  /** now: () => 서버 기준 지금(ms) — 칸 E 문구의 남은 시간 · hints: () => 칸 E 문구 재료 (farmView.plotPrompt hints) */
  constructor({ look, floor, floors, now = () => Date.now(), hints = () => ({}) }) {
    super('farmtower', { look });
    const S = this.scene;
    this.farmTower = { floor, floors };
    this.now = now;
    this.hints = hints;
    S.background = new THREE.Color(SKY);
    S.fog = new THREE.Fog(SKY, 45, 150);
    this.camera.far = 400; this.camera.updateProjectionMatrix();
    // 방 조명(Interior)은 실내용이라 밝음 → 줄이고 그림자 지는 햇빛 하나로 (섬처럼)
    for (const l of S.children) {
      if (l.isHemisphereLight) l.intensity = 1.5;
      else if (l.isDirectionalLight) l.intensity = 0;
    }
    const sun = new THREE.DirectionalLight('#fff4dc', 1.5);
    sun.position.set(14, 30, 18); sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 80 });
    sun.shadow.mapSize.set(2048, 2048); S.add(sun);

    // 엘리베이터 건물 정면 간판 · 층 표시
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), toonMat({ map: signTexture(`농장 빌딩 ${floor}층`, { w: 220, h: 42, size: 22, bg: '#fff6dc', fg: '#4f7a2a' }) }));
    sign.position.set(0, 3.5, ELEVATOR.z1 + 0.02); S.add(sign);

    if (floor === 1) this.groundFloor(S); else this.upperFloor(S, floor);
    this.baseSpots = [...this.spots];
    this.crops = new THREE.Group(); this.crops.name = 'farm-tower-crops'; S.add(this.crops);
    this.markers = [];
    this.lots = [];
    this.labelT = 0;
    this.draw();
  }

  // ---------- 테라스 (층마다 같음) ----------

  // Interior 생성자가 부름: 방 대신 테라스 바닥 · 흙길 · 텃밭 자리 · 엘리베이터 건물 · 둘레 나무
  buildRoom() {
    const S = this.scene, T = TERRACE, w = T.x1 - T.x0, d = T.z1 - T.z0, cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2;
    this.spawn = [EXIT_GATE.spawn.x, 0, EXIT_GATE.spawn.z];
    box(w + 6, 0.6, d + 6, '#cdb48a', cx, -0.3, cz, S).receiveShadow = true;  // 테라스 판 (가장자리가 보임)
    plane(w + 6, d + 6, GRASS, cx, 0.001, cz, S);
    const f0 = LOT_SITES[0], f1 = LOT_SITES.at(-1);
    const fx = f1.x + LOT_W / 2 + LOT_GAP, fz0 = f0.z - LOT_D / 2 - LOT_GAP, fz1 = f1.z + LOT_D / 2 + LOT_GAP;
    plane(fx * 2, fz1 - fz0, PATH, 0, 0.01, (fz0 + fz1) / 2, S);                      // 흙길 (밭 사이 전체)
    plane(3, ELEVATOR.spot.z - fz0 + 1.5, PATH, 0, 0.012, (ELEVATOR.spot.z + fz0) / 2 - 0.5, S); // 엘리베이터 앞으로 이어지는 길
    plane(3, T.z1 - fz1 + 0.5, PATH, 0, 0.012, (T.z1 + fz1) / 2, S);                 // 남쪽 출입문 쪽 길
    // 텃밭 자리: 흙 · 낮은 나무 울타리(넘어 다닐 수 있게 충돌 없음) · 북쪽 모서리 이름표
    this.plates = new Map();
    for (const site of LOT_SITES) {
      const hw = LOT_W / 2 + 0.1, hd = LOT_D / 2 + 0.1;
      box(LOT_W, 0.1, LOT_D, SOIL, site.x, 0.05, site.z, S);
      for (const sz of [-1, 1]) box(LOT_W + 0.2, 0.08, 0.08, WOOD, site.x, 0.32, site.z + sz * hd, S);
      for (const sx of [-1, 1]) box(0.08, 0.08, LOT_D + 0.2, WOOD, site.x + sx * hw, 0.32, site.z, S);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.14, 0.5, 0.14, WOOD, site.x + sx * hw, 0.25, site.z + sz * hd, S);
      box(0.1, 1.0, 0.1, WOOD, site.x - LOT_W / 2 + 0.6, 0.5, site.z - hd, S);
      // 이름표는 양면: 남쪽 길 · 북쪽 엘리베이터 쪽 어디서 봐도 글자가 바로 읽히게 기둥 앞뒤로 한 장씩
      const meshes = [1, -1].map((side) => {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), toonMat('#fff6dc'));
        plate.position.set(site.x - LOT_W / 2 + 0.6, 1.15, site.z - hd + side * 0.06);
        if (side < 0) plate.rotation.y = Math.PI;
        S.add(plate);
        return plate;
      });
      this.plates.set(site.index, { meshes, text: null });
    }
    // 흙길 갈림길 가로등 (밭 사이 세로 길 x = ±8 과 1 · 2줄, 3 · 4줄 사이 가로 길이 만나는 곳)
    const crossZ = [(LOT_SITES[0].z + LOT_SITES[4].z) / 2, (LOT_SITES[8].z + LOT_SITES[12].z) / 2];
    for (const [x, z] of crossZ.flatMap((z) => [[-8, z], [8, z]])) {
      box(0.12, 2.6, 0.12, '#4a4f55', x, 1.3, z, S);
      const l = new THREE.Mesh(G.lamp, toonMat('#ffe08a')); l.position.set(x, 2.7, z); S.add(l);
      this.rect(x - 0.1, x + 0.1, z - 0.1, z + 0.1);
    }
    // 엘리베이터 건물: 크림색 벽 + 초록 지붕 + 엘리베이터 문(남쪽)
    const E = ELEVATOR, ew = E.x1 - E.x0, ed = E.z1 - E.z0;
    box(ew, 4.2, ed, '#f4efe2', 0, 2.1, (E.z0 + E.z1) / 2, S);
    box(ew + 0.4, 0.3, ed + 0.4, ACCENT, 0, 4.3, (E.z0 + E.z1) / 2, S);
    ResidenceInterior.prototype.elevator.call(this, S, 0, E.z1 + 0.02, 0, ACCENT);
    this.rect(E.x0, E.x1, E.z0, E.z1);
    this.spots.push({ kind: 'elevator', x: E.spot.x, z: E.spot.z, r: 1.4, label: '엘리베이터 타기' });
    // 엘리베이터 옆: 물뿌리개 · 나무 상자 · 허수아비
    for (const [x, c] of [[-4.2, '#c98a5b'], [-5.2, '#b17d46'], [4.4, '#c98a5b']]) { box(0.8, 0.7, 0.8, c, x, 0.35, E.z1 + 0.8, S); this.rect(x - 0.4, x + 0.4, E.z1 + 0.4, E.z1 + 1.2); }
    box(0.5, 0.35, 0.3, '#7cc6f2', 4.4, 0.88, E.z1 + 0.8, S);
    const sx = T.x1 - 1.2, sz = T.z0 + 1.2;
    box(0.12, 2.2, 0.12, WOOD, sx, 1.1, sz, S); box(1.6, 0.12, 0.12, WOOD, sx, 1.7, sz, S);
    box(0.7, 0.8, 0.4, '#d9534f', sx, 1.5, sz, S); box(0.5, 0.5, 0.5, '#f2d48a', sx, 2.25, sz, S); box(0.9, 0.12, 0.9, '#e0b84f', sx, 2.55, sz, S);
    this.rect(sx - 0.3, sx + 0.3, sz - 0.3, sz + 0.3);
  }

  // Interior 생성자가 부름: 방 앞 발판 대신 아무것도 (1층 출입문은 groundFloor 에서)
  buildEntrance() {}

  // 1층: 잔디가 멀리까지 · 둘레 나무 · 남쪽 출입문
  groundFloor(S) {
    const T = TERRACE;
    plane(400, 400, '#79bd55', 0, -0.02, 0, S);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, r = 32 + (i % 3) * 6;
      tree(S, Math.cos(a) * r * 1.1, Math.sin(a) * r, 1.1 + (i % 2) * 0.3);
    }
    // 남쪽(카메라 쪽) 나무는 주민을 가리지 않게 멀리
    for (let x = T.x0 + 1; x <= T.x1 - 1; x += 4.5) if (Math.abs(x) > 3) tree(S, x, T.z1 + 7, 0.9);
    for (const sx of [-1, 1]) for (let z = T.z0 + 3; z <= T.z1; z += 5) tree(S, sx * (T.x1 + 2.2), z, 0.9);
    // 출입문: 낮은 문기둥 두 개 + 바닥 발판 + 옆 표지판 (카메라가 남쪽 뒤에 있어 머리 위 아치는 주민을 가림)
    const g = EXIT_GATE;
    for (const sx of [-1.8, 1.8]) { box(0.3, 1.1, 0.3, WOOD, g.x + sx, 0.55, T.z1 + 0.2, S); box(0.4, 0.12, 0.4, ACCENT, g.x + sx, 1.16, T.z1 + 0.2, S); this.rect(g.x + sx - 0.15, g.x + sx + 0.15, T.z1 + 0.05, T.z1 + 0.35); }
    box(3, 0.04, 1.2, ACCENT, g.x, 0.02, g.z, S);
    box(0.1, 1.4, 0.1, WOOD, g.x + 2.8, 0.7, T.z1 - 0.3, S);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), toonMat({ map: signTexture('출구 · 농장섬', { w: 150, h: 34, size: 17, bg: '#fff6dc', fg: '#4f7a2a' }) }));
    sign.position.set(g.x + 2.8, 1.45, T.z1 - 0.24); S.add(sign);
    this.rect(g.x + 2.7, g.x + 2.9, T.z1 - 0.4, T.z1 - 0.2);
    this.spots.push({ kind: 'exit', x: g.x, z: g.z, r: 1.4, label: '밖으로 나가기' });
  }

  // 2층부터: 난간 · 아래로 섬 마당과 바다
  upperFloor(S, floor) {
    const T = TERRACE, drop = (floor - 1) * FLOOR_DROP;
    plane(600, 600, SEA, 0, -drop - 6, 0, S);
    const island = new THREE.Mesh(new THREE.CylinderGeometry(70, 76, 6, 40), toonMat('#7fc45c'));
    island.position.set(0, -drop - 3.2, 20); island.receiveShadow = true; S.add(island);
    for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; tree(S, Math.cos(a) * 45, 20 + Math.sin(a) * 40, 1.4, -drop - 0.2); }
    // 난간: 기둥 + 난간대 (테라스 둘레, 엘리베이터 건물 쪽 빼고)
    const rail = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 2);
      const bar = box(len, 0.1, 0.1, '#e9eef0', (x0 + x1) / 2, 1.05, (z0 + z1) / 2, S); bar.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      for (let i = 0; i <= n; i++) box(0.1, 1.05, 0.1, '#cfd8dc', x0 + ((x1 - x0) * i) / n, 0.52, z0 + ((z1 - z0) * i) / n, S);
    };
    rail(T.x0 - 0.3, T.z1 + 0.3, T.x1 + 0.3, T.z1 + 0.3);
    rail(T.x0 - 0.3, T.z0 - 0.3, T.x0 - 0.3, T.z1 + 0.3);
    rail(T.x1 + 0.3, T.z0 - 0.3, T.x1 + 0.3, T.z1 + 0.3);
    rail(T.x0 - 0.3, T.z0 - 0.3, ELEVATOR.x0, T.z0 - 0.3);
    rail(ELEVATOR.x1, T.z0 - 0.3, T.x1 + 0.3, T.z0 - 0.3);
    // 난간 안쪽 화분 줄
    for (let x = T.x0 + 1; x <= T.x1 - 1; x += 3) { box(0.8, 0.5, 0.6, '#c98a5b', x, 0.25, T.z1 - 0.2, S); box(0.7, 0.35, 0.5, '#6fbf4a', x, 0.65, T.z1 - 0.2, S); }
    this.rect(T.x0, T.x1, T.z1 - 0.5, T.z1 + 0.5);
  }

  /** 엘리베이터에서 내린 자리 (문 앞, 남쪽을 봄) */
  standAtElevator() { this.player.position.set(ELEVATOR.spot.x, 0, ELEVATOR.spot.z + 1.2); this.yaw = 0; }

  canWalk(x, z) {
    const T = TERRACE, m = 0.4;
    if (x < T.x0 + m || x > T.x1 - m || z < T.z0 + m || z > T.z1 - m) return false;
    for (const c of this.colliders) if (x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3) return false;
    return true;
  }

  movePlayer(dx, dz) { super.movePlayer(dx * WALK, dz * WALK); }

  // 카메라: 다른 건물 안과 같은 따라가기 (드래그 · 휠 · F 1인칭) · C 는 테라스 전체 보기 (cameraPose)
  get followCamera() { return true; }
  // 하늘이 트인 테라스라 옆·뒤·위로 넉넉히 · 남쪽(출입문 쪽)은 더 멀리
  cameraRoom() {
    const T = TERRACE;
    return { halfX: Math.max(-T.x0, T.x1), halfZ: Math.max(-T.z0, T.z1), wallH: 4.2, above: 12, front: 12, margin: 6 };
  }
  // 카메라가 엘리베이터 건물 앞면보다 북쪽으로 가면 건물(벽 · 지붕 · 문 · 간판)과 뒤 난간을 반투명
  cameraWalls() {
    const E = ELEVATOR;
    return [{ id: 'elevator', axis: 'z', at: E.z1, out: -1, slab: [E.z0 - 0.4, E.z1 + 0.2] }];
  }
  // C 테라스 전체 보기: 남쪽 위에서 텃밭 16개가 다 보이게 (세로 화면은 더 물러남)
  cameraPose() {
    const fit = Math.max(1, 1.6 / Math.max(this.camera.aspect, 0.35));
    return { position: [0, 34 * fit, 38 * fit], target: [0, 0, -1] };
  }

  // ---------- 텃밭 ----------

  /** 서버 /me/farm-lots?floor=N 의 lots ([{ lotNo, owner, mine, farm }]) */
  setLots(lots) { this.lots = lots || []; this.draw(); }

  /** 내 텃밭이 바뀌면(심기 · 물 · 수확 · 넓히기) FarmField 데이터로 내 칸만 바꿔 그린다 */
  syncMine(farms = []) {
    const byId = new Map(farms.map((f) => [f.farmId, f]));
    let changed = false;
    this.lots = this.lots.map((l) => {
      const f = l.mine && byId.get(l.farm.farmId);
      if (!f || f === l.farm) return l;
      changed = true;
      return { ...l, farm: f };
    });
    if (changed) this.draw();
  }

  draw() {
    for (const c of [...this.crops.children]) this.crops.remove(c);
    this.markers = [];
    this.spots = [...this.baseSpots];
    const byIndex = new Map(this.lots.map((l) => [indexOnFloor(l.lotNo), l]));
    for (const site of LOT_SITES) {
      const lot = byIndex.get(site.index);
      this.plate(site.index, lot ? `${lot.lotNo}번 · ${lot.mine ? '내 텃밭' : lot.owner || '주민'}` : '빈 텃밭', lot?.mine);
      if (!lot) continue;
      for (const plot of lot.farm.plots) {
        const cell = lotCell(site.index, plot.slot);
        if (!cell) continue;
        const { group, markers } = plotModel(plot, { ...cell, y: 0.1 }, CROP_SCALE);
        this.crops.add(group); this.markers.push(...markers);
        if (lot.mine) this.spots.push({ kind: 'farmPlot', farmId: lot.farm.farmId, slot: plot.slot, plot, x: cell.x, z: cell.z, r: PLOT_REACH, label: plotPrompt(plot, this.now(), this.hints()) });
      }
    }
  }

  plate(index, text, mine) {
    const p = this.plates.get(index);
    if (!p || p.text === text) return;
    p.text = text;
    p.meshes[0].material.map?.dispose();
    const material = toonMat({ map: signTexture(text, { w: 170, h: 36, size: 17, bg: mine ? '#7fb24a' : '#fff6dc', fg: mine ? '#ffffff' : '#5a4a3a' }) });
    for (const mesh of p.meshes) mesh.material = material;
  }

  update(dt, t, keys, busy, mirror, stick) {
    animateMarkers(this.markers, t);
    if ((this.labelT += dt) > 0.5) {
      this.labelT = 0;
      const now = this.now(), hints = this.hints();
      for (const s of this.spots) if (s.kind === 'farmPlot') s.label = plotPrompt(s.plot, now, hints);
    }
    return super.update(dt, t, keys, busy, mirror, stick); // stick: 모바일 조이스틱
  }
}
