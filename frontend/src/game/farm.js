// ============================================================
//  🌱 농장섬 텃밭 · 농부 보리 (docs/designs/farming-mvp.md §5)
//  - 텃밭은 농장 빌딩 층(야외 테라스, farmTowerInterior.js)에 있다. 여기는 내 텃밭 데이터(서버 /me/farms) · 칸 E · 농부
//  - 텃밭 분양은 부동산 창 · 농장 상점, 넓히기 · 씨앗 · 작물 팔기는 농장섬 농장 상점(farmShop.js · FarmShop.jsx), 폰 농장 앱은 보기만
//  - 작물 모형 plotModel: 빈 흙 · 새싹 · 자라는 중 · 다 자람(작물별), 물 필요 💧 · 수확 ✨
//  - 칸 앞 E: 심기(고른 씨앗 · 한 종류뿐인 씨앗은 바로, 처음 · 다 떨어지면 고르기 창 · R 로 바꾸기) · 물주기 · 비료(자라는 중 · 비료가 있으면) · 거두기
//  - 다시 부르기: 섬에 들어올 때 · 농부 근처에 올 때(10초에 한 번까지) · 가장 이른 다음 단계 시각에 한 번 · 폰에서 바꿨을 때
//  밭 앞에서만 하는 것은 클라이언트 UX 다 (서버는 위치를 믿지 않음)
// ============================================================
import * as THREE from 'three';
import { mat } from './world.js';
import { toast } from './ui.js';
import { sfx } from './sfx.js';
import { Villager } from './npcs.js';
import { npcLook } from './character.js';
import { farmApi } from '../api/farmApi.js';
import { CROP, FERTILIZER } from '../data/catalog.js';
import { onFarmIsland, FARMER_SPOT, FARM_TOWER_DOOR } from './farmIsland.js';
import { plotState, farmerLine, clockSkew, earliestReady, leftText, josa, plantingSeed } from './farmView.js';

const REFRESH_GAP_MS = 10_000;     // 섬 진입 · 농부 근처 다시 부르기 간격
const NEAR_FARMER = 5;
const SEED_KEY = 'farm.seed';   // 마지막으로 고른 씨앗 (이 브라우저에만, 빈 칸 E 로 바로 심음)
const CROP_SCALE = 1.6;          // 작물 모형 크기 (실내 카메라에서도 잘 보이게 — 칸보다 살짝 커도 됨, 흙두둑은 칸 크기)

export const FARMER = {
  name: '농부 보리', tag: '#6E9E3A',
  look: npcLook({ type: 'bear', fur: '#a0703f', shirt: '#7fb24a', pants: '#4a6fa5', accent: '#e6c8a0' }),
  lines: ['텃밭 일은 꾸준함이 제일이여.'],
};

// 작물 모형 (모양만 다르고 재질은 공유)
const G = {
  mound: new THREE.BoxGeometry(1, 0.1, 1),
  leaf: new THREE.BoxGeometry(0.07, 0.16, 0.03),
  stem: new THREE.CylinderGeometry(0.025, 0.03, 1, 6),
  ball: new THREE.SphereGeometry(1, 12, 8),
  berry: new THREE.ConeGeometry(1, 1.6, 8),
  drop: new THREE.SphereGeometry(0.07, 10, 8),
  spark: new THREE.OctahedronGeometry(0.08),
};
const M = {
  soil: () => mat('#8a5a36'), leaf: () => mat('#6fbf4a'), dark: () => mat('#4f9a38'), lettuce: () => mat('#9ad65a'),
  red: () => mat('#e8413a'), straw: () => mat('#ff4d6a'), gold: () => mat('#ffd23f'), water: () => mat('#7cc6f2'),
};

function part(geo, material, x, y, z, sx = 1, sy = 1, sz = 1, parent) {
  const o = new THREE.Mesh(geo, material);
  o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true;
  parent.add(o);
  return o;
}

function sprout(g, h) {
  for (const [a, lean] of [[0, 0.5], [Math.PI, 0.5], [Math.PI / 2, 0.35]]) {
    const l = part(G.leaf, M.leaf(), Math.sin(a) * 0.04, 0.08 * h + 0.05, Math.cos(a) * 0.04, 1, h, 1, g);
    l.rotation.set(Math.cos(a) * lean, a, Math.sin(a) * lean);
  }
}

