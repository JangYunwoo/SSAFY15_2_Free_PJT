// ============================================================
//  🌱 농장 빌딩 한 층 (수직 농장) — 층마다 텃밭 4개(각 최대 12칸) + 엘리베이터
//  - 배치: farmTowerLayout.js · 텃밭 번호 ↔ 층 · 자리는 서버 farm_lots(V58)
//  - 1층: 앞 발판 = 밖으로 · 2층부터: 발판 없음 (엘리베이터로 1층) — 주거 건물(residenceInterior.js)과 같은 방식
//  - 남의 텃밭은 작물 모형만 (E 없음) · 내 텃밭 칸 앞 E → FarmField.interact (engine.interactInside)
//  - 데이터: 들어올 때 서버 /me/farm-lots?floor=N (setLots) · 내 텃밭이 바뀌면 FarmField 데이터로 다시 그림 (syncMine)
// ============================================================
import * as THREE from 'three';
import { Interior, HOME_HALF, SHOP_INFO } from './interior.js';
import { ResidenceInterior } from './residenceInterior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { plotModel, animateMarkers, PLOT_REACH } from './farm.js';
import { plotPrompt } from './farmView.js';
import { LOT_SITES, LOT_W, LOT_D, lotCell, indexOnFloor } from './farmTowerLayout.js';

const HX = HOME_HALF.x, HZ = HOME_HALF.z;
const ACCENT = '#6E9E3A', BORDER = '#8a5a32';

// 실내 색 · 제목 (가게 목록 SHOP_INFO 에 한 줄 — 공용 파일을 고치지 않고 여기서 등록)
SHOP_INFO.farmtower ||= { title: '농장 빌딩', floor: '#e2d3b0', wall: '#f4f8ec', accent: ACCENT, panel: null };

export class FarmTowerInterior extends Interior {
  /** now: () => 서버 기준 지금(ms) — 칸 E 문구의 남은 시간 */
  constructor({ look, floor, floors, now = () => Date.now() }) {
    super('farmtower', { look });
    const S = this.scene;
    this.farmTower = { floor, floors };
    this.now = now;
    this.signMesh.material = toonMat({ map: signTexture(floor === 1 ? '농장 빌딩' : `농장 빌딩 ${floor}층`, { w: 200, h: 40, size: 22, bg: '#fff6dc', fg: '#4f7a2a' }) });

    // 텃밭 자리: 흙 바닥 + 낮은 나무 테두리 + 뒤쪽 이름표 (테두리는 넘어 다닐 수 있게 충돌 없음)
    this.plates = new Map();
    for (const site of LOT_SITES) {
      const hw = LOT_W / 2 + 0.06, hd = LOT_D / 2 + 0.06;
      box(LOT_W, 0.03, LOT_D, '#a5774c', site.x, 0.015, site.z, S);
      box(LOT_W + 0.12, 0.12, 0.08, BORDER, site.x, 0.06, site.z - hd, S);
      box(LOT_W + 0.12, 0.12, 0.08, BORDER, site.x, 0.06, site.z + hd, S);
      for (const sx of [-1, 1]) box(0.08, 0.12, LOT_D + 0.12, BORDER, site.x + sx * hw, 0.06, site.z, S);
      box(0.06, 0.5, 0.06, BORDER, site.x - LOT_W / 2 + 0.3, 0.25, site.z - hd, S);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.32), toonMat('#fff6dc'));
      plate.position.set(site.x - LOT_W / 2 + 0.3, 0.62, site.z - hd + 0.05); S.add(plate);
      this.plates.set(site.index, { mesh: plate, text: null });
    }
    // 왼쪽 벽: 모종 선반
    for (let i = 0; i < 3; i++) {
      box(0.35, 0.06, 1.6, '#c9a77a', -HX + 0.2, 0.6 + i * 0.55, 2.4, S);
      for (let k = 0; k < 4; k++) box(0.16, 0.14, 0.16, k % 2 ? '#6fbf4a' : '#9ad65a', -HX + 0.2, 0.72 + i * 0.55, 1.8 + k * 0.4, S);
    }
    this.rect(-HX, -HX + 0.4, 1.55, 3.25);

    ResidenceInterior.prototype.elevator.call(this, S, HX + 0.18, 0, -Math.PI / 2, ACCENT);
    this.spots.push({ kind: 'elevator', x: HX - 0.9, z: 0, r: 1.1, label: floor === 1 ? '엘리베이터 타기' : '엘리베이터 타기 (1층으로 나가기)' });
    if (floor > 1) { this.spots = this.spots.filter((s) => s.kind !== 'exit'); this.exitMat.visible = false; }
    this.baseSpots = [...this.spots];

    this.crops = new THREE.Group(); this.crops.name = 'farm-tower-crops'; S.add(this.crops);
    this.markers = [];
    this.lots = [];
    this.labelT = 0;
    this.draw();
  }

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
        const { group, markers } = plotModel(plot, cell);
        this.crops.add(group); this.markers.push(...markers);
        if (lot.mine) this.spots.push({ kind: 'farmPlot', farmId: lot.farm.farmId, slot: plot.slot, plot, x: cell.x, z: cell.z, r: PLOT_REACH, label: plotPrompt(plot, this.now()) });
      }
    }
  }

  plate(index, text, mine) {
    const p = this.plates.get(index);
    if (!p || p.text === text) return;
    p.text = text;
    p.mesh.material.map?.dispose();
    p.mesh.material = toonMat({ map: signTexture(text, { w: 150, h: 32, size: 16, bg: mine ? '#7fb24a' : '#fff6dc', fg: mine ? '#ffffff' : '#5a4a3a' }) });
  }

  update(dt, t, keys, busy, mirror) {
    animateMarkers(this.markers, t);
    if ((this.labelT += dt) > 0.5) {
      this.labelT = 0;
      const now = this.now();
      for (const s of this.spots) if (s.kind === 'farmPlot') s.label = plotPrompt(s.plot, now);
    }
    return super.update(dt, t, keys, busy, mirror);
  }
}
