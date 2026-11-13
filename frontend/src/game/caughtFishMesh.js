import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fishArt } from '../fishdex/fishArt.js';
import { prepareFishArt } from '../fishdex/fishArtPresentation.js';
import { basic, toonMat, stylize } from './toon.js';
import { FISH_SPECIES } from './caughtFishSpecies.js';
import { CREATURE_SHAPES, CREATURE_SPEC, buildCreatureParts } from './caughtCreatureMesh.js';

// ============================================================
//  낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
//  섬 나무 · 꽃과 같은 방법으로 만든다 (city.js leafKit · palmTree, flowerKit.js):
//   몸통   = 줄기처럼 선반으로 깎은 회전체 + 자리마다 정한 정점색 (등 → 옆 → 배, 무늬, 옆줄, 아가미 선, 입)
//   비늘   = 나무 잎처럼 작은 렌즈 조각을 몸 겉면에 줄줄이 엇갈려 덮음 (앞 비늘이 뒤 비늘을 덮고, 뿌리 어둡게 · 끝 밝게)
//   지느러미 = 야자잎처럼 살(줄기) 사이에 홈이 진 막 · 뿌리 짙게 · 끝 밝게 · 앞뒤 두 장
//   얼굴   = 꽃 가운데처럼 납작한 렌즈 조각 (밝은 눈두덩 위에 콩알 눈 · 입술 · 볼)
//  모두 정점색 툰 재질 (toonMat vertexColors) · 이 물고기만 쓰는 재질 · 도형이라 dispose 해도 다른 것에 영향 없음
// ============================================================

// 길이(m)는 실제 길이(cm)를 보기 좋게 줄인 값.
// 사람 비율: 섬 주민 키 1.36(월드) = 160cm → 1cm ≈ 0.0085. 작은 물고기는 손바닥(약 17cm), 큰 물고기는 사람 몸(160cm)까지
export const PERSON_HEIGHT = 1.36;
export const CM = PERSON_HEIGHT / 160;
export const caughtFishLength = (lengthCm) => THREE.MathUtils.clamp((Number(lengthCm) || 20) * CM, 17 * CM, 160 * CM);

