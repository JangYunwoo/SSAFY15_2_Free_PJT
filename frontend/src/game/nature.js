import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, toonMat } from './toon.js';

// ============================================================
//  꽃 모양 (월드 꽃밭 · 인스턴싱용, 높이 단위는 월드 칸)
//   tulip: 위가 세 갈래로 갈라진 컵 모양 꽃송이 (흰색 정점색 → 인스턴스 색으로 물들임)
//   cosmos: 하얀 꽃잎 여덟 장 + 노란 가운데 (정점색 그대로)
//   stem: 줄기 + 길쭉한 잎 두 장 (초록)
//  모두 바닥(y = 0)에 서 있고, 꽃송이는 줄기 끝 FLOWER_TOP 높이에 붙음
// ============================================================
export const FLOWER_TOP = 0.22;

const colored = (g, fn) => {
  if (g.attributes.uv) g.deleteAttribute('uv');
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { fn(c, pos.getX(i), pos.getY(i), pos.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
};
const solid = (g, color, k = 1) => { const c0 = soft(color).multiplyScalar(k); return colored(g, (c) => c.copy(c0)); };

// lod: 멀리 있는 꽃 구역용 (world.update 가 거리로 바꿔 끼움) · 몇 픽셀이라 모양은 같고 둘레만 성기게
const CACHE = {};
export function flowerGeometries(lod = false) {
  const ck = lod ? 'lod' : 'near';
  if (CACHE[ck]) return CACHE[ck];
  const T = FLOWER_TOP;
  // 튤립: 아래가 둥글고 위가 살짝 오므라든 컵. 맨 위 테두리는 꽃잎 세 장처럼 물결치고, 안쪽은 오목하게 닫음
  const cup = new THREE.LatheGeometry([[0, 0], [0.05, 0.004], [0.085, 0.03], [0.096, 0.07], [0.088, 0.11], [0.07, 0.135], [0.04, 0.115], [0, 0.105]].map(([x, y]) => new THREE.Vector2(x, y)), lod ? 6 : 12);
  const p = cup.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 0.1) p.setY(i, y + 0.028 * Math.abs(Math.cos(Math.atan2(z, x) * 1.5)) * Math.min(1, Math.hypot(x, z) / 0.07)); // 꽃잎 끝
  }
  cup.computeVertexNormals();
  cup.translate(0, T - 0.01, 0);
  // 아래(줄기 쪽)는 조금 어둡고 위는 밝게
  const tulip = colored(cup, (c, x, y) => c.setScalar(0.82 + 0.22 * THREE.MathUtils.smoothstep(y, T, T + 0.12)));

  // 코스모스: 끝이 넓은 꽃잎 여덟 장을 살짝 위로 젖혀 펼침 + 가운데 노란 동그라미
  const parts = [];
  const petal = lod ? new THREE.SphereGeometry(1, 4, 2) : new THREE.SphereGeometry(1, 8, 4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = petal.clone().applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(Math.cos(a) * 0.075, T + 0.012, Math.sin(a) * 0.075),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0.22)),
      new THREE.Vector3(0.068, 0.012, 0.036)));
    parts.push(solid(g, '#ffffff', 0.97 + (i % 2) * 0.05));
  }
  parts.push(solid((lod ? new THREE.SphereGeometry(0.034, 6, 3) : new THREE.SphereGeometry(0.034, 10, 6)).scale(1, 0.55, 1).translate(0, T + 0.02, 0), '#ffc53d'));
  const cosmos = mergeGeometries(parts);

  // 줄기 + 바닥에서 비스듬히 뻗은 길쭉한 잎 두 장
  const stemParts = [solid(new THREE.CylinderGeometry(0.011, 0.014, T, lod ? 3 : 5, 1, lod).translate(0, T / 2, 0), '#4f9e45')];
  const blade = new THREE.ConeGeometry(0.032, 0.17, lod ? 3 : 5, 1, lod).translate(0, 0.085, 0).scale(1, 1, 0.35);
  for (const [a, tilt, k] of [[0.3, 0.42, 1], [0.3 + Math.PI, 0.5, 0.92]]) {
    stemParts.push(solid(blade.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, a, tilt, 'YXZ'))), '#5cad4c', k));
  }
  const stem = mergeGeometries(stemParts);
  return (CACHE[ck] = { tulip, cosmos, stem });
}