function ripe(g, code) {
  if (code === 'LETTUCE') {
    part(G.ball, M.dark(), 0, 0.14, 0, 0.26, 0.14, 0.26, g);
    part(G.ball, M.lettuce(), 0, 0.2, 0, 0.19, 0.12, 0.19, g);
  } else if (code === 'TOMATO') {
    part(G.stem, M.dark(), 0, 0.25, 0, 1, 0.45, 1, g);
    part(G.ball, M.leaf(), 0, 0.42, 0, 0.17, 0.12, 0.17, g);
    for (const [x, y, z] of [[0.11, 0.3, 0.02], [-0.09, 0.24, 0.07], [0.02, 0.36, -0.1]]) part(G.ball, M.red(), x, y, z, 0.07, 0.07, 0.07, g);
  } else if (code === 'STRAWBERRY') {
    part(G.ball, M.leaf(), 0, 0.08, 0, 0.24, 0.07, 0.24, g);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, b = part(G.berry, M.straw(), Math.cos(a) * 0.17, 0.07, Math.sin(a) * 0.17, 0.05, 0.05, 0.05, g);
      b.rotation.x = Math.PI;
    }
  } else part(G.ball, M.leaf(), 0, 0.18, 0, 0.2, 0.18, 0.2, g);
}

/**
 * 칸 하나의 모형: 흙두둑 + 작물 + 물방울/반짝이. cell: { x, z, w, d, y? } (그 장면 좌표) · scale: 작물 크기
 *  → { group, markers: [{ mesh, kind: 'drop'|'spark', x, z }] } — 마커는 animateMarkers 로 움직임
 */
export function plotModel(plot, cell, scale = CROP_SCALE) {
  const g = new THREE.Group(); g.position.set(cell.x, cell.y || 0, cell.z);
  part(G.mound, M.soil(), 0, 0.03, 0, cell.w * 0.82, 1, cell.d * 0.82, g);
  const markers = [];
  if (!plot) return { group: g, markers };
  const st = plotState(plot);
  const c = new THREE.Group(); c.scale.setScalar(scale); g.add(c);
  if (st.kind === 'sprout') sprout(c, 1);
  else if (st.kind === 'growing') { const h = 1 + (plot.stage / Math.max(1, plot.stages)) * 1.6; sprout(c, h); part(G.stem, M.dark(), 0, 0.1 * h, 0, 1, 0.2 * h, 1, c); }
  else if (st.kind === 'ripe') ripe(c, plot.cropCode);
  else if (st.kind === 'unknown') sprout(c, 0.7);
  const k = scale / CROP_SCALE; // 물방울 · 반짝이도 작물 크기에 맞춰 (높이는 animateMarkers 가 mk.y0 기준으로 흔듦)
  if (st.water) markers.push({ mesh: part(G.drop, M.water(), 0, 0.8 * k, 0, 1.4 * k, 1.8 * k, 1.4 * k, g), kind: 'drop', x: cell.x, z: cell.z, y0: 0.8 * k });
  if (st.kind === 'ripe') markers.push({ mesh: part(G.spark, M.gold(), 0, 0.9 * k, 0, 1.4 * k, 1.4 * k, 1.4 * k, g), kind: 'spark', x: cell.x, z: cell.z, y0: 0.9 * k });
  return { group: g, markers };
}

/** 물방울은 위아래로, 반짝이는 돌면서 */
export function animateMarkers(markers, t) {
  for (const mk of markers) {
    if (mk.kind === 'drop') mk.mesh.position.y = mk.y0 + Math.sin(t * 3 + mk.x) * 0.07;
    else { mk.mesh.rotation.y = t * 2; mk.mesh.position.y = mk.y0 + Math.sin(t * 2.4 + mk.z) * 0.06; }
  }
}

export class FarmField {
  // hooks: { talk(dialog), openFarmApp(), openFarmShop(), openRealty(), pickSeed({ farmId, slot }), enterTower(door), arrived(), changed(), claimed(r) } — 엔진 쪽 창 · 장면
  constructor({ world, save, hooks }) {
    this.world = world; this.save = save; this.hooks = hooks;
    this.data = null;          // 서버 /me/farms 마지막 응답
    this.skew = 0;             // 서버 시각 − 내 시각
    this.loading = false;
    this.loadGeneration = 0;
    this.lastLoad = -Infinity;
    this.wasOnIsland = false; this.wasNearFarmer = false;
    this.seed = null;          // 마지막으로 고른 작물 코드
    try { this.seed = globalThis.localStorage?.getItem(SEED_KEY) || null; } catch { /* 저장소 막힘: 이번만 기억 */ }
    this.farmer = new Villager(world, FARMER, FARMER_SPOT.x, FARMER_SPOT.z, FARMER_SPOT.face);
    world.villagers.push(this.farmer);
    this.farmerItem = { x: FARMER_SPOT.x, z: FARMER_SPOT.z, r: 1.6, label: `${FARMER.name}에게 말 걸기`, kind: 'farmNpc' };
    world.interactables.push(this.farmerItem);
    this.towerDoor = { x: FARM_TOWER_DOOR.x, z: FARM_TOWER_DOOR.z, r: 1.6, label: '농장 빌딩 들어가기', kind: 'farmTower',
      ret: [FARM_TOWER_DOOR.x, FARM_TOWER_DOOR.retZ], retYaw: Math.PI }; // 나오면 광장(−z) 쪽을 봄
    world.interactables.push(this.towerDoor);
  }