// 체형 (몸 길이 1 기준)
//  h 몸 높이 · w 두께/높이 · peak 가장 굵은 곳(0 꼬리 ~ 1 주둥이) · nose 주둥이 뾰족함 · ped 꼬리자루 굵기 · belly 배 처짐
//  tail 꼬리 모양 · tl 꼬리 길이 · dorsal / anal: [앞뒤 구간 u0 ~ u1, 높이, 종류 soft | spiny | sickle | band]
//  pelvic 배지느러미 · pec 가슴지느러미 크기 · scales 비늘 · pattern 무늬 · eye side | top | flat · mouth 입 크기 · whiskers 수염 쌍
const SPEC = {
  stream: { h: 0.28, w: 0.62, peak: 0.58, nose: 0.6, ped: 0.1, belly: 0.05, tail: 'fork', tl: 0.2, dorsal: [[0.44, 0.62, 0.1, 'soft'], [0.2, 0.3, 0.05, 'soft']], anal: [[0.2, 0.32, 0.05, 'soft']], pelvic: true, pec: 0.1, scales: true, pattern: 'wavy' },
  slender: { h: 0.18, w: 0.7, peak: 0.58, nose: 0.75, ped: 0.12, belly: 0, tail: 'fork', tl: 0.16, dorsal: [[0.4, 0.56, 0.07, 'soft']], anal: [[0.22, 0.34, 0.05, 'soft']], pelvic: true, pec: 0.08, scales: true, pattern: 'stripe' },
  deep: { h: 0.46, w: 0.4, peak: 0.55, nose: 0.45, ped: 0.1, belly: 0.08, tail: 'fork', tl: 0.2, dorsal: [[0.24, 0.72, 0.12, 'spiny']], anal: [[0.2, 0.38, 0.08, 'soft']], pelvic: true, pec: 0.12, scales: true, pattern: 'speckle' },
  stout: { h: 0.34, w: 0.7, peak: 0.6, nose: 0.4, ped: 0.13, belly: 0.1, tail: 'square', tl: 0.17, dorsal: [[0.24, 0.72, 0.11, 'spiny']], anal: [[0.2, 0.34, 0.07, 'soft']], pelvic: true, pec: 0.13, scales: true, pattern: 'blotch' },
  grouper: { h: 0.4, w: 0.75, peak: 0.6, nose: 0.3, ped: 0.14, belly: 0.14, tail: 'round', tl: 0.16, dorsal: [[0.22, 0.74, 0.11, 'spiny']], anal: [[0.18, 0.32, 0.08, 'soft']], pelvic: true, pec: 0.14, scales: true, pattern: 'blotch', mouth: 0.9, lips: true },
  tuna: { h: 0.34, w: 0.82, peak: 0.55, nose: 0.75, ped: 0.07, belly: 0.04, tail: 'crescent', tl: 0.26, dorsal: [[0.52, 0.64, 0.14, 'sickle'], [0.3, 0.37, 0.12, 'sickle']], anal: [[0.3, 0.37, 0.1, 'sickle']], finlets: true, pelvic: true, pec: 0.12, pattern: 'wavy' },
  round: { h: 0.56, w: 0.92, peak: 0.55, nose: 0.15, ped: 0.16, belly: 0.25, tail: 'round', tl: 0.13, dorsal: [[0.18, 0.3, 0.07, 'soft']], anal: [[0.18, 0.3, 0.06, 'soft']], pec: 0.1, pattern: 'spots', mouth: 0.3 },
  ribbon: { h: 0.1, w: 0.35, peak: 0.7, nose: 0.9, ped: 0.15, belly: 0, tail: 'point', tl: 0.1, dorsal: [[0.04, 0.9, 0.035, 'band']], anal: [[0.3, 0.6, 0.012, 'band']], pec: 0.05, pattern: 'metal' },
  eel: { h: 0.13, w: 0.9, peak: 0.65, nose: 0.5, ped: 0.35, belly: 0, tail: 'point', tl: 0.08, dorsal: [[0.02, 0.62, 0.04, 'band']], anal: [[0.02, 0.45, 0.035, 'band']], pec: 0.06 },
  flat: { h: 0.52, w: 0.18, peak: 0.5, nose: 0.3, ped: 0.12, belly: 0, tail: 'round', tl: 0.15, dorsal: [[0.06, 0.86, 0.07, 'band']], anal: [[0.06, 0.7, 0.07, 'band']], pec: 0.08, scales: true, pattern: 'freckle', eye: 'flat' },
  catfish: { h: 0.26, w: 1, peak: 0.72, nose: 0.12, ped: 0.14, belly: 0.1, tail: 'round', tl: 0.15, dorsal: [[0.55, 0.66, 0.07, 'soft']], anal: [[0.08, 0.4, 0.05, 'band']], pelvic: true, pec: 0.12, mouth: 1, whiskers: 2 },
  carp: { h: 0.38, w: 0.62, peak: 0.58, nose: 0.3, ped: 0.12, belly: 0.08, tail: 'fork', tl: 0.2, dorsal: [[0.32, 0.68, 0.1, 'soft']], anal: [[0.2, 0.3, 0.07, 'soft']], pelvic: true, pec: 0.12, scales: true, bigScales: true, whiskers: 1 },
  shark: { h: 0.28, w: 0.85, peak: 0.55, nose: 0.85, ped: 0.09, belly: 0.04, tail: 'shark', tl: 0.28, dorsal: [[0.5, 0.64, 0.17, 'sickle'], [0.18, 0.24, 0.06, 'sickle']], anal: [[0.2, 0.26, 0.05, 'sickle']], pelvic: true, pec: 0.2, pattern: 'spots', gills: 5 },
  goby: { h: 0.26, w: 0.9, peak: 0.72, nose: 0.1, ped: 0.14, belly: 0.14, tail: 'round', tl: 0.14, dorsal: [[0.5, 0.64, 0.08, 'soft'], [0.28, 0.46, 0.07, 'soft']], anal: [[0.25, 0.42, 0.05, 'soft']], pelvic: true, pec: 0.13, scales: true, pattern: 'freckle', eye: 'top', mouth: 0.7 },
};
// 물고기 체형 + 물고기가 아닌 수산생물 (새우 · 게 · 오징어 · 문어, caughtCreatureMesh.js)
export const CAUGHT_FISH_BODIES = [...Object.keys(SPEC), ...CREATURE_SHAPES];
export const bodyOf = (shape) => SPEC[shape] || CREATURE_SPEC[shape] || SPEC.stream;
const RARE = new Set(['S', 'S+']);
const GILL_U = 0.74; // 아가미 뚜껑 자리 (이 앞이 머리)
const V = THREE.Vector3;
const smooth = (a, b, x) => { const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const SHADE = new THREE.Color('#2e2218');

// ---------- 몸 모양 ----------
// 꼬리(u=0) ~ 주둥이(u=1) 몸 반지름 0~1
function radius(u, s) {
  let r;
  if (u <= s.peak) r = s.ped + (1 - s.ped) * Math.pow(Math.sin((u / s.peak) * Math.PI / 2), 0.9);
  else r = 0.03 + 0.97 * Math.pow(Math.cos(((u - s.peak) / (1 - s.peak)) * Math.PI / 2), 0.3 + s.nose * 0.9);
  return r * (1 + 0.03 * smooth(GILL_U - 0.004, GILL_U + 0.012, u) * (u < 0.97 ? 1 : 0)); // 아가미 뚜껑이 살짝 도드라짐
}
// 몸 겉면 한 점: u 길이, c = cos(둘레각) 1 등 ~ -1 배, sn = sin(둘레각) 옆
function surface(s, u, c, sn, out = new V()) {
  const R = radius(u, s) * s.h / 2;
  const cc = Math.sign(c) * Math.pow(Math.abs(c), 0.92); // 살짝 통통한 단면
  return out.set(u - 0.5, -0.04 * s.h * u * u * u + R * (cc > 0 ? cc : cc * (1 + s.belly)), R * s.w * sn);
}
const surfNormal = (s, u, c, sn) => {
  const e = 0.004, p = surface(s, u, c, sn), a = Math.atan2(sn, c);
  const pu = surface(s, Math.min(1, u + e), c, sn).sub(surface(s, Math.max(0, u - e), c, sn));
  const pa = surface(s, u, Math.cos(a + e), Math.sin(a + e)).sub(surface(s, u, Math.cos(a - e), Math.sin(a - e)));
  const n = new V().crossVectors(pu, pa).normalize();
  if (n.dot(new V(0, p.y, p.z)) < 0) n.negate();
  return n;
};

// ---------- 무늬 (자리마다 정한 색 · 등 꼭대기 · 배 바닥은 w = 0 으로 무늬 없음) ----------
const frac = (x) => x - Math.floor(x);
function pattern(k, s, colors, u, c, sn, w, out) {
  const dark = colors.dark, pc = colors.pc, f = s.faint ? 0.5 : 1;
  if (k === 'wavy' && c > 0.25 && Math.sin(u * 44 + Math.sin(c * 9 + u * 6) * 2.2) > 0.4) out.lerp(dark, 0.36 * w);
  else if (k === 'blotch' && Math.sin(u * 19 + sn * 2.5) * Math.sin(c * 5.5 + u * 9) + 0.35 * Math.sin(u * 41 + c * 13) > 0.5) out.lerp(dark, 0.3 * w);
  else if (k === 'mottle' && Math.sin(u * 15 + sn * 2) * Math.sin(c * 4.5 + u * 7) + 0.4 * Math.sin(u * 33 + c * 11) > 0.35) out.lerp(dark, 0.48 * w);
  else if (k === 'tiger' && Math.sin(u * 30 + Math.sin(c * 4) * 1.5) * Math.sin(c * 9 + u * 5 + sn) > 0.3 && c > -0.6) out.lerp(dark, 0.5 * w);
  else if (k === 'spots' && c > -0.2 && Math.sin(u * 58) * Math.sin(c * 24 + sn * 7) > 0.8) out.lerp(dark, 0.42 * f * w);
  else if (k === 'redspots' && c > -0.5 && Math.sin(u * 55) * Math.sin(c * 20 + sn * 5) > 0.75) out.lerp(pc, 0.65 * w);
  else if (k === 'speckle' && c > 0 && Math.sin(u * 63 + c * 9) * Math.sin(c * 27 + sn * 11) > 0.84) out.lerp(colors.speck, 0.35 * w);
  else if (k === 'freckle' && Math.sin(u * 77 + c * 5) * Math.sin(c * 23 + sn * 9 + u * 7) > 0.8) out.lerp(dark, 0.26 * w);
  else if (k === 'stripe' && Math.abs(c - 0.02) < 0.09 && u > 0.06 && u < 0.8) out.lerp(colors.belly, 0.55 * w);
  else if (k === 'metal') out.lerp(colors.white, 0.28 * (0.5 + 0.5 * Math.cos(Math.atan2(sn, c) * 2)) * w);
  // 세로 띠 (돌돔 · 능성어 · 감성돔 …): 몸통(꼬리자루 ~ 아가미)에 bars 줄, slant 만큼 비스듬히
  else if (k === 'bars' && u > 0.1 && u < 0.8 && c > -0.75 && frac(((u - 0.1) / 0.7 + (s.slant || 0) * c * 0.12) * (s.bars || 6)) < 0.42) out.lerp(pc, (s.faint ? 0.28 : 0.62) * w);
  // 노란 옆줄 (방어 · 전갱이 · 옥돔)
  else if (k === 'goldLine' && Math.abs(c - 0.02) < 0.065 && u > 0.04 && u < 0.88) out.lerp(pc, (s.faint ? 0.42 : 0.7) * w);
  // 눈을 지나는 비스듬한 띠 (잿방어)
  else if (k === 'headband' && Math.abs(u - (0.86 - 0.07 * c)) < 0.022 && c > -0.1) out.lerp(dark, 0.55 * w);
  // 배 쪽 가로 줄 (가다랑어) · 몸 가로 줄 (숭어 · 쥐노래미)
  else if (k === 'bellyLines' && c < -0.05 && c > -0.8 && frac(c * 6) < 0.3 && u > 0.15 && u < 0.72) out.lerp(dark, 0.45 * w);
  else if (k === 'lines' && c > -0.45 && frac((c + 1) * 5.5) < 0.22 && u > 0.08 && u < GILL_U) out.lerp(dark, 0.2 * w);
  // 분홍 옆 띠 (송어) · 노란 배 (참조기) · 흰 배 (복어)
  else if (k === 'pinkBand' && Math.abs(c - 0.0) < 0.14 && u > 0.08 && u < 0.85) out.lerp(pc, 0.5 * w);
  else if (k === 'goldBelly' && c < -0.15) out.lerp(pc, 0.55 * w);
  else if (k === 'whiteBelly' && c < -0.25) out.lerp(colors.white, 0.6 * w);
  else if (k === 'bellyDots' && c < -0.1 && c > -0.7 && Math.sin(u * 70) * Math.sin(c * 30) > 0.85) out.lerp(colors.white, 0.6 * w);
  // 어깨 검은 점 · 등 점줄 (전어)
  else if (k === 'shoulderSpot' && Math.hypot((u - 0.7) * 2.2, c - 0.35) < 0.1) out.lerp(dark, 0.75 * w);
  else if (k === 'backDots' && c > 0.3 && frac(u * 38) < 0.35 && frac(c * 5) < 0.3) out.lerp(dark, 0.35 * w);
  // 옆줄 흰 점 (붕장어) · 모비늘 (전갱이: 꼬리 쪽 옆줄이 굵고 진함) · 눈 뒤 줄 (우럭)
  else if (k === 'dotLine' && Math.abs(c - 0.12) < 0.04 && frac(u * 44) < 0.4) out.lerp(colors.white, 0.75 * w);
  else if (k === 'scutes' && Math.abs(c - 0.02) < 0.06 && u > 0.06 && u < 0.4 && frac(u * 60) < 0.55) out.lerp(dark, 0.4 * w);
  // 등 안장 무늬 (까치상어): 등에서 옆구리 중간까지 내려오는 짙은 띠, 등 쪽이 넓고 아래로 갈수록 좁아짐
  else if (k === 'saddles' && u > 0.08 && u < 0.72 && c > 0.05 && frac((u - 0.08) / 0.64 * (s.bars || 6)) < 0.18 + 0.2 * c) out.lerp(SHADE, 0.5 * w);
  // 촘촘한 검은 점 (까치상어): 배를 뺀 몸 전체
  else if (k === 'dots' && c > -0.35 && u > 0.04 && Math.sin(u * 96 + c * 3) * Math.sin(c * 34 + sn * 11) > 0.86) out.lerp(SHADE, 0.75 * w);
  else if (k === 'eyeStreaks' && u > 0.76 && u < 0.92 && (Math.abs(c - 0.05 - (0.9 - u)) < 0.03 || Math.abs(c + 0.25 - (0.9 - u)) < 0.03)) out.lerp(dark, 0.5 * w);
}

// ---------- 몸 색 (줄기 tint 처럼 자리마다) ----------
function bodyTint(s, colors, u, c, sn, out) {
  // 등 → 옆 → 배 (등 꼭대기 · 배 바닥은 2D 와 같은 등 · 배 색 그대로)
  if (c >= 0.1) out.copy(colors.base).lerp(colors.back, Math.min(1, (c - 0.1) / 0.8));
  else if (c <= -0.15) out.copy(colors.base).lerp(colors.belly, Math.min(1, (-0.15 - c) / 0.6));
  else out.copy(colors.base);
  const w = 1 - Math.pow(Math.abs(c), 6);
  if (w <= 0) return out;
  const dark = colors.dark;
  for (const k of s.patterns) pattern(k, s, colors, u, c, sn, w, out);
  // 옆줄 (비늘 있는 물고기)
  if (s.scales && Math.abs(c - 0.12 - 0.05 * Math.sin(u * 3)) < 0.022 && u > 0.08 && u < GILL_U) out.lerp(dark, 0.18 * w);
  // 아가미: 뚜껑 선 + 앞쪽 뺨은 조금 밝게 (상어는 아가미구멍 다섯 줄)
  if (s.gills) {
    for (let i = 0; i < s.gills; i++) if (Math.abs(u - (0.69 + i * 0.018)) < (s.gillW || 0.004) && c > -0.35 && c < 0.45) out.lerp(dark, (s.gillW ? 0.7 : 0.45) * w);
  } else if (Math.abs(u - GILL_U - 0.02 * c * c) < 0.007 && Math.abs(c) < 0.86) out.lerp(dark, 0.34 * w);
  else if (u > GILL_U + 0.01 && u < 0.97) out.lerp(colors.belly, 0.08 * w);
  // 입: 주둥이 끝에서 뒤로 (입이 큰 물고기는 길게)
  const m = s.mouth ?? 0.4, mc = s.mouthC ?? (-0.08 - 0.12 * m);
  if (u > 0.975 - 0.05 * m && Math.abs(c - mc) < 0.05 && Math.abs(sn) > 0.3) out.lerp(dark, 0.62);
  // 줄기처럼 꼬리 쪽이 조금 어둡고 머리 쪽이 밝게
  return out.multiplyScalar(1 + w * (0.06 * u - 0.03));
}

function bodyGeometry(s, colors, lite = false) {
  const NU = lite === 'pile' ? 18 : lite ? 26 : 40, NA = lite === 'pile' ? 12 : lite ? 18 : 28, pos = [], col = [], index = [], c = new THREE.Color(), p = new V();
  const us = [];
  for (let i = 0; i <= NU; i++) us.push(0.5 - 0.5 * Math.cos((i / NU) * Math.PI)); // 양 끝(꼬리자루 · 주둥이)을 촘촘히
  for (const u of us) {
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI * 2, cc = Math.cos(a), sn = Math.sin(a);
      surface(s, u, cc, sn, p); pos.push(p.x, p.y, p.z);
      bodyTint(s, colors, u, cc, sn, c); col.push(c.r, c.g, c.b);
    }
  }
  // 면이 바깥을 보게 (둘레각은 등 → 옆(+z) 방향, 길이는 꼬리 → 머리(+x) 방향)
  for (let i = 0; i < NU; i++) for (let j = 0; j < NA; j++) {
    const a = i * (NA + 1) + j, b = a + NA + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // 양 끝 마개
  for (const [ring, u, flip] of [[0, 0, true], [NU, 1, false]]) {
    const ci = pos.length / 3, q = surface(s, u, 1, 0);
    pos.push(q.x, (q.y + surface(s, u, -1, 0).y) / 2, 0);
    bodyTint(s, colors, u, 0, 1, c); col.push(c.r, c.g, c.b);
    for (let j = 0; j < NA; j++) {
      const a = ring * (NA + 1) + j;
      if (flip) index.push(ci, a, a + 1); else index.push(ci, a + 1, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ---------- 조각 붙이기 (leafKit 의 tint · flat 과 같은 결) ----------
const LENS = new THREE.SphereGeometry(1, 8, 2).toNonIndexed(); // 납작하게 눌러 쓰는 둥근 조각 (꽃잎 ROUND 와 같음 · 입술)
const DISC = new THREE.CircleGeometry(1, 18).toNonIndexed(); // 몸에 붙는 둥근 판 (눈두덩 · 볼)
const SCALE = new THREE.CircleGeometry(1, 8, -Math.PI / 2, Math.PI).toNonIndexed(); // 비늘: 반원 (곧은 앞쪽은 앞 비늘 밑, 둥근 뒤끝이 보임)
// normal 을 주면 조각 전체가 그 방향 빛을 받음 (몸에 붙은 비늘 · 눈두덩이 몸과 같은 명암 → 마름모 얼룩 없이 색만 보임)
function piece(parts, geom, matrix, fn, normal = null) {
  const g = geom.clone();
  if (g.attributes.uv) g.deleteAttribute('uv');
  g.applyMatrix4(matrix);
  if (normal) { const nm = g.attributes.normal; for (let i = 0; i < nm.count; i++) nm.setXYZ(i, normal.x, normal.y, normal.z); }
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(c, p.getX(i), p.getY(i), p.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  parts.push(g);
}
// 면이 n 쪽을 보고, 지역 x 가 along 쪽인 조각 자리
function basis(at, n, along, sx, sy, sz) {
  const x = along.clone().addScaledVector(n, -along.dot(n)).normalize(), y = new V().crossVectors(n, x);
  return new THREE.Matrix4().makeBasis(x.multiplyScalar(sx), y.multiplyScalar(sy), n.clone().multiplyScalar(sz)).setPosition(at);
}

// 비늘: 나무 잎처럼 줄줄이 엇갈려 덮음. 뒤쪽 끝이 살짝 들려 앞 비늘이 뒤 비늘을 덮고, 뿌리 어둡게 · 끝 밝게
function scales(s, colors, parts, lite = false) {
  const k = lite ? 1.45 : 1; // 가벼운 진열용: 비늘을 크고 적게
  const du = (s.bigScales ? 0.055 : 0.042) * k, around = Math.round((s.bigScales ? 15 : 19) / k), c0 = new THREE.Color(), back = new V(-1, 0, 0);
  let row = 0;
  for (let u = GILL_U - du * 0.6; u > 0.09; u -= du * 0.62, row++) {
    for (let j = 0; j < around; j++) {
      const a = ((j + (row % 2) * 0.5) / around) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      if (c < -0.86 || Math.abs(sn) < 0.12) continue; // 배 바닥 · 등줄기(지느러미 자리)는 비움
      const at = surface(s, u, c, sn), n = surfNormal(s, u, c, sn);
      const R = radius(u, s) * s.h / 2, arc = (2 * Math.PI * R * (1 + s.w) / 2) / around;
      const lift = back.clone().addScaledVector(n, 0.22).normalize(); // 뒤끝이 바깥으로 살짝
      const len = du * 0.95, wid = arc * 0.62;
      const m = basis(at.clone().addScaledVector(n, 0.0008), n, lift, len, wid, 1);
      bodyTint(s, colors, u, c, sn, c0);
      const base = c0.clone();
      // 잎처럼 뿌리(앞) 어둡게 → 둥근 끝(뒤) 밝게
      piece(parts, SCALE, m, (cc, x, y, z) => { const v = THREE.MathUtils.clamp(Math.hypot(x - at.x, y - at.y, z - at.z) / Math.max(len, wid), 0, 1); cc.copy(base).multiplyScalar(0.93 + 0.13 * v); }, n);
    }
  }
}

// ---------- 지느러미: 야자잎처럼 살 사이에 홈이 진 막 (앞뒤 두 장) ----------
//  base[i] → tip[i] 가 살 하나. 살 끝은 조금 진하게(줄기), 살 사이 가장자리는 홈(scallop)이 지고 밝게
function membrane(base, tips, colors, { scallop = 0.18, light = colors.fin } = {}) {
  const pos = [], col = [];
  const dark = colors.back, rayC = light.clone().lerp(colors.back, 0.18);
  const push = (p, c) => { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); };
  for (let i = 0; i < base.length - 1; i++) {
    const b0 = base[i], b1 = base[i + 1], t0 = tips[i], t1 = tips[i + 1];
    const mb = b0.clone().lerp(b1, 0.5), mt = t0.clone().lerp(t1, 0.5).lerp(mb, scallop);
    const midC = dark.clone().lerp(light, 0.95);
    for (const [p, c] of [[b0, dark], [t0, rayC], [mt, midC], [b0, dark], [mt, midC], [b1, dark], [b1, dark], [mt, midC], [t1, rayC]]) push(p, c);
  }
  const sides = [];
  for (const flip of [false, true]) {
    const P = pos.slice(), C = col.slice();
    if (flip) for (let i = 0; i < P.length; i += 9) for (let j = 0; j < 3; j++) { [P[i + 3 + j], P[i + 6 + j]] = [P[i + 6 + j], P[i + 3 + j]]; [C[i + 3 + j], C[i + 6 + j]] = [C[i + 6 + j], C[i + 3 + j]]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.computeVertexNormals();
    sides.push(g);
  }
  return mergeGeometries(sides);
}

// 등 · 뒷지느러미 하나: 몸 등줄기(sign 1) · 배줄기(sign -1) 의 u0 ~ u1 에 뿌리를 묻고 살을 세움
function edgeFin(s, colors, [u0, u1, height, kind], sign) {
  const n = kind === 'band' ? Math.max(6, Math.round((u1 - u0) * 70)) : kind === 'spiny' ? 11 : kind === 'sickle' ? 6 : kind === 'fin' ? 10 : 8;
  const sweep = { soft: 0.55, spiny: 0.3, sickle: 1.15, band: 0.35, fin: 0.45 }[kind];
  const base = [], tips = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), u = u1 - t * (u1 - u0);
    let hh;
    if (kind === 'spiny') hh = t < 0.62 ? 0.78 + 0.28 * Math.sin((t / 0.62) * Math.PI * 0.9) : 0.95 * Math.sin(Math.PI * (0.18 + 0.82 * (t - 0.62) / 0.38) * 0.95) + 0.08;
    else if (kind === 'sickle') hh = Math.pow(1 - t, 1.5) * 0.92 + 0.08;
    // fin: 상어 지느러미 — 앞은 곧게 솟아 둥근 꼭짓점, 뒤 가장자리는 오목하게 떨어지는 매끈한 삼각형
    else if (kind === 'fin') hh = t < 0.28 ? 0.6 + 0.4 * Math.sin((t / 0.28) * Math.PI / 2) : 0.06 + 0.94 * Math.pow(1 - (t - 0.28) / 0.72, 1.7);
    else if (kind === 'band') hh = 0.45 + 0.55 * Math.pow(Math.sin(Math.PI * t), 0.5);
    else hh = Math.pow(Math.sin(Math.PI * (0.12 + 0.8 * t)), 0.7);
    hh *= height * (i === 0 || i === n - 1 ? ((kind === 'sickle' || kind === 'fin') && i === 0 ? 1 : 0.25) : 1);
    const b = surface(s, u, sign, 0);
    b.y -= sign * Math.min(0.012, radius(u, s) * s.h * 0.15); // 뿌리는 몸 안으로
    base.push(b);
    tips.push(new V(b.x - sweep * hh, b.y + sign * hh, 0.004 * Math.sin(i * 1.7)));
  }
  return membrane(base, tips, colors, { scallop: kind === 'spiny' ? 0.42 : kind === 'band' ? 0.1 : kind === 'fin' ? 0 : 0.2 });
}

// 부채 (꼬리 · 가슴 · 배지느러미): 짧은 뿌리 선 위에서 살이 퍼짐. dir(k) 방향 · len(k) 길이, k = -1 ~ 1
function fan(colors, { n, baseFrom, baseTo, dir, len, scallop = 0.16 }) {
  const base = [], tips = [];
  for (let i = 0; i < n; i++) {
    const k = (i / (n - 1)) * 2 - 1, b = baseFrom.clone().lerp(baseTo, i / (n - 1));
    base.push(b);
    tips.push(b.clone().addScaledVector(dir(k), len(k)));
  }
  return membrane(base, tips, colors, { scallop });
}

function tailFin(s, colors) {
  const bh = radius(0, s) * s.h / 2 * 0.85, tl = s.tl, kind = s.tail;
  const A = kind === 'point' ? 0.45 : kind === 'shark' ? 0.85 : 0.95;
  const len = {
    fork: (k) => tl * (0.5 + 0.5 * Math.pow(Math.abs(k), 1.3)),
    crescent: (k) => tl * (0.3 + 0.85 * Math.pow(Math.abs(k), 2.2)),
    round: (k) => tl * (1 - 0.28 * k * k),
    square: (k) => tl * (0.9 + 0.12 * Math.abs(k)),
    point: (k) => tl * (1 - 0.55 * Math.abs(k)),
    shark: (k) => tl * (k > 0 ? 0.45 + 0.75 * Math.pow(k, 1.4) : 0.4 + 0.3 * Math.pow(-k, 1.4)),
    // hetero: 진짜 상어 꼬리 — 위 잎이 길게 뒤로 뻗고 아래 잎은 짧은 삼각형, 사이가 오목
    hetero: (k) => tl * (k > 0 ? 0.3 + 0.95 * Math.pow(k, 0.9) : 0.22 + 0.42 * Math.pow(-k, 1.3)),
  }[kind] || (() => tl);
  const tilt = kind === 'shark' ? 0.25 : kind === 'hetero' ? 0.32 : 0;
  return fan(colors, {
    n: kind === 'point' ? 6 : 11, baseFrom: new V(0.012, -bh, 0), baseTo: new V(0.012, bh, 0), scallop: kind === 'point' ? 0.05 : kind === 'hetero' ? 0 : 0.14,
    dir: (k) => new V(-Math.cos(k * A + tilt), Math.sin(k * A + tilt), 0), len,
  });
}

// ---------- 얼굴: 꽃 가운데처럼 납작한 조각 ----------
function face(s, colors, parts, eyes) {
  const pink = new THREE.Color('#ff8fa3');
  const at = (u, c, side) => { const sn = side * Math.sqrt(Math.max(0, 1 - c * c)); return { p: surface(s, u, c, sn), n: surfNormal(s, u, c, sn) }; };
  const solid = (col) => (c) => c.copy(col);
  // 눈 자리: 한쪽에 하나씩 (넙치는 한쪽 면에 둘 · 반대쪽은 없음)
  const es = s.eyeSide ?? 1;
  const spots = s.eye === 'flat' ? [[0.86, 0.42, es], [0.79, 0.12, es]] : s.eye === 'top' ? [[0.85, 0.72, 1], [0.85, 0.72, -1]] : [[0.86, 0.24, 1], [0.86, 0.24, -1]];
  for (const [u, c, side] of spots) {
    const { p, n } = at(u, c, side);
    // 눈 크기: 머리 높이에 맞추되 몸 두께를 넘지 않게 (얇은 넙치는 반대쪽으로 뚫고 나오지 않음)
    const half = radius(u, s) * s.h / 2, r = Math.min(THREE.MathUtils.clamp(half * 0.34 * (s.eyeScale || 1), 0.022, 0.05 * (s.eyeScale || 1)), half * s.w * 0.75);
    // 밝은 눈두덩 (몸에 반쯤 묻힌 렌즈 · 몸과 같은 명암)
    piece(parts, DISC, basis(p.clone().addScaledVector(n, 0.0012), n, new V(1, 0, 0), r * 1.32, r * 1.32, 1), solid(colors.base.clone().lerp(colors.belly, 0.28)), n);
    eyes.push({ p, n, r, side });
  }
  // 볼 (눈 아래 앞) · 입술
  if (s.eye !== 'flat') for (const side of [-1, 1]) {
    const { p, n } = at(0.9, -0.05, side), r = THREE.MathUtils.clamp(radius(0.9, s) * s.h * 0.16, 0.018, 0.045);
    piece(parts, DISC, basis(p.clone().addScaledVector(n, 0.0012), n, new V(1, 0, 0), r * 1.2, r * 0.72, 1), solid(colors.base.clone().lerp(pink, 0.45)), n);
  }
  if (s.lips) {
    const lip = colors.base.clone().lerp(pink, 0.3).multiplyScalar(0.92), m = s.mouth ?? 0.4;
    for (const [c, k] of [[-0.02, 1], [-0.32, 0.9]]) {
      const p = surface(s, 0.985, c, 0), n = new V(1, c * 0.4, 0).normalize();
      piece(parts, LENS, basis(p, n, new V(0, 0, 1), 0.035 * m, 0.012 * k, 0.012), solid(lip));
    }
  }
}

// 수염: 주둥이 아래에서 늘어지는 가는 관 (끝으로 갈수록 가늘게 · 마디 셋)
function whiskers(s, colors, parts) {
  const col = colors.back.clone().lerp(SHADE, 0.2);
  const pairs = s.whiskers >= 4 ? [[0.11, 0.15, -0.05], [0.09, 0.1, -0.1], [0.06, 0.06, -0.12], [0.05, 0.03, -0.14]]
    : s.whiskers === 2 ? [[0.12, 0.16, -0.06], [0.09, 0.08, -0.12]] : s.whiskers === 1 ? [[0.06, 0.05, -0.08]] : [];
  if (s.barbel) { // 턱 밑 한 가닥 (대구)
    let a = surface(s, 0.95, -0.95, 0);
    for (let k = 0; k < 3; k++) {
      const b = a.clone().add(new V(-0.012, -0.022, 0));
      const g = new THREE.CylinderGeometry(0.003 * (1 - (k + 1) * 0.25) + 0.001, 0.003 * (1 - k * 0.25), a.distanceTo(b), 5, 1, true).toNonIndexed();
      piece(parts, g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V(0, -1, 0), b.clone().sub(a).normalize()), new V(1, 1, 1)), (c) => c.copy(col));
      a = b;
    }
  }
  for (const [len, out, drop] of pairs) for (const side of [-1, 1]) {
    const o = surface(s, 0.985, -0.15, 0);
    let a = o.clone().add(new V(-0.005, 0, side * 0.01));
    for (let k = 0; k < 3; k++) {
      const b = a.clone().add(new V(-len * 0.33, drop * (0.5 + k * 0.4) * 0.33, side * out * 0.33));
      const g = new THREE.CylinderGeometry(0.0035 * (1 - (k + 1) * 0.28) + 0.0012, 0.0035 * (1 - k * 0.28), a.distanceTo(b), 5, 1, true).toNonIndexed();
      const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V(0, -1, 0), b.clone().sub(a).normalize()), new V(1, 1, 1));
      piece(parts, g, m, (c) => c.copy(col));
      a = b;
    }
  }
}

