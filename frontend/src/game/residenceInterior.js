// ============================================================
//  주거 건물 안: 층마다 하나의 방 (1층 = 로비, 그 위 = 복도) — 위치·층·세대는 src/data/residences.js
//  - 엘리베이터는 모든 층 오른쪽 벽 (앞에 두면 카메라를 가림) · 뒷벽에 그 층 세대 문과 호수 표지판
//  - 1층: 앞 발판 = 밖으로 · 2층부터: 앞 발판 없음 (나가려면 엘리베이터로 1층)
//  - 세대 문에서 E → 세대 안 (기존 집 내부 Interior('home') 재사용, engine.enterResidenceUnit)
//  - 가볍게: 바닥·벽(Interior.buildRoom) + 문·표지판·작은 장식 몇 개
// ============================================================
import * as THREE from 'three';
import { Interior, HOME_HALF } from './interior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { residenceType, residenceUnits, elevatorFloors } from '../data/residences.js';
import { unitDoorLabel } from './residenceBuildings.js';

const HX = HOME_HALF.x, HZ = HOME_HALF.z;
const ACCENT = { apartment: '#7aa0b8', officetel: '#6f6aa8' };

// 층에 있는 세대 문 자리 (뒷벽 x) — 없으면 빈 목록(오피스텔 1층 로비), 1개면 가운데, 2개면 양옆
export const unitDoorXs = (n) => (n <= 0 ? [] : n === 1 ? [0] : Array.from({ length: n }, (_, i) => -2.3 + (4.6 * i) / (n - 1)));