  get member() { return this.save.member && this.save.authenticated; }
  get now() { return Date.now() + this.skew; }
  /** 가진 비료 수 (자라는 칸 E = 비료 주기) */
  get fertilizers() { return this.data?.inventory?.[FERTILIZER.item] || 0; }
  /** 칸 E 문구에 쓰는 것 (farmView.plotPrompt hints) */
  get promptHints() { return { fertilizers: this.fertilizers, inventory: this.data?.inventory || null, seed: this.seed }; }

  /** 빈 칸 E 로 계속 심을 씨앗을 정한다 (고르기 창 · 폰 농장 앱) */
  chooseSeed(code) {
    this.seed = code;
    try { globalThis.localStorage?.setItem(SEED_KEY, code); } catch { /* 저장소 막힘 */ }
    this.hooks.changed?.();
  }
  /** 내 텃밭 번호들 (농장 빌딩 밖 FARM 필지는 빠짐) */
  get myLots() { return (this.data?.farms || []).map((f) => f.lotNo).filter((n) => n != null); }

  // ---------- 서버 ----------

  async refresh(force = false) {
    if (!this.member || this.loading) return;
    if (!force && performance.now() - this.lastLoad < REFRESH_GAP_MS) return;
    this.loading = true; this.lastLoad = performance.now();
    const generation = this.loadGeneration;
    try { const r = await farmApi.mine(); if (this.member && generation === this.loadGeneration) this.apply(r); }
    catch { /* 서버 꺼짐: 마지막 모습 유지 */ }
    finally { if (generation === this.loadGeneration) this.loading = false; }
  }

  /** 서버 응답 반영. 폰 농장 앱에서 바꾼 결과도 여기로 ({ farm } 하나 · { inventory } 만 와도 됨, 처음 보는 farm 은 더함) */
  apply(r) {
    if (!r) return;
    if (r.farms) { this.data = { farms: r.farms, inventory: r.inventory || {}, timeScale: r.timeScale }; this.skew = clockSkew(r.serverTime); }
    else if (this.data) {
      if (r.farm) {
        const known = this.data.farms.some((f) => f.farmId === r.farm.farmId);
        this.data.farms = known ? this.data.farms.map((f) => (f.farmId === r.farm.farmId ? r.farm : f)) : [...this.data.farms, r.farm];
      }
      if (r.inventory) this.data.inventory = r.inventory;
    } else return;
    this.hooks.changed?.();
  }

  reset() {
    this.loadGeneration++;
    this.loading = false;
    this.data = null; this.lastLoad = -Infinity;
    this.hooks.changed?.();
  }

  // ---------- 매 프레임 ----------

  /** 섬 위 (engine updateWorld) */
  update(dt, pos) {
    const onIsland = onFarmIsland(pos.x, pos.z);
    const nearFarmer = Math.hypot(pos.x - FARMER_SPOT.x, pos.z - FARMER_SPOT.z) < NEAR_FARMER;
    if (onIsland && !this.wasOnIsland) this.hooks.arrived?.();
    if ((onIsland && !this.wasOnIsland) || (nearFarmer && !this.wasNearFarmer)) this.refresh();
    else if (onIsland && !this.data && this.member) this.refresh(); // 섬 안에서 로그인 · 재로그인한 경우 (10초 간격)
    this.wasOnIsland = onIsland; this.wasNearFarmer = nearFarmer;
    if (onIsland) this.tick();
  }

  /** 빌딩 안 · 섬 위: 가장 이른 다음 단계 시각이 지나면 한 번 다시 부름 */
  tick() {
    if (!this.data || this.loading) return;
    const next = earliestReady(this.data.farms);
    if (next != null && this.now > next + 300) this.refresh(true);
  }

  // ---------- E ----------

