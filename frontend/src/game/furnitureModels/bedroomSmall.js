// 논현 가구점 4차 [침실 소품] 모형 5종: 라탄 원형 사이드 테이블 (윗면 0.55) · 그린 버튼 스툴 (앉는 자리 · 윗면 0.40) · 벽등 (벽)
//  깅엄 방석 탑 (방석 셋 · 윗면 0.38) · 깅엄 방석 (하나 · 윗면 0.15) — 두 방석은 같은 ginghamCushion 으로
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 (kit.js)
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat, glowMat, halo } from './kit.js';

// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
const UP = new THREE.Vector3(0, 1, 0);
// 두 점 사이 막대 (A 굵기 ra · B 굵기 rb)
function bar(A, B, ra, rb, color, parent, seg = 10) {
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), d = b.clone().sub(a);
  const m = cylinder(rb, ra, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 고리 (눕힘: 바닥과 나란히) · 호 arc
function ring(R, r, color, x, y, z, parent, arc = Math.PI * 2, seg = 40) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, r, 8, seg, arc), typeof color === 'string' ? toonMat(color) : color);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); parent.add(m); return m;
}
// 통통한 둥근 상자 (가운데 · 크기 · 모서리 반지름)
function puff(w, h, d, r, color, x, y, z, parent) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), typeof color === 'string' ? toonMat(color) : color);
  m.position.set(x, y, z); parent.add(m); return m;
}
// 캔버스 무늬 (브라우저에서만 · 아니면 null) · 되풀이 (rx × ry)
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t;
}

// ---------- ⑤ 라탄 원형 사이드 테이블 ----------
//  짠 무늬 둥근 상판 (지름 0.82 · 윗면 0.55) · 감은 테 · 짠 둘레 띠 · 살짝 벌어진 다리 넷 (감은 마디) · 다리 사이 둥근 버팀 · 아래 둥근 선반 (윗면 0.15)
// 바구니 짜임 (가로 세 가닥 · 세로 세 가닥 칸이 번갈아)
function weaveTex(RT, SH, WV, rx, ry) {
  return canvasTex(128, 128, (g) => {
    g.fillStyle = hex(SH, -18); g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const hor = (i + j) % 2 === 0, x0 = i * 32, y0 = j * 32;
      for (let k = 0; k < 3; k++) {
        const o = 2 + k * 10, col = k === 1 ? RT : WV;
        const gr = hor ? g.createLinearGradient(0, y0 + o, 0, y0 + o + 8) : g.createLinearGradient(x0 + o, 0, x0 + o + 8, 0);
        gr.addColorStop(0, hex(col, 22)); gr.addColorStop(0.5, col); gr.addColorStop(1, hex(col, -24));
        g.fillStyle = gr;
        if (hor) g.fillRect(x0 + 1, y0 + o, 30, 8); else g.fillRect(x0 + o, y0 + 1, 8, 30);
      }
    }
  }, rx, ry);
}
function rattanRoundSideTable(g, item) {
  const [RT, SH, WV] = item?.colors ?? ['#d8c49a', '#b8a276', '#c4ae82'];
  const top = weaveTex(RT, SH, WV, 3.2, 3.2), side = weaveTex(RT, SH, WV, 14, 0.6), low = weaveTex(RT, SH, WV, 2.4, 2.4);
  const wm = (t, c) => (t ? toonMat({ map: t }) : toonMat(c));
  // 상판: 원판 (윗면 0.55 · 위 뚜껑에 짠 무늬) · 감은 테 (윗끝 0.55) · 테 아래 짙은 줄
  const TY = 0.55, R = 0.38;
  cylinder(R, R, 0.04, RT, 0, TY - 0.02, 0, g, 40).material = [toonMat(SH), wm(top, RT), toonMat(SH)];
  ring(R, 0.03, RT, 0, TY - 0.03, 0, g, Math.PI * 2, 48);
  ring(R - 0.012, 0.016, SH, 0, TY - 0.062, 0, g, Math.PI * 2, 48);
  // 둘레 띠: 짠 무늬 (안쪽도 보이게 양면) · 아래 테
  const ap = cylinder(R - 0.025, R - 0.035, 0.085, RT, 0, TY - 0.11, 0, g, 40);
  ap.geometry = new THREE.CylinderGeometry(R - 0.025, R - 0.035, 0.085, 40, 1, true);
  ap.material = side ? toonMat({ map: side, side: THREE.DoubleSide }) : toonMat({ color: WV, side: THREE.DoubleSide });
  ring(R - 0.035, 0.02, RT, 0, TY - 0.155, 0, g, Math.PI * 2, 48);
  // 다리 넷 (위 반지름 0.27 → 바닥 0.31) · 감은 마디 둘 · 둥근 발
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const T = [c * 0.27, TY - 0.06, s * 0.27], B = [c * 0.31, 0.02, s * 0.31];
    bar(T, B, 0.03, 0.026, RT, g, 12);
    for (const k of [0.18, 0.62]) {
      const p = T.map((v, j) => v + (B[j] - v) * k);
      ring(0.033, 0.009, SH, p[0], p[1], p[2], g, Math.PI * 2, 16);
    }
    sphere(0.032, SH, B[0], 0.022, B[2], g, 1, 0.7, 1);
  }
  // 다리 사이 둥근 버팀 (∩ 모양 · 선반 바로 위 0.17 에서 0.35 까지)
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, rr = 0.205;
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 6, 20, Math.PI), toonMat(WV));
    m.position.set(Math.cos(a) * rr, 0.17, Math.sin(a) * rr); m.scale.y = 0.95; m.rotation.y = -a + Math.PI / 2; g.add(m);
  }
  // 아래 둥근 선반 (윗면 0.15 · 짠 무늬) · 테
  cylinder(0.3, 0.3, 0.03, RT, 0, 0.135, 0, g, 36).material = [toonMat(SH), wm(low, RT), toonMat(SH)];
  ring(0.3, 0.02, RT, 0, 0.135, 0, g, Math.PI * 2, 40);
}

