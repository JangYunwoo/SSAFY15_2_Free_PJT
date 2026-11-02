import * as THREE from 'three';
import { signTexture } from './textures.js';
import { MARKET_BUYER } from './marketNavigation.js';

// ============================================================
//  🐟 노량진 수산시장 매입상 찾기 안내
//  매입상은 입구에서 곧장 보이는 정면 끝 '생선 매입' 코너에 있다.
//   - 매입상 머리 위에 늘 보이는 떠 있는 표시 (🐟 생선 팔기) — 손님에 가려도 보이게 깊이 검사 없이 그림
//   - 입구에서 매입 카운터까지 가운데 통로 바닥 화살표 (곧장 앞으로)
//  guide(true) 면 화살표가 더 밝게 깜빡인다 (생선을 들고 들어왔을 때)
// ============================================================
export const BUYER_MARKER = Object.freeze({ x: MARKET_BUYER.x, y: 4.9, z: MARKET_BUYER.z, text: '🐟 생선 팔기' });
export const BUYER_SPOT = Object.freeze({ x: MARKET_BUYER.spot.x, z: MARKET_BUYER.spot.z }); // 말 걸기 자리 (noryangjinInterior spots 'fish-buyer')
// 입구(0, 7.4)에서 북쪽(-z)으로 가운데 통로를 따라 매입 카운터 앞까지
export const BUYER_ARROWS = Object.freeze([5.6, 3.4, 1.2, -1].map((z) => Object.freeze({ x: 0, z })));

// 화살표 i 가 가리키는 방향 (다음 화살표 쪽, 마지막은 매입상 쪽) — y 축 회전각
export function arrowYaw(points, i, end = BUYER_SPOT) {
  const a = points[i], b = points[i + 1] || end;
  return Math.atan2(b.x - a.x, b.z - a.z);
}

function arrowGeometry() {
  // 끝이 +z 를 가리키는 납작한 화살표 (바닥에 눕힘)
  const s = new THREE.Shape();
  s.moveTo(0, 0.75); s.lineTo(0.62, 0.05); s.lineTo(0.24, 0.05); s.lineTo(0.24, -0.6);
  s.lineTo(-0.24, -0.6); s.lineTo(-0.24, 0.05); s.lineTo(-0.62, 0.05); s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(Math.PI / 2); // shape 의 +y → 월드 +z, 위를 보게
  return g;
}

export class MarketBuyerGuide {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = '매입상 찾기 안내';
    this.guiding = false;
    // 떠 있는 표시: 늘 화면을 보고 벽에 가려지지 않음
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({
      map: signTexture(BUYER_MARKER.text, { w: 256, h: 64, size: 30, bg: '#ffd34d', fg: '#3b2a05' }),
      depthTest: false, depthWrite: false, transparent: true,
    }));
    this.marker.scale.set(3.2, 0.8, 1);
    this.marker.position.set(BUYER_MARKER.x, BUYER_MARKER.y, BUYER_MARKER.z);
    this.marker.renderOrder = 20;
    this.group.add(this.marker);
    // 바닥 화살표
    const geometry = arrowGeometry();
    this.arrows = BUYER_ARROWS.map((p, i) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color: '#ffcf3a', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide,
      }));
      mesh.position.set(p.x, 0.035, p.z);
      mesh.rotation.y = arrowYaw(BUYER_ARROWS, i);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      return mesh;
    });
    this.group.visible = false;
    scene.add(this.group);
  }

  setVisible(on) { this.group.visible = !!on; }
  guide(on) { this.guiding = !!on; }

  update(t, player) {
    if (!this.group.visible) return;
    this.marker.position.y = BUYER_MARKER.y + Math.sin(t * 2.4) * 0.12;
    // 화살표는 입구 → 매입 구역 쪽으로 물결치듯 차례로 밝아짐. 안내 중이면 더 밝게
    const base = this.guiding ? 0.55 : 0.35, amp = this.guiding ? 0.45 : 0.3;
    this.arrows.forEach((m, i) => { m.material.opacity = base + amp * Math.max(0, Math.sin(t * 4 - i * 0.7)); });
    // 매입상 바로 앞에 도착하면 안내 끝
    if (this.guiding && player && Math.hypot(player.x - BUYER_SPOT.x, player.z - BUYER_SPOT.z) < 2.5) this.guiding = false;
  }

  dispose() {
    const geometries = new Set();
    this.group.traverse((o) => {
      if (o.geometry) geometries.add(o.geometry);
      if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
    });
    geometries.forEach((g) => g.dispose());
    this.group.removeFromParent();
  }
}