export class ResidenceInterior extends Interior {
  constructor({ look, building, floor, stateOf = () => null }) {
    // 입구 벽: 1층 로비는 유리 쌍여닫이 문 + 창, 위층 복도는 창만 (밖으로 나가는 문은 1층에만)
    const accent = ACCENT[building.type] || '#7aa0b8';
    super('residence', { look, front: { door: floor === 1 ? accent : null, trim: '#f4efe4', glass: '#e6f6ff', flowers: false } });
    const t = residenceType(building), S = this.scene;
    this.residence = { code: building.code, floor };
    this.stateOf = stateOf;
    this.units = residenceUnits(building).filter((u) => u.floor === floor);
    // 뒷벽 간판: 1층은 건물 이름, 위층은 n층
    this.signMesh.material = toonMat({ map: signTexture(floor === 1 ? building.name : `${floor}층`, { w: 200, h: 40, size: 22, bg: '#fff6dc', fg: '#4f6f86' }) });
    // 세대 문 + 호수 표지판 + 문 앞 매트
    unitDoorXs(this.units.length).forEach((x, i) => {
      const u = this.units[i], dz = -HZ - 0.12;
      box(1.15, 2.15, 0.12, '#f4efe4', x, 1.08, dz, S);
      box(0.95, 1.95, 0.1, accent, x, 0.98, dz + 0.05, S);
      box(0.07, 0.07, 0.06, '#f2c14e', x + 0.32, 0.98, dz + 0.12, S);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), toonMat({ map: signTexture(`${u.no}호`, { w: 90, h: 30, size: 18, bg: '#ffffff', fg: '#3b3b44' }) }));
      plate.position.set(x, 2.3, dz + 0.08); S.add(plate);
      box(1.0, 0.03, 0.6, '#d7c3a5', x, 0.02, -HZ + 0.45, S);
      this.spots.push({ kind: 'unitDoor', unit: u, x, z: -HZ + 0.7, r: 1.0, label: unitDoorLabel(u, stateOf(u.parcelCode)) });
    });
    this.elevator(S, HX + 0.18, 0, -Math.PI / 2, accent);
    this.spots.push({ kind: 'elevator', x: HX - 0.9, z: 0, r: 1.1, label: floor === 1 ? '엘리베이터 타기' : '엘리베이터 타기 (1층으로 나가기)' });
    if (floor === 1) {
      // 로비: 왼쪽 우편함 · 층별 안내판 · 입구 러그 · 소파·화분
      const lines = elevatorFloors(building).filter((f) => f.floor > 1 || f.note !== '로비').map((f) => `${f.floor}층  ${f.note}`);
      const size = Math.max(7, Math.min(13, Math.floor(130 / (lines.length + 1)))); // 서버가 윗층을 더 풀면 줄이 늘어남 → 글씨를 줄여 판 안에
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), toonMat({ map: signTexture(`층별 안내\n${lines.join('\n')}`, { w: 150, h: 170, size, bg: '#fff6dc', fg: '#4f6f86' }) }));
      board.position.set(-HX - 0.15 + 0.06, 1.55, 1.9); board.rotation.y = Math.PI / 2; S.add(board);
      box(1.62, 1.82, 0.06, accent, -HX - 0.13, 1.55, 1.9, S).rotation.y = Math.PI / 2;
      box(2.2, 0.025, 1.3, '#e8c9a0', 0, 0.015, HZ - 1.3, S);
      box(1.9, 0.03, 1.0, accent, 0, 0.02, HZ - 1.3, S);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) box(0.08, 0.28, 0.36, c % 2 ? '#c9d6de' : '#dfe7ec', -HX - 0.15, 1.1 + r * 0.32, -0.8 + c * 0.4, S);
      box(1.6, 0.45, 0.7, accent, -2.6, 0.25, 1.4, S); box(1.6, 0.5, 0.18, accent, -2.6, 0.6, 1.72, S);
      box(0.4, 0.4, 0.4, '#c98a5b', 2.9, 0.2, -2.6, S); box(0.55, 0.6, 0.55, '#5b8f62', 2.9, 0.7, -2.6, S);
      this.rect(-3.45, -1.75, 1.0, 1.85); this.rect(2.65, 3.15, -2.85, -2.35);
    } else {
      // 위층: 밖으로 나가는 앞 발판 대신 화분 (나가려면 엘리베이터로 1층)
      this.spots = this.spots.filter((s) => s.kind !== 'exit'); if (this.exitMat) this.exitMat.visible = false;
      for (const x of [-HX + 0.5, 0]) { box(0.4, 0.4, 0.4, '#c98a5b', x, 0.2, HZ - 0.5, S); box(0.5, 0.55, 0.5, '#5b8f62', x, 0.65, HZ - 0.5, S); }
      this.rect(-HX + 0.25, -HX + 0.75, HZ - 0.75, HZ - 0.25); this.rect(-0.25, 0.25, HZ - 0.75, HZ - 0.25);
    }
    this.floorLabel = `${floor}층${floor === 1 ? ' 로비' : ''}`;
    this.floors = t.floors;
  }

  // 세대 상태가 바뀌면 (구매·판매·로그인) 세대 문 앞 안내 글을 다시 씀
  refreshLabels() { for (const s of this.spots) if (s.kind === 'unitDoor') s.label = unitDoorLabel(s.unit, this.stateOf(s.unit.parcelCode)); }

  // 엘리베이터 문 (벽에 붙임): 문틀 + 두 짝 + 층 표시판 + 호출 버튼 · ry 로 벽 방향
  elevator(S, x, z, ry, accent) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; S.add(g);
    box(1.7, 2.4, 0.14, accent, 0, 1.2, 0, g);
    for (const s of [-1, 1]) box(0.68, 2.05, 0.1, '#cfd8dc', s * 0.36, 1.06, 0.07, g);
    box(0.02, 2.05, 0.12, '#9aa7ad', 0, 1.06, 0.08, g);
    box(0.7, 0.24, 0.06, '#3b3b44', 0, 2.55, 0.05, g);
    box(0.14, 0.24, 0.06, '#f4efe4', 1.05, 1.15, 0.06, g);
    box(0.08, 0.08, 0.04, '#ffd166', 1.05, 1.2, 0.1, g);
  }
}