// ---------- ⑥ 그린 버튼 스툴 ----------
//  1차 ⑭ 화이트 버튼 벤치와 같은 단추 누빔 (오목 자국 + 단추) · 네모 세이지 쿠션 (윗면 0.40) · 단추 넷 · 연한 나무 틀 · 네 다리 · H 버팀
function greenButtonStool(g, item) {
  const [CU, SH, BT, LG] = item?.colors ?? ['#a8b898', '#8a9a7a', '#7a8a6a', '#e6d2b0'];
  const LS = hex(LG, -26);
  // 쿠션 (0.6 × 0.56 · 0.27~0.40) · 아래 음영 띠 (이음선) · 나무 틀
  puff(0.6, 0.13, 0.56, 0.05, CU, 0, 0.335, 0, g);
  puff(0.58, 0.03, 0.54, 0.012, SH, 0, 0.272, 0, g);
  puff(0.56, 0.07, 0.52, 0.02, LG, 0, 0.225, 0, g);
  // 다리 넷 (아래로 살짝 가늘어짐) · H 버팀 (양옆 앞뒤로 · 가운데 좌우로)
  for (const x of [-0.24, 0.24]) for (const z of [-0.21, 0.21]) bar([x, 0.2, z], [x * 1.04, 0, z * 1.04], 0.032, 0.025, LG, g, 12);
  for (const x of [-0.245, 0.245]) bar([x, 0.08, -0.21], [x, 0.08, 0.21], 0.016, 0.016, LS, g, 8);
  bar([-0.245, 0.08, 0], [0.245, 0.08, 0], 0.016, 0.016, LS, g, 8);
  // 단추 넷: 오목 자국 (음영 원) + 단추 · 단추 사이 볼록한 곳은 살짝 밝게
  for (const x of [-0.14, 0.14]) for (const z of [-0.13, 0.13]) {
    sphere(0.055, SH, x, 0.397, z, g, 1, 0.11, 1);
    sphere(0.021, BT, x, 0.398, z, g, 1, 0.42, 1);
  }
}

