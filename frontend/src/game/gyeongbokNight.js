// 경복궁 · 광화문 야경: 노을이 지면 켜짐 (낮엔 안 보임)
//  담장 · 광화문 석축 · 문루 · 행각 · 전각 벽에 아래에서 올려 비추는 금빛 (더하기 빛 판 · 아래가 밝고 위로 옅어짐)
//  흥례문 앞 마당 조명기에서 하늘로 부채꼴로 뻗는 서치라이트가 아주 천천히 흔들림
//   은은하게: 가운데가 밝고 가장자리로 갈수록 흐려짐(보는 방향 기준) · 위로 갈수록 옅어지다 하늘에서 사라짐 · 따뜻한 빛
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

const WASH = 0.55;
// 서치라이트 모양 · 밝기 조절값 (여기만 고치면 됨)
export const BEAM_LOOK = Object.freeze({
  opacity: 0.05,        // 전체 밝기 (예전 0.1 의 절반)
  color: '#ffe6c4',     // 빛 색: 살짝 따뜻하고 부드러운 크림색 (예전 차가운 하늘색 #d6e8ff)
  length: 34,           // 빛줄기 길이 (칸)
  topRadius: 0.95,      // 위쪽 퍼진 반지름 · 아래(조명기) 반지름은 baseRadius
  baseRadius: 0.08,
  edge: 2.2,            // 가장자리 흐림: 클수록 가운데만 밝고 가장자리가 더 빨리 사라짐 (0 이면 예전처럼 칼같은 가장자리)
  fade: 1.7,            // 위로 옅어지는 정도: 클수록 아래쪽에 몰리고 하늘에서 일찍 사라짐
  baseFade: 0.04,       // 조명기 바로 위에서 서서히 켜지는 길이 (전체 길이 대비 · 렌즈 앞이 뚝 끊기지 않게)
  swaySpeed: [0.13, 0.17], // 흔들림 빠르기 [앞뒤, 옆] (라디안/초 · 아주 천천히)
  swayAmount: [0.07, 0.12], // 흔들림 크기 [앞뒤, 옆] (라디안)
  glowSize: 0.9,        // 조명기 렌즈 빛 번짐 크기 (예전 1.4)
  glowColor: '#ffd9a8', // 렌즈 빛 번짐 색
});

// 빛줄기 길이 방향 옅어짐 (아래 = 진함 → 위 = 0): 조명기 앞에서 짧게 켜지고 위로 갈수록 (1 - v)^fade 로 사라짐
function beamFadeTex({ fade, baseFade }) {
  const H = 128, c = document.createElement('canvas'); c.width = 4; c.height = H;
  const x = c.getContext('2d');
  for (let row = 0; row < H; row++) {
    const v = 1 - (row + 0.5) / H; // 캔버스 위 = 빛줄기 끝 (uv v = 1)
    const a = Math.min(1, v / baseFade) * (1 - v) ** fade;
    x.fillStyle = `rgba(255,255,255,${a.toFixed(4)})`; x.fillRect(0, row, 4, 1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 가장자리 흐림: 원뿔 면이 보는 쪽을 향한 정도(가운데 1 → 가장자리 0)를 edge 제곱해서 곱함 · 지평선 휨(toon.js)은 그대로
function softBeamMat(look) {
  const m = glowMat({ color: look.color, map: beamFadeTex(look), opacity: 0 });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    sh.uniforms.uBeamEdge = { value: look.edge };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBeamN; varying vec3 vBeamV;')
      .replace('gl_Position = projectionMatrix * mvPosition;', `gl_Position = projectionMatrix * mvPosition;
      vBeamN = normalize(normalMatrix * normalize(vec3(position.x, 0.0, position.z) + 1e-5)); vBeamV = normalize(-mvPosition.xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBeamEdge; varying vec3 vBeamN; varying vec3 vBeamV;')
      .replace('#include <fog_fragment>', `gl_FragColor *= pow(clamp(abs(dot(normalize(vBeamN), normalize(vBeamV))), 0.0, 1.0), uBeamEdge);
      #include <fog_fragment>`);
  };
  m.customProgramCacheKey = () => 'gyeongbok-soft-beam';
  return m;
}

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

  // 서치라이트: 아래가 좁고 위로 퍼지는 속 빈 원뿔 (BEAM_LOOK) · 조명기(검은 통 + 밝은 렌즈)는 낮에도 보임
  const B = BEAM_LOOK;
  const beamGeo = new THREE.CylinderGeometry(B.topRadius, B.baseRadius, B.length, 24, 1, true).translate(0, B.length / 2, 0);
  const beamMat = softBeamMat(B);
  const rigs = beams.map(([x, z, tz, tx], i) => {
    M.box(0.32, 0.18, 0.32, '#2b2e33', x, 0.09, z); M.cyl(0.1, 0.12, 0.08, '#e9f2ff', x, 0.22, z, 10); colC(x, z, 0.2);
    const pivot = new THREE.Group(); pivot.position.set(x, 0.24, z); pivot.visible = false; g.add(pivot);
    pivot.add(new THREE.Mesh(beamGeo, beamMat));
    world.glowSpots?.push([l.x + x * s, 0.4 * s, l.z + z * s, B.glowSize, B.glowColor, [l.x + x * s, l.z + z * s]]);
    return { pivot, tz, tx, ph: i * 1.7 };
  });

  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t) => {
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9), on = k > 0.01;
    wash.visible = on; washMat.opacity = k * WASH;
    beamMat.opacity = k * B.opacity;
    const [sx, sz] = B.swaySpeed, [ax, az] = B.swayAmount;
    for (const r of rigs) {
      r.pivot.visible = on;
      if (on) r.pivot.rotation.set(r.tx + ax * Math.sin(t * sx + r.ph), 0, r.tz + az * Math.sin(t * sz + r.ph));
    }
  });
}
