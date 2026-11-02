// 논현 가구 모형 공통 도구: 둥근 상자(box) · 구 · 원기둥 · 유리 재질
//  좌표: 바닥 가운데 원점 · 정면 +z · 단위 m (실내 주민 키 1.7 · 엉덩이 0.35 · 책상 윗면 0.6)
import * as THREE from 'three';
import { box } from '../world.js';
import { toonMat } from '../toon.js';

export { THREE, box, toonMat };

// 실내 벽 높이 (interior.js WALL_H 와 같음) — 천장걸이 가구는 끈 윗끝이 여기 (천장)
export const CEILING_Y = 3.4;

const GC = {};
export const sphere = (r, color, x, y, z, parent, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(GC.s ||= new THREE.SphereGeometry(1, 16, 12), typeof color === 'object' && !color.isColor ? color : toonMat(color));
  m.position.set(x, y, z); m.scale.set(r * sx, r * sy, r * sz); parent.add(m); return m;
};
export const cylinder = (rt, rb, h, color, x, y, z, parent, seg = 16) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === 'object' && !color.isColor ? color : toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};
// 반투명 유리 (테라리움 · 음료병): 뒤가 비치고 깊이를 쓰지 않음
export const glass = (color = '#e6f0f0', opacity = 0.35) => toonMat({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

// 조명: 스스로 은은하게 빛나는 재질 (켜기 기능이 없어 늘 켜진 모습) · 둘레에 퍼지는 빛 번짐 (화면을 향한 판 · 더해 그림)
export const glowMat = (color, strength = 0.55) => toonMat({ color, emissive: color, emissiveIntensity: strength });
let haloTex = null;
export function halo(r, color, x, y, z, parent, opacity = 0.5) {
  if (typeof document === 'undefined') return null;
  if (!haloTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    haloTex = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.position.set(x, y, z); s.scale.setScalar(r * 2); parent.add(s); return s;
}