// ---------- ⑦ 벽등 ----------
//  벽에 붙은 둥근 황동 판 (뒤 z = -0.5 납작) · 앞 · 오른쪽으로 나와 위로 휘었다 고개 숙인 황동 팔 · 끝에 아래로 벌어진 주름 튤립 크림 갓 (≈1.97~2.14)
//  갓은 은은히 빛남 (안쪽 · 전구 더 밝게) + 둘레 빛 번짐
function wallSconceFrill(g, item) {
  const [BR, BS, SD, LT] = item?.colors ?? ['#b8934a', '#8e7034', '#f4ece2', '#fff0d8'];
  const zb = -0.5, PY = 1.98;
  // 벽 판: 둥근 판 · 테 · 가운데 받침
  cylinder(0.085, 0.09, 0.02, BS, 0, PY, zb + 0.01, g, 32).rotation.x = Math.PI / 2;
  const pr = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.01, 8, 32), toonMat(BR)); pr.position.set(0, PY, zb + 0.022); g.add(pr);
  cylinder(0.072, 0.072, 0.012, BR, 0, PY, zb + 0.024, g, 32).rotation.x = Math.PI / 2;
  cylinder(0.03, 0.036, 0.05, BR, 0, PY, zb + 0.05, g, 16).rotation.x = Math.PI / 2;
  sphere(0.026, BS, 0, PY, zb + 0.078, g);
  // 팔: 판에서 앞 · 오른쪽으로 나와 위로 휘고 끝이 아래로 숙음 (갓 꼭지 위) — 앞에서 봐도 판 · 팔 · 갓이 나란히 보이게
  const SX = 0.24, SZ = -0.17, STOP = 2.16;
  const path = new THREE.CatmullRomCurve3([
    [0, PY, zb + 0.07], [0.05, PY + 0.002, -0.37], [0.11, PY + 0.035, -0.31], [0.155, PY + 0.12, -0.27], [0.19, PY + 0.21, -0.23],
    [0.225, 2.225, -0.2], [0.24, 2.205, -0.178], [SX, STOP + 0.02, SZ],
  ].map((p) => new THREE.Vector3(...p)));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 48, 0.014, 8, false), toonMat(BR)));
  sphere(0.02, BR, 0.19, PY + 0.21, -0.23, g); // 팔 마디
  // 갓 꼭지 (황동 컵) · 끝 구슬
  cylinder(0.032, 0.04, 0.035, BR, SX, STOP - 0.005, SZ, g, 16);
  sphere(0.016, BS, SX, STOP + 0.018, SZ, g);
  // 주름 튤립 갓: 위 좁고 아래로 벌어짐 · 아래 끝 9 주름이 들쭉날쭉 (안쪽 · 바깥 두 겹)
  const H = 0.17, prof = [[0.132, -H], [0.13, -0.155], [0.123, -0.13], [0.11, -0.1], [0.092, -0.068], [0.07, -0.038], [0.048, -0.014], [0.032, 0]];
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 54), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), t = -y / H, a = Math.atan2(z, x), w = Math.sin(a * 9);
    const k = 1 + 0.085 * t * t * w;
    pos.setXYZ(i, x * k, y + 0.016 * t * t * t * w, z * k);
  }
  geo.computeVertexNormals();
  const SY = STOP - 0.02;
  const outer = new THREE.Mesh(geo, toonMat({ color: SD, emissive: SD, emissiveIntensity: 0.14, side: THREE.DoubleSide }));
  outer.position.set(SX, SY, SZ); g.add(outer);
  const inner = new THREE.Mesh(geo, toonMat({ color: LT, emissive: LT, emissiveIntensity: 0.5, side: THREE.DoubleSide }));
  inner.position.set(SX, SY - 0.004, SZ); inner.scale.set(0.95, 0.97, 0.95); g.add(inner);
  // 전구 (갓 안 · 아래에서 살짝 보임)
  sphere(0.03, glowMat(LT, 0.8), SX, SY - 0.1, SZ, g, 1, 1.2, 1);
  // 빛 번짐: 갓 둘레 · 갓 아래
  halo(0.28, LT, SX, SY - 0.09, SZ + 0.05, g, 0.2);
  halo(0.14, '#ffffff', SX, SY - 0.15, SZ + 0.06, g, 0.1);
}

