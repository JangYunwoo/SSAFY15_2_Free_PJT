// ============================================================
//  뚝섬 음악분수 물줄기 (hanParkScene.js ttukseom 이 둥근 물받이를 그린 뒤 그 위에 세움)
//  - 둥글게 선 물줄기 12개 + 가운데 큰 물줄기: 몇 초마다 춤이 바뀜 (물결처럼 돌기 · 번갈아 · 다 같이 숨쉬기)
//  - 물줄기 끝 물보라 · 물받이로 떨어지는 물방울 · 수면 물결
//  - 노을이 지면 무지개색으로 천천히 바뀜 (반포 달빛무지개분수와 같은 느낌) · 멀면 안 움직임
// ============================================================
import * as THREE from 'three';
import { basic, U } from './toon.js';

const RING = 12, RING_R = 1.3, BASIN_R = 1.85, WATER_Y = 0.18;
const DANCE = 6;     // 춤 하나 길이 (초)
const BLEND = 1.2;   // 다음 춤으로 넘어가는 시간
const DROPS = 3;     // 둘레 물줄기마다 물방울
const MID_DROPS = 16;
const FAR = 60;      // 이보다 멀면 멈춤

const smooth = (x) => x * x * (3 - 2 * x);
const wave = (x) => 0.5 + 0.5 * Math.sin(x);
// 춤: 둘레 i번 물줄기 높이 (0..1)
const DANCES = [
  (i, t) => wave(t * 2.4 - (i / RING) * Math.PI * 4),               // 물결처럼 빙글
  (i, t) => wave(t * 3.2 + (i % 2) * Math.PI),                       // 하나 건너 번갈아
  (i, t) => 0.25 + 0.75 * wave(t * 1.5) * (0.8 + 0.2 * wave(i * 1.7)), // 다 같이 숨쉬기
];
export function ringHeight(i, t) {
  const k = Math.floor(t / DANCE), into = t - k * DANCE;
  const phase = ((k % DANCES.length) + DANCES.length) % DANCES.length;
  const a = DANCES[phase](i, t), b = DANCES[(phase + 1) % DANCES.length](i, t);
  const w = into > DANCE - BLEND ? smooth((into - (DANCE - BLEND)) / BLEND) : 0;
  return 0.35 + 1.25 * (a + (b - a) * w); // 0.35 ~ 1.6m
}
export const midHeight = (t) => 1.5 + 1.1 * wave(t * 1.1) + 0.12 * Math.sin(t * 7.3);

const _o = new THREE.Object3D();

// (x, z): 물받이 가운데 · 반환: 매 프레임 부를 함수 (world.landmarkTicks)
export function musicFountain(world, x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); world.scene.add(g);
  const spray = basic({ color: '#ffffff', transparent: true, opacity: 0.68, depthWrite: false }); spray.defines = { NO_GRADE: '' };
  const foam = basic({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }); foam.defines = { NO_GRADE: '' };
  const jetGeo = new THREE.CylinderGeometry(0.03, 0.065, 1, 10, 1, true).translate(0, 0.5, 0);
  const capGeo = new THREE.SphereGeometry(1, 10, 8);
  const jets = [], caps = [];
  for (let i = 0; i <= RING; i++) { // 마지막 = 가운데
    const a = (i / RING) * Math.PI * 2, r = i < RING ? RING_R : 0, wide = i < RING ? 1 : 1.9;
    const j = new THREE.Mesh(jetGeo, spray); j.position.set(Math.cos(a) * r, WATER_Y, Math.sin(a) * r); j.scale.set(wide, 1, wide); g.add(j); jets.push(j);
    const c = new THREE.Mesh(capGeo, foam); c.position.copy(j.position); g.add(c); caps.push(c);
  }
  const n = RING * DROPS + MID_DROPS, drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 0), spray, n);
  drops.frustumCulled = false; g.add(drops);
  const ripples = [0, 0.5].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 40).rotateX(-Math.PI / 2), basic({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false }));
    m.position.y = WATER_Y + 0.005; g.add(m); return m;
  });
  const tint = new THREE.Color(), white = new THREE.Color('#ffffff');

  return (dt, t, player) => {
    if (player && Math.hypot(player.x - x, player.z - z) > FAR) return;
    // 물줄기 높이 · 끝 물보라 (높을수록 크게)
    const hs = jets.map((_, i) => (i < RING ? ringHeight(i, t) : midHeight(t)));
    jets.forEach((j, i) => {
      j.scale.y = hs[i];
      const s = (i < RING ? 0.07 : 0.12) * (0.8 + 0.25 * Math.sin(t * 9 + i));
      caps[i].position.y = WATER_Y + hs[i]; caps[i].scale.set(s * 1.4, s, s * 1.4);
    });
    // 물방울: 둘레 물줄기 끝에서 바깥 물받이로 · 가운데 끝에서 둘레 쪽으로
    let k = 0;
    for (let i = 0; i < RING; i++) {
      const a = (i / RING) * Math.PI * 2, top = WATER_Y + hs[i];
      for (let d = 0; d < DROPS; d++, k++) {
        const u = (t * 1.2 + d / DROPS + i * 0.071) % 1, r = RING_R + (BASIN_R - 0.1 - RING_R) * u;
        _o.position.set(Math.cos(a) * r, top + (WATER_Y - top) * u * u + 0.12 * u * (1 - u), Math.sin(a) * r);
        _o.updateMatrix(); drops.setMatrixAt(k, _o.matrix);
      }
    }
    const top = WATER_Y + hs[RING];
    for (let d = 0; d < MID_DROPS; d++, k++) {
      const a = d * 2.399, u = (t * 0.9 + d * 0.137) % 1, r = 0.05 + 0.85 * u;
      _o.position.set(Math.cos(a) * r, top + (WATER_Y - top) * u * u + 0.3 * u * (1 - u), Math.sin(a) * r);
      _o.updateMatrix(); drops.setMatrixAt(k, _o.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
    ripples.forEach((m, i) => { const u = (t * 0.4 + i * 0.5) % 1; m.scale.setScalar(0.3 + u * 1.5); m.material.opacity = 0.4 * (1 - u); });
    // 노을: 하얀 물 → 무지개색
    const dusk = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9);
    spray.color.copy(white).lerp(tint.setHSL((t * 0.08) % 1, 0.85, 0.7), dusk);
  };
}