  interact(it) {
    if (it.kind === 'farmNpc') { this.talk(); return; }
    if (it.kind === 'farmTower') { this.hooks.enterTower(it); return; }
    if (it.kind !== 'farmPlot' || !this.data) return;
    const farm = this.data.farms.find((f) => f.farmId === it.farmId);
    const plot = farm?.plots[it.slot];
    if (!plot) return;
    const st = plotState(plot);
    if (st.kind === 'empty') { this.plant(farm, plot); return; }
    if (plot.harvestable) { this.act(() => farmApi.harvest(farm.farmId, plot.slot), (r) => this.harvested(r, plot)); return; }
    if (plot.needsWater) { this.act(() => farmApi.water(farm.farmId, plot.slot), () => sfx.click()); return; }
    if (plot.readyAt && this.fertilizers > 0) {
      this.act(() => farmApi.fertilize(farm.farmId, plot.slot), () => { sfx.coin(); toast(`${FERTILIZER.icon} ${josa(FERTILIZER.name, '을', '를')} 줬어요 · ${josa(st.crop?.name || '작물', '이', '가')} 쑥 자랐어요`); });
      return;
    }
    if (plot.readyAt) toast(`${st.crop?.name || '작물'} 다음 단계까지 ${leftText(Date.parse(plot.readyAt) - this.now)} · 농장 상점 ${josa(FERTILIZER.name, '으로', '로')} 바로 키울 수 있어요`);
  }

  /** 빈 칸 앞 R: 심을 씨앗 바꾸기 (고르기 창에서 고른 씨앗으로 이 칸에 심고 다음부터 그걸로) */
  switchSeed(it) {
    if (it?.kind !== 'farmPlot' || !this.data) return false;
    const plot = this.data.farms.find((f) => f.farmId === it.farmId)?.plots[it.slot];
    if (!plot || plot.cropCode) return false;
    if (plantingSeed(this.data.inventory, this.seed).kinds < 2) return false;
    sfx.click(); this.hooks.pickSeed({ farmId: it.farmId, slot: it.slot });
    return true;
  }

  plant(farm, plot) {
    const { crop, kinds } = plantingSeed(this.data.inventory, this.seed);
    if (!kinds) { sfx.miss(); toast('씨앗이 없어요 · 농장섬 광장 옆 농장 상점에서 살 수 있어요'); this.refresh(true); return; }
    if (!crop) { sfx.click(); this.hooks.pickSeed({ farmId: farm.farmId, slot: plot.slot }); return; }
    this.act(() => farmApi.plant(farm.farmId, plot.slot, crop.code), () => { sfx.click(); toast(`${crop.icon} ${josa(crop.name, '을', '를')} 심었어요 · 이제 물을 주세요`); });
  }

  harvested(r, plot) {
    const crop = CROP[plot.cropCode];
    if (r.rare) { sfx.gold(); toast(`${crop?.icon || ''} ${josa(crop?.name || '작물', '과', '와')} ${crop?.rare?.icon || ''} ${josa(crop?.rare?.name || '희귀 작물', '을', '를')} 거뒀어요!`); }
    else { sfx.coin(); toast(`${crop?.icon || ''} ${josa(crop?.name || '작물', '을', '를')} 거뒀어요!`); }
  }

  async act(call, done) {
    if (this.busy) return;
    this.busy = true;
    try { const r = await call(); this.apply(r); done?.(r); }
    catch (e) { sfx.miss(); toast(e?.message || '잠시 뒤에 다시 해 주세요'); this.refresh(true); }
    finally { this.busy = false; }
  }

  talk() {
    const { line, action } = farmerLine({ member: this.member, loaded: !!this.data, farms: this.data?.farms, inventory: this.data?.inventory, now: this.now });
    const base = { name: FARMER.name, tag: FARMER.tag, lines: [line], resident: 'bori' };
    if (!action) { this.hooks.talk({ ...base, choices: ['이야기하기', '다음에'], keys: ['talk', 'no'] }); return; }
    this.hooks.talk({
      ...base,
      choices: [action === 'claim' ? '텃밭 분양받기' : '폰으로 내 텃밭 보기', '괜찮아요', '이야기하기'],
      keys: ['yes', 'no', 'talk'],
      onChoose: (c) => {
        if (c !== 'yes') { toast('또 놀러 오라구먼!'); return; }
        if (action === 'claim') this.hooks.openFarmShop(); else this.hooks.openFarmApp();
      },
    });
    if (!this.data) this.refresh(true);
  }
}