// 등급 S · S+ : 몸 둘레를 맴도는 반짝이
function sparkles(s) {
  const n = 14, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(Math.cos(a) * 0.62, Math.sin(a * 2) * (s.h * 0.5 + 0.1), Math.sin(a) * (s.h * s.w * 0.5 + 0.18));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color: '#fff1a0', size: 0.07, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const points = new THREE.Points(g, m);
  points.name = 'sparkle';
  return points;
}

const merged = (parts) => mergeGeometries(parts.map((g) => {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}));

/** 원점 = 입(줄이 걸린 곳). 몸은 그 아래로 머리를 위로 한 채 매달린다
 *  lite: 여러 마리를 한꺼번에 놓는 곳(수산시장 진열)용 — 몸통 해상도와 비늘 수를 줄임
 *   lite = 'pile': 수십 마리를 쌓아 두는 얼음 진열대용 — 비늘 없이 더 성기게 (한 마리 약 1천 삼각형) */
export function buildCaughtFish(fish, { lite = false, natural = !lite } = {}) {
  const creature = !!CREATURE_SPEC[fish?.shape];
  const shape = SPEC[fish?.shape] || creature ? fish.shape : 'stream';
  // 체형 위에 어종별 생김새를 덮어씀 (서버 어획은 speciesCode, 도감은 code)
  const s = { ...(creature ? CREATURE_SPEC[shape] : SPEC[shape]), ...(FISH_SPECIES[fish?.speciesCode ?? fish?.code] || {}) };
  s.patterns = [s.pattern, ...(s.extra || [])].filter((k) => k && k !== 'none');
  const art = fishArt(fish);
  const colors = {
    base: new THREE.Color(art.base), back: new THREE.Color(art.back), belly: new THREE.Color(art.belly), fin: new THREE.Color(art.fin),
    white: new THREE.Color('#ffffff'), speck: new THREE.Color('#8fd3ff'),
  };
  colors.dark = colors.back.clone().lerp(SHADE, 0.35);
  colors.pc = s.pc ? new THREE.Color(s.pc) : colors.dark.clone().lerp(SHADE, 0.3);
  // solidFins (상어): 지느러미를 몸 색 그대로 — 뿌리 짙고 끝 밝은 반투명 막처럼 보이지 않게
  if (s.solidFins) colors.fin = colors.base.clone().lerp(colors.back, 0.45);
  const pivot = new THREE.Group();
  const group = new THREE.Group();
  const bodyMat = toonMat({ vertexColors: true });
  const finMat = toonMat({ vertexColors: true });
  if (creature) return finishCreature(fish, shape, s, colors, pivot, group, { bodyMat, finMat, lite, natural });

  const body = new THREE.Mesh(bodyGeometry(s, colors, lite), bodyMat);
  body.name = 'body';
  group.add(body);

  // 비늘 · 얼굴 조각 (몸과 같은 재질)
  const skin = [], eyes = [];
  if (s.scales && lite !== 'pile') scales(s, colors, skin, lite);
  face(s, colors, skin, eyes);
  if (s.whiskers || s.barbel) whiskers(s, colors, skin);
  if (skin.length) {
    const m = new THREE.Mesh(merged(skin), bodyMat);
    m.name = 'skin';
    group.add(m);
  }

  // 등지느러미 · 배쪽 지느러미 (뒷지느러미 · 배지느러미 · 참치 토막지느러미)
  const top = s.dorsal.map((f) => edgeFin(s, colors, f, 1));
  const bottom = s.anal.map((f) => edgeFin(s, colors, f, -1));
  if (s.finlets) for (let i = 0; i < 4; i++) for (const sign of [-1, 1]) (sign > 0 ? top : bottom).push(edgeFin(s, colors, [0.08 + i * 0.045, 0.11 + i * 0.045, 0.025, 'sickle'], sign));
  if (s.pelvic) for (const side of [-1, 1]) {
    const b = surface(s, 0.6, -0.92, side * 0.39);
    bottom.push(fan(colors, { n: 5, baseFrom: b, baseTo: b.clone().add(new V(0.02, 0.003, 0)), dir: (k) => new V(-0.75, -0.6, side * 0.25).normalize().applyAxisAngle(new V(0, 0, 1), k * 0.18), len: (k) => s.pec * 0.6 * (1 - 0.25 * Math.abs(k)) }));
  }
  if (top.length) { const m = new THREE.Mesh(mergeGeometries(top), finMat); m.name = 'dorsal'; group.add(m); }
  const ventral = new THREE.Mesh(mergeGeometries(bottom), finMat);
  ventral.name = 'ventral';
  group.add(ventral);

  // 꼬리: 꼬리자루에서 살랑이도록 따로 돈다
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.5, (surface(s, 0, 1, 0).y + surface(s, 0, -1, 0).y) / 2, 0);
  const tail = new THREE.Mesh(tailFin(s, colors), finMat);
  tail.name = 'tail';
  tailPivot.add(tail);
  group.add(tailPivot);

  // 가슴지느러미 (양옆 아가미 뒤): 몸 겉면에서 뒤로 퍼지는 작은 부채
  // 날개 지느러미 (날치 · 성대): 살이 많고 넓게 퍼지는 큰 부채, 끝은 날개 색
  const wing = s.wing ? new THREE.Color(s.wing) : null;
  // pecShape 'fin': 상어 가슴지느러미 — 살 홈 없는 큰 삼각형, 아래 뒤로 비스듬히 뻗음
  const sharkPec = s.pecShape === 'fin';
  const pecGeo = sharkPec ? fan(colors, {
    n: 5, baseFrom: new V(0.03, -s.pec * 0.3, 0), baseTo: new V(-0.03, s.pec * 0.3, 0), scallop: 0,
    dir: (k) => new V(-Math.cos(-0.8 + k * 0.3), Math.sin(-0.8 + k * 0.3), 0), len: (k) => s.pec * (k < 0 ? 1 : 1 - 0.7 * k),
  }) : fan(wing ? { ...colors, fin: wing } : colors, {
    n: wing ? 12 : 7, baseFrom: new V(0, -s.pec * (wing ? 0.06 : 0.12), 0), baseTo: new V(0, s.pec * (wing ? 0.06 : 0.12), 0), scallop: wing ? 0.08 : 0.12,
    dir: (k) => new V(-Math.cos(k * (wing ? 0.75 : 0.55) - 0.2), Math.sin(k * (wing ? 0.75 : 0.55) - 0.2), 0), len: (k) => s.pec * (0.75 + 0.25 * Math.cos(k * 1.2)),
  });
  const pectorals = [];
  for (const side of [-1, 1]) {
    const at = surface(s, GILL_U - 0.035, -0.25, side * 0.97);
    const fin = new THREE.Mesh(pecGeo, finMat);
    fin.position.copy(at).addScaledVector(new V(0, 0, side), -0.004);
    fin.rotation.y = side * (sharkPec ? 0.65 : 0.5);
    fin.userData.side = side;
    fin.userData.open = sharkPec ? 0.65 : 0.5;
    fin.userData.flap = sharkPec ? 0.05 : 0.25; // 상어 가슴지느러미는 거의 안 움직임
    fin.name = 'pectoral';
    pectorals.push(fin);
    group.add(fin);
  }

  // 콩알 눈: 밝은 눈두덩에 반쯤 박힌 까만 알 + 반사광 하나
  const beadMat = toonMat({ color: '#1f2226' });
  const glintMat = basic({ color: '#ffffff' });
  const beadGeo = lite === 'pile' ? new THREE.SphereGeometry(1, 8, 6) : new THREE.SphereGeometry(1, 12, 9), glintGeo = new THREE.SphereGeometry(1, 6, 4);
  for (const e of eyes) {
    const eye = new THREE.Group();
    eye.name = 'eye';
    eye.position.copy(e.p).addScaledVector(e.n, -e.r * 0.36); // 콩알이 반쯤 묻힘
    eye.quaternion.setFromUnitVectors(new V(0, 0, 1), e.n);
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.scale.set(e.r * 0.88, e.r * 1.1, e.r * 0.62);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.scale.setScalar(e.r * 0.3);
    glint.position.set(e.r * 0.28 * e.side, e.r * 0.42, e.r * 0.42);
    glint.name = 'glint';
    eye.add(bead, glint);
    group.add(eye);
  }

  const sparkle = RARE.has(fish?.grade) ? sparkles(s) : null;
  if (sparkle) group.add(sparkle);

  const length = caughtFishLength(fish?.lengthCm);
  group.scale.setScalar(length);
  group.rotation.z = Math.PI / 2;
  group.position.y = -0.5 * length;
  pivot.add(group);
  if (natural) prepareFishArt(group, stylize);
  pivot.userData = { length, shape, inner: group, tail: tailPivot, pectorals, sparkle };
  return pivot;
}