// ============================================================
//  가로등 (월드 길가 · 인스턴싱용). 원점 = 바닥 가운데, 팔은 x 축으로 뻗음
//   basic: 받침 → 가는 기둥 → 육각 유리 등 하나 + 뾰족한 지붕 (구리색)
//   rose:  짙은 철 기둥 + 팔 위에 등 셋 + 아래 가로대에 빨간 장미 넝쿨 화분 두 개
//   hall:  구리색 기둥 + 등 셋 + 아래 가로대에 붉은·금색 제비꼬리 깃발 두 개
//   garden: 하얀 정원 가로등 (중랑 장미공원) — 꽃잎 모양 받침 → 둥근 받침대 → 가는 기둥(마디 고리) → 꽃받침 → 육각 유리 등 + 뾰족 지붕
//  body 는 정점색 한 덩어리, glass 는 유리 부분만 (밤에 불빛 색으로 바뀜), lights 는 [x, y] 불빛 자리
// ============================================================
let LAMPS = null;
// 큰 깃발 가로등 (hallBig) 깃발 크기 · 팔 길이 (hall: 깃발 0.24 × 0.5 · 팔 0.42)
export const BIG_BANNER = Object.freeze({ w: 0.42, h: 0.85, tail: 0.16, depth: 0.04, arm: 0.55 });
// 큰 깃발 천 재질 (임시 단색 · 기존 깃발 붉은 톤): 무늬를 넣을 땐 map 에 텍스처만 넣으면 됨 (깃발마다 UV 0~1 · 위 왼쪽이 (0, 1))
export const LAMP_BANNER = { color: '#b8343a', map: null };
let BANNER_MAT = null;
export function lampBannerMaterial() {
  BANNER_MAT ||= toonMat({ color: LAMP_BANNER.color, map: LAMP_BANNER.map, side: THREE.DoubleSide });
  return BANNER_MAT;
}
// 깃발 천 두 장 (팔 양쪽 · 매단 높이 y): 두께 있는 천 · UV 는 깃발마다 0~1 로 다시 맞춤 (무늬 텍스처가 깃발 하나에 꽉 차게)
function bigBannerCloth(shape, y, arm) {
  const { w, h, depth } = BIG_BANNER, out = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + h) / h);
    out.push(g.translate(sx * arm * 0.62, y - 0.03, 0));
  }
  return mergeGeometries(out);
}
export function lampGeometries() {
  if (LAMPS) return LAMPS;
  const V = THREE.Vector3, Q = THREE.Quaternion;
  const at = (g, x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) => g.clone().applyMatrix4(new THREE.Matrix4().compose(new V(x, y, z), new Q().setFromEuler(new THREE.Euler(rx, 0, rz)), new V(sx, sy, sz)));
  const lathe = (pts, seg = 10) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const hex = (r0, r1, h) => new THREE.CylinderGeometry(r1, r0, h, 6);
  // 기둥 (높이 H): 둥근 받침 → 굵은 아랫부분 → 가는 기둥 → 위 장식 고리
  const post = (H, col, colDk) => {
    const out = [];
    out.push(solid(lathe([[0, 0], [0.13, 0], [0.13, 0.04], [0.1, 0.07], [0.08, 0.1], [0.08, 0.34], [0.065, 0.4], [0.05, 0.44], [0, 0.44]]), colDk));
    out.push(solid(new THREE.CylinderGeometry(0.035, 0.042, H - 0.44, 8).translate(0, 0.44 + (H - 0.44) / 2, 0), col));
    for (const y of [0.62, H - 0.12]) out.push(solid(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 8).translate(0, y, 0), colDk));
    return out;
  };
  // 등 하나 (바닥 가운데 y0): 받침 → 육각 유리(glass) → 뾰족한 지붕 + 꼭지
  const lantern = (x, y0, col, colDk, s = 1) => {
    const body = [
      solid(at(hex(0.05, 0.075, 0.05), x, y0 + 0.025 * s, 0, s), colDk),
      solid(at(hex(0.11, 0.075, 0.03), x, y0 + 0.06 * s, 0, s), col),
      solid(at(hex(0.12, 0.12, 0.025), x, y0 + 0.3 * s, 0, s), col),
      solid(at(new THREE.ConeGeometry(0.15, 0.12, 6), x, y0 + 0.37 * s, 0, s), colDk),
      solid(at(new THREE.ConeGeometry(0.025, 0.09, 6), x, y0 + 0.47 * s, 0, s), col),
    ];
    for (let i = 0; i < 6; i++) { // 유리 모서리 기둥
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      body.push(solid(at(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 4), x + Math.cos(a) * 0.098 * s, y0 + 0.18 * s, Math.sin(a) * 0.098 * s, s), colDk));
    }
    const glass = at(hex(0.08, 0.1, 0.2), x, y0 + 0.18 * s, 0, s);
    glass.deleteAttribute('uv');
    return { body, glass, light: [x, y0 + 0.18 * s] };
  };
  const build = (H, col, colDk, lamps, extra = []) => {
    const body = [...post(H, col, colDk), ...extra], glass = [], lights = [];
    for (const l of lamps) { body.push(...l.body); glass.push(l.glass); lights.push(l.light); }
    return { body: mergeGeometries(body), glass: mergeGeometries(glass), lights };
  };
  const COPPER = '#a0603e', COPPER_DK = '#7a4630', IRON = '#3b3a40', IRON_DK = '#2a292e';
  // 등 셋짜리: 가운데 기둥 위 + 팔 양 끝 + 아래 가로대(장식 끝) — 장식은 kind 별
  const triple = (col, colDk, hang, arm = 0.42) => {
    const H = 2.3;
    const extra = [
      solid(new THREE.CylinderGeometry(0.022, 0.022, arm * 2, 6).rotateZ(Math.PI / 2).translate(0, H - 0.22, 0), col),          // 위 팔
      solid(new THREE.CylinderGeometry(0.016, 0.016, arm * 2 + 0.24, 6).rotateZ(Math.PI / 2).translate(0, H - 0.5, 0), colDk),  // 아래 가로대
    ];
    for (const sx of [-1, 1]) extra.push(solid(at(new THREE.ConeGeometry(0.035, 0.09, 4), sx * (arm + 0.16), H - 0.5, 0, 1, 1, 1, 0, -sx * Math.PI / 2), colDk)); // 가로대 끝 화살 장식
    extra.push(...hang(H - 0.5, arm));
    return build(H, col, colDk, [lantern(0, H, col, colDk), lantern(-arm, H - 0.2, col, colDk, 0.85), lantern(arm, H - 0.2, col, colDk, 0.85)], extra);
  };
  // 빨간 장미 넝쿨: 가로대에 매단 납작한 화분 + 아래로 늘어진 꽃·잎 줄기
  const roses = (y, arm) => {
    const out = [], ball = new THREE.SphereGeometry(1, 8, 6);
    for (const sx of [-1, 1]) {
      const cx = sx * arm * 0.62;
      out.push(solid(new THREE.BoxGeometry(0.34, 0.035, 0.06).translate(cx, y - 0.08, 0), IRON_DK));
      for (const ox of [-0.13, 0.13]) out.push(solid(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 3).translate(cx + ox, y - 0.04, 0), IRON_DK));
      for (let i = 0; i < 6; i++) {
        const x = cx - 0.14 + i * 0.056, len = 3 + ((i * 7) % 3);
        for (let j = 0; j < len; j++) {
          const yy = y - 0.12 - j * 0.07, leafy = (i + j) % 3 === 2;
          out.push(solid(at(ball, x + ((j % 2) - 0.5) * 0.012, yy, 0.005, leafy ? 0.022 : 0.03, leafy ? 0.03 : 0.028, 0.025), leafy ? '#4f9a3e' : ['#d92b3a', '#ef4352', '#c41f30'][(i + j) % 3]));
        }
      }
    }
    return out;
  };
  // 깃발: 가로대에 매단 붉은 천 + 금색 테두리 무늬, 아래는 제비꼬리
  const banners = (y, arm) => {
    const out = [];
    for (const sx of [-1, 1]) {
      const cx = sx * arm * 0.62, w = 0.24, h = 0.5;
      const sh = new THREE.Shape();
      sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, -h); sh.lineTo(0, -h + 0.1); sh.lineTo(-w / 2, -h); sh.closePath();
      const flag = new THREE.ShapeGeometry(sh);
      const inner = new THREE.Shape();
      inner.moveTo(-w / 2 + 0.035, -0.035); inner.lineTo(w / 2 - 0.035, -0.035); inner.lineTo(w / 2 - 0.035, -h + 0.06); inner.lineTo(0, -h + 0.15); inner.lineTo(-w / 2 + 0.035, -h + 0.06); inner.closePath();
      // 앞면 + 뒤집은 뒷면 (한 면 도형이라 양쪽에서 보이게)
      for (const back of [false, true]) {
        const m = new THREE.Matrix4().makeRotationY(back ? Math.PI : 0), z = back ? -0.004 : 0.004;
        out.push(solid(flag.clone().applyMatrix4(m).translate(cx, y - 0.03, z), '#e1b24a'));
        out.push(solid(new THREE.ShapeGeometry(inner).applyMatrix4(m).translate(cx, y - 0.03, z * 2), '#b8343a'));
      }
      out.push(solid(new THREE.CylinderGeometry(0.008, 0.008, w + 0.04, 4).rotateZ(Math.PI / 2).translate(cx, y - 0.03, 0), COPPER_DK));
    }
    return out;
  };
  // 큰 깃발 (hallBig · 광화문광장 다리 앞): 깃발 천은 몸통과 따로 (bigBannerCloth → world 가 lampBannerMaterial 로 그림) · 여기선 금색 테두리 · 매단 막대만
  //  깃발 하나 BIG_BANNER.w × h · 두께 depth (hall 깃발 0.24 × 0.5 의 약 1.75배 · 두께 있는 천)
  const bigBannerShape = (inset = 0) => {
    const { w, h, tail } = BIG_BANNER, sh = new THREE.Shape(), a = w / 2 - inset;
    sh.moveTo(-a, -inset); sh.lineTo(a, -inset); sh.lineTo(a, -h + inset); sh.lineTo(0, -h + tail + inset * 1.6); sh.lineTo(-a, -h + inset); sh.closePath();
    return sh;
  };
  const bigBannerFrame = (y, arm) => {
    const out = [], { w, depth } = BIG_BANNER;
    for (const sx of [-1, 1]) {
      const cx = sx * arm * 0.62;
      for (const z of [-depth / 2 + 0.008, depth / 2 - 0.008]) { // 금색 테두리 (천보다 조금 크게 · 천 두께 안쪽 판 → 천 둘레로 테두리만 보임)
        const g = new THREE.ShapeGeometry(bigBannerShape()); if (z < 0) g.rotateY(Math.PI);
        out.push(solid(g.translate(cx, y - 0.03, z), '#e1b24a'));
      }
      out.push(solid(new THREE.BoxGeometry(w, 0.05, depth + 0.01).translate(cx, y - 0.045, 0), '#e1b24a')); // 위 테두리 두께
      out.push(solid(new THREE.CylinderGeometry(0.014, 0.014, w + 0.08, 6).rotateZ(Math.PI / 2).translate(cx, y - 0.03, 0), COPPER_DK));               // 매단 막대
      for (const ex of [-1, 1]) out.push(solid(new THREE.SphereGeometry(0.022, 6, 4).translate(cx + ex * (w / 2 + 0.04), y - 0.03, 0), '#e1b24a'));  // 막대 끝 금 장식
    }
    return out;
  };
  // 하얀 정원 가로등: 기둥을 따로 만들고 등은 같은 육각 등을 하얗게 조금 크게
  const garden = () => {
    const WH = '#f4f0e7', WH_DK = '#d8d1c3', H = 2.0, body = [];
    const foot = lathe([[0, 0], [0.24, 0], [0.24, 0.03], [0.2, 0.05], [0, 0.05]], 36), fp = foot.attributes.position;
    for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), z = fp.getZ(i), k = 1 + 0.16 * Math.cos(6 * Math.atan2(z, x)); fp.setX(i, x * k); fp.setZ(i, z * k); } // 꽃잎 여섯 장
    foot.computeVertexNormals();
    body.push(solid(foot, WH_DK));
    body.push(solid(lathe([[0, 0.05], [0.13, 0.05], [0.13, 0.09], [0.1, 0.12], [0.085, 0.2], [0.075, 0.42], [0.09, 0.47], [0.09, 0.51], [0.06, 0.56], [0, 0.56]], 16), WH));
    body.push(solid(new THREE.CylinderGeometry(0.036, 0.042, H - 0.86, 12).translate(0, 0.56 + (H - 0.86) / 2, 0), WH));
    for (const y of [0.95, 1.4]) body.push(solid(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12).translate(0, y, 0), WH_DK)); // 마디 고리
    body.push(solid(lathe([[0, H - 0.3], [0.045, H - 0.3], [0.06, H - 0.24], [0.11, H - 0.13], [0.12, H - 0.1], [0, H - 0.1]], 16), WH)); // 꽃받침
    const l = lantern(0, H - 0.1, WH, WH_DK, 1.15);
    return { body: mergeGeometries([...body, ...l.body]), glass: mergeGeometries([l.glass]), lights: [l.light] };
  };
  LAMPS = {
    basic: build(2.3, COPPER, COPPER_DK, [lantern(0, 2.3, COPPER, COPPER_DK)]),
    black: build(2.3, IRON, IRON_DK, [lantern(0, 2.3, IRON, IRON_DK)]), // 검은 등 하나 (시청 현관 양옆 꽃밭 가운데 · basic 과 같은 높이)
    garden: garden(),
    rose: triple(IRON, IRON_DK, roses),
    hall: triple(COPPER, COPPER_DK, banners),
    // 시청 가로등(hall)과 같은 모양 · 깃발만 크고 두꺼운 변형 (광화문광장 다리 앞 · hall 은 그대로) · banner: 깃발 천 (따로 그림)
    hallBig: { ...triple(COPPER, COPPER_DK, bigBannerFrame, BIG_BANNER.arm), banner: bigBannerCloth(bigBannerShape(0.035), 2.3 - 0.5, BIG_BANNER.arm) },
  };
  return LAMPS;
}