// ---------- ⑬ 깅엄 방석 탑 · ⑲ 깅엄 방석 ----------
//  네모 방석 (0.6 · 통통한 둥근 가장자리 · 모서리는 살짝 눌림) · 베이지 깅엄 체크 · 가운데 이음선 · 네 모서리 술
// 깅엄: 밝은 칸 · 줄 하나 지나는 칸 (중간) · 두 줄 겹친 칸 (짙음) — 2 × 2 칸 한 장
function ginghamTex(G, L, rep) {
  return canvasTex(64, 64, (g) => {
    const mid = mix(G, L, 0.5);
    g.fillStyle = L; g.fillRect(0, 0, 64, 64);
    g.fillStyle = mid; g.fillRect(0, 0, 32, 64); g.fillRect(32, 0, 32, 64);
    g.fillStyle = L; g.fillRect(32, 32, 32, 32);
    g.fillStyle = G; g.fillRect(0, 0, 32, 32);
    // 칸 경계 살짝 짙게 (짠 천 느낌)
    g.fillStyle = 'rgba(0,0,0,0.04)'; for (let i = 0; i < 64; i += 4) g.fillRect(i, 0, 1, 64);
  }, rep, rep);
}
// 방석 몸: 초타원체 (가로 a · 반높이 b) · 위아래는 거의 납작 · 모서리 눌림 · 위에서 내려 비춘 uv
const sp = (t, e) => Math.sign(t) * Math.abs(t) ** e;
function cushionGeo(a, b, e1 = 0.42, e2 = 0.16, pinch = 0.38) {
  const NU = 48, NV = 18, P = [], UV = [], I = [];
  for (let j = 0; j <= NV; j++) {
    const eta = -Math.PI / 2 + (Math.PI * j) / NV, ce = Math.cos(eta), se = Math.sin(eta);
    for (let i = 0; i <= NU; i++) {
      const om = -Math.PI + (2 * Math.PI * i) / NU;
      const x = a * sp(ce, e1) * sp(Math.cos(om), e2), z = a * sp(ce, e1) * sp(Math.sin(om), e2);
      const nx = x / a, nz = z / a, y = b * sp(se, e1) * (1 - pinch * (nx * nz) ** 2);
      P.push(x, y, z); UV.push(x / (2 * a) + 0.5, 0.5 - z / (2 * a));
    }
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const p = j * (NU + 1) + i, q = p + NU + 1;
    I.push(p, q, p + 1, p + 1, q, q + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I);
  const m = mergeVertices(geo); m.computeVertexNormals(); return m;
}
// 방석 하나: (x, z) · 가운데 높이 cy · 반높이 b · 돌림 ry · 윗면 = cy + b
export function ginghamCushion(g, cols, x, cy, z, b, ry = 0, tex = null) {
  const [G, L, SH] = cols, a = 0.3;
  const c = new THREE.Group(); c.position.set(x, cy, z); c.rotation.y = ry; g.add(c);
  c.add(new THREE.Mesh(cushionGeo(a, b), tex ? toonMat({ map: tex }) : toonMat(G)));
  // 가운데 이음선 (둘레 굵은 줄)
  const pts = []; for (let i = 0; i < 48; i++) { const om = (i / 48) * Math.PI * 2; pts.push(new THREE.Vector3(a * 1.004 * sp(Math.cos(om), 0.16), 0, a * 1.004 * sp(Math.sin(om), 0.16))); }
  c.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.011, 6, true), toonMat(SH)));
  // 네 모서리 술: 매듭 · 아래로 퍼진 술
  const k = a * sp(Math.SQRT1_2, 0.16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    sphere(0.017, SH, sx * (k + 0.012), 0, sz * (k + 0.012), c);
    const t = cylinder(0.006, 0.02, 0.05, mix(G, SH, 0.4), sx * (k + 0.026), -0.026, sz * (k + 0.026), c, 8);
    t.rotation.set(sz * 0.45, 0, -sx * 0.45);
  }
  return c;
}

export const BEDROOM_SMALL_MODELS = {
  rattan_round_side_table: rattanRoundSideTable,
  green_button_stool: greenButtonStool,
  wall_sconce_frill: wallSconceFrill,

  // ⑬ 깅엄 방석 탑: 방석 셋 (반높이 0.063 · 가운데 0.065 · 0.19 · 0.317) · 엇갈리게 살짝 돌림 · 맨 윗면 0.38
  gingham_cushion_stack: (g, item) => {
    const cols = item?.colors ?? ['#c8bca4', '#f2ece0', '#a89c84'], tex = ginghamTex(cols[0], cols[1], 3);
    ginghamCushion(g, cols, 0, 0.065, 0, 0.065, 0.05, tex);
    ginghamCushion(g, cols, 0.02, 0.19, -0.01, 0.063, -0.13, tex);
    ginghamCushion(g, cols, -0.012, 0.317, 0.012, 0.063, 0.1, tex);
  },
  // ⑲ 깅엄 방석: 같은 방석 하나 (반높이 0.075 · 윗면 0.15)
  gingham_cushion: (g, item) => {
    const cols = item?.colors ?? ['#c8bca4', '#f2ece0', '#a89c84'];
    ginghamCushion(g, cols, 0, 0.075, 0, 0.075, 0.06, ginghamTex(cols[0], cols[1], 3));
  },
};