// 갑각류 · 두족류: 몸 · 다리 · 팔은 caughtCreatureMesh.js, 매달기 · 크기 · 반짝이는 물고기와 같게
function finishCreature(fish, shape, s, colors, pivot, group, { bodyMat, finMat, lite, natural }) {
  const beadMat = toonMat({ color: '#1f2226' });
  const glintMat = basic({ color: '#ffffff' });
  const beadGeo = lite === 'pile' ? new THREE.SphereGeometry(1, 8, 6) : new THREE.SphereGeometry(1, 12, 9), glintGeo = new THREE.SphereGeometry(1, 6, 4);
  const { tail, wiggle } = buildCreatureParts(shape, s, colors, group, { bodyMat, finMat, beadMat, glintMat, beadGeo, glintGeo });
  const sparkle = RARE.has(fish?.grade) ? sparkles({ h: 0.34, w: 1.2 }) : null;
  if (sparkle) group.add(sparkle);
  const length = caughtFishLength(fish?.lengthCm);
  group.scale.setScalar(length);
  group.rotation.z = Math.PI / 2;
  group.position.y = -0.5 * length;
  pivot.add(group);
  if (natural) prepareFishArt(group, stylize);
  pivot.userData = { length, shape, creature: true, inner: group, tail, pectorals: [], wiggle, sparkle };
  return pivot;
}