// ============================================================
//  장미 송이 (반지름 약 1, 바닥 y = 0): 안쪽으로 갈수록 작고 높은 꽃잎 컵 4겹
//   컵마다 테두리를 꽃잎 다섯 장처럼 물결치게 하고 겹마다 돌려서 엇갈림 → 겹겹이 말린 장미
//   한 가지 색으로 쓰는 모양 (Merger.add 로 색을 입힘)
// ============================================================
// 한 면 도형에 뒤집은 뒷면을 붙여 양쪽에서 보이게 (삼각형 순서·법선을 뒤집은 복사본)
function twoSided(g) {
  g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals();
  const back = g.clone(), p = back.attributes.position, n = back.attributes.normal;
  for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) {
    const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
    a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, x, y, z);
  }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return mergeGeometries([g, back]);
}
let ROSE = null;
export function roseGeometry() {
  if (ROSE) return ROSE;
  const parts = [];
  [[1.0, 0.55, 0], [0.78, 0.68, 0.6], [0.56, 0.78, 1.2], [0.34, 0.86, 1.9]].forEach(([r, h, rot]) => {
    const cup = new THREE.LatheGeometry([[r * 0.25, 0], [r * 0.7, h * 0.25], [r * 0.95, h * 0.6], [r, h * 0.85], [r * 0.9, h]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
    const p = cup.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x) + rot, k = y / h;
      const wave = 1 + 0.12 * k * Math.cos(a * 5);                     // 꽃잎 다섯 장
      p.setXYZ(i, x * wave, y + 0.08 * k * k * Math.cos(a * 5) * r, z * wave); // 꽃잎 끝은 살짝 들림
    }
    cup.deleteAttribute('uv');
    parts.push(twoSided(cup));
  });
  const bud = new THREE.SphereGeometry(0.16, 10, 8).translate(0, 0.72, 0).toNonIndexed(); bud.deleteAttribute('uv'); // 가운데 봉오리
  parts.push(bud);
  return (ROSE = mergeGeometries(parts));
}
// 장미 잎 (꼭지 (0, 0) → 끝 (0, -1), 폭 ±0.5): 톱니가 살짝 있는 둥근 잎
let ROSE_LEAF = null;
export function roseLeafGeometry() {
  if (ROSE_LEAF) return ROSE_LEAF;
  const pts = [[0.22, -0.08], [0.4, -0.22], [0.36, -0.32], [0.48, -0.45], [0.42, -0.58], [0.4, -0.66], [0.26, -0.82], [0, -1]];
  const sh = new THREE.Shape(); sh.moveTo(0, 0);
  for (const [x, y] of pts) sh.lineTo(x, y);
  for (let i = pts.length - 2; i >= 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
  sh.lineTo(0, 0);
  const g = new THREE.ShapeGeometry(sh); g.deleteAttribute('uv');
  return (ROSE_LEAF = twoSided(g));
}
