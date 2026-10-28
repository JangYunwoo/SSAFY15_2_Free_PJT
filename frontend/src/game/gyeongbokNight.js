// 경복궁 · 광화문 야경: 노을이 지면 켜짐 (낮엔 안 보임)
//  담장 · 광화문 석축 · 문루 · 행각 · 전각 벽에 아래에서 올려 비추는 금빛 (더하기 빛 판 · 아래가 밝고 위로 옅어짐)
//  흥례문 앞 마당 조명기에서 하늘로 부채꼴로 뻗는 서치라이트가 천천히 흔들림
import * as THREE from 'three';
import { basic, U } from './toon.js';
import { Merger } from './city.js';

// 세로 그라데이션 (아래 = 밝음, 위 = 옅음) · 판·원기둥 모두 uv v = 0 이 아래
function fadeTex(top) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, `rgba(255,255,255,${top})`); gr.addColorStop(1, 'rgba(255,255,255,1)');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowMat = (params) => { const m = basic({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, ...params }); m.defines = { NO_GRADE: '' }; return m; };

const WASH = 0.55, BEAM = 0.1, BEAM_LEN = 30;

// lit: [x, z, 폭, 깊이, 바닥 y, 높이, 색] — 상자 네 면 바로 바깥에 빛 판
// beams: [x, z, 옆 기울기, 앞뒤 기울기] — 조명기 자리 (모델 좌표)
export function gyeongbokNight({ g, M, world, l, s, colC }, lit, beams) {
  const W = new Merger({ round: false }), plane = new THREE.PlaneGeometry(1, 1);
  for (const [x, z, w, d, y0, h, col] of lit) {
    const y = y0 + h / 2, o = 0.025;
    W.geom(plane, col, x, y, z + d / 2 + o, 0, w, h);
    W.geom(plane, col, x, y, z - d / 2 - o, Math.PI, w, h);
    W.geom(plane, col, x + w / 2 + o, y, z, Math.PI / 2, d, h);
    W.geom(plane, col, x - w / 2 - o, y, z, -Math.PI / 2, d, h);
  }
  const washMat = glowMat({ vertexColors: true, map: fadeTex(0.2), opacity: 0 });
  const wash = W.build(washMat); wash.visible = false; g.add(wash);

  // 서치라이트: 아래가 좁고 위로 퍼지는 속 빈 원뿔 · 조명기(검은 통 + 밝은 렌즈)는 낮에도 보임
  const beamGeo = new THREE.CylinderGeometry(0.75, 0.08, BEAM_LEN, 16, 1, true).translate(0, BEAM_LEN / 2, 0);
  const beamMat = glowMat({ color: '#d6e8ff', map: fadeTex(0), opacity: 0 });
  const rigs = beams.map(([x, z, tz, tx], i) => {
    M.box(0.32, 0.18, 0.32, '#2b2e33', x, 0.09, z); M.cyl(0.1, 0.12, 0.08, '#e9f2ff', x, 0.22, z, 10); colC(x, z, 0.2);
    const pivot = new THREE.Group(); pivot.position.set(x, 0.24, z); pivot.visible = false; g.add(pivot);
    pivot.add(new THREE.Mesh(beamGeo, beamMat));
    world.glowSpots?.push([l.x + x * s, 0.4 * s, l.z + z * s, 1.4, '#d6e8ff', [l.x + x * s, l.z + z * s]]);
    return { pivot, tz, tx, ph: i * 1.7 };
  });

  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t) => {
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9), on = k > 0.01;
    wash.visible = on; washMat.opacity = k * WASH;
    beamMat.opacity = k * BEAM;
    for (const r of rigs) {
      r.pivot.visible = on;
      if (on) r.pivot.rotation.set(r.tx + 0.08 * Math.sin(t * 0.23 + r.ph), 0, r.tz + 0.14 * Math.sin(t * 0.31 + r.ph));
    }
  });
}