/** 매달린 채 천천히 돌며 꼬리 · 가슴지느러미를 살랑살랑, 귀한 물고기는 반짝 (갑각류 · 두족류는 다리 · 팔이 꼼지락) */
export function animateCaughtFish(pivot, t) {
  const { inner, tail, pectorals, sparkle, wiggle } = pivot.userData || {};
  pivot.rotation.y = Math.sin(t * 1.1) * 0.6;
  pivot.rotation.z = Math.sin(t * 2.3) * 0.06;
  const sway = tail?.userData?.sway;
  if (sway) tail.rotation[sway.axis] = Math.sin(t * sway.speed) * sway.amp;
  else if (tail) tail.rotation.y = Math.sin(t * 5) * 0.3; // 살랑살랑 (파닥거림은 징그러워 보여 줄임)
  for (const w of wiggle || []) w.obj.rotation[w.axis] = Math.sin(t * w.speed + w.phase) * w.amp;
  if (inner) inner.rotation.x = Math.sin(t * 5 + 0.8) * 0.04; // 몸통도 꼬리를 따라 살짝
  for (const fin of pectorals || []) fin.rotation.y = fin.userData.side * ((fin.userData.open ?? 0.5) + Math.sin(t * 11) * (fin.userData.flap ?? 0.25));
  if (sparkle) {
    sparkle.rotation.x = t * 1.4;
    sparkle.material.opacity = 0.55 + Math.abs(Math.sin(t * 5)) * 0.45;
  }
}

export function disposeCaughtFish(pivot) {
  pivot?.removeFromParent();
  if (pivot?.userData) pivot.userData.disposed = true;
  const done = new Set();
  pivot?.traverse((obj) => {
    for (const item of [obj.geometry, obj.material]) if (item && !done.has(item)) { done.add(item); item.dispose(); }
  });
}
