// 논현 가구 모형 [거실 소품] 6종: 양 무드등 · 리드 디퓨저 · 압화 액자 · 원목 랜턴 · 티 트레이 세트 · 케이크 상자 더미
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 가운데에 작게 (kit.js)
//  올려놓기(tabletop) 소품은 받침 없이 y = 0 에서 시작 (탁자 위면 게임이 탁자 높이만큼 올림) · 케이크 상자만 바닥 가구
import { THREE, box, sphere, cylinder, toonMat, glass, glowMat, halo } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 두 점 사이 막대 (리드 막대 · 줄기 · 주둥이) · r2 = 시작 쪽 굵기
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r2, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 반원 고리 (감은 눈 ◡ · 손잡이): 앞(+z)을 보는 면 · rotZ 로 방향
function arc(r, t, color, x, y, z, parent, rotZ = Math.PI, len = Math.PI) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 14, len), typeof color === 'string' ? toonMat(color) : color);
  m.position.set(x, y, z); m.rotation.z = rotZ; parent.add(m); return m;
}
// 곡선 관 (소용돌이 무늬 · 글씨 낙서)
function tube(pts, r, color, parent, seg = 40) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, 5, false), toonMat(color));
  parent.add(m); return m;
}
// 납작한 꽃잎 · 잎 (판에 눌린 모양): 중심 (x, y) · 길이 방향 각 a · z 위치
function flat(rx, ry, color, x, y, z, a, parent, sz = 0.004) {
  const m = sphere(1, color, x, y, z, parent); m.scale.set(rx, ry, sz); m.rotation.z = a; return m;
}

export const LIVING_SMALL_MODELS = {
  // ③ 양 무드등: 둥근 흰 양 얼굴 (지름 ≈0.28) · 크림빛 얼굴판에 감은 눈 ◡◡ · 작은 입 ω · 양옆 처진 분홍 귀 · 정수리 털 몽실 · 짧은 발 둘 · 은은한 빛 · 높이 ≈0.32
  sheep_mood_lamp: (g, item) => {
    const [BODY, EAR, LINE, LIGHT] = item.colors, R = 0.14, CY = 0.165;
    // 발 (몸 아래 짧게)
    for (const s of [-1, 1]) sphere(0.026, glowMat(BODY, 0.1), s * 0.052, 0.022, 0.03, g, 1, 0.85, 1);
    // 몸: 살짝 납작한 공 · 정수리 털 세 송이
    const body = glowMat(BODY, 0.12);
    sphere(R, body, 0, CY, 0, g, 1.02, 0.97, 0.96);
    for (const [x, y, z, r] of [[-0.035, 0.288, 0.0, 0.034], [0.03, 0.292, -0.01, 0.032], [0, 0.296, 0.035, 0.03]]) sphere(r, body, x, y, z, g, 1, 0.8, 1);
    // 얼굴판: 크림빛 둥근 판 (앞)
    const FY = CY - 0.02, FZ = 0.112;
    sphere(1, glowMat(mix(LIGHT, '#f2d8b8', 0.25), 0.3), 0, FY, FZ, g).scale.set(0.078, 0.07, 0.03);
    // 감은 눈 ◡ ◡ · 입 ω (얼굴판 위)
    const lm = toonMat(LINE);
    for (const s of [-1, 1]) arc(0.017, 0.0042, lm, s * 0.032, FY + 0.02, FZ + 0.029, g);
    for (const s of [-1, 1]) arc(0.0095, 0.0036, lm, s * 0.0095, FY - 0.022, FZ + 0.03, g);
    // 볼 (옅은 분홍)
    for (const s of [-1, 1]) sphere(0.014, glowMat(mix(EAR, BODY, 0.35), 0.2), s * 0.058, FY - 0.016, FZ + 0.012, g, 1, 0.7, 0.35);
    // 귀: 양옆 위에서 밖 · 아래로 처짐
    for (const s of [-1, 1]) {
      const e = sphere(0.05, glowMat(EAR, 0.22), s * 0.14, CY + 0.035, 0.02, g, 0.55, 1, 0.7);
      e.rotation.z = s * 0.75; e.rotation.y = s * 0.3;
    }
    // 빛 번짐: 몸 뒤에 둬 가장자리만 은은하게
    halo(0.3, LIGHT, 0, CY, -0.1, g, 0.35);
  },

  // ④ 리드 디퓨저: 둥근 네모 반투명 유리병 (0.11 폭 · 높이 0.13) · 안에 호박빛 향액 · 나무 막대 여섯이 부채처럼 · 막대 끝 ≈0.33
  reed_diffuser: (g, item) => {
    const [GL, STICK] = item.colors;
    // 속 (유리보다 먼저): 향액 · 막대
    box(0.092, 0.05, 0.092, toonMat({ color: '#c49a62', transparent: true, opacity: 0.75 }), 0, 0.031, 0, g);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4, rr = 0.045 + rnd(i, 1) * 0.03, h = 0.28 + rnd(i, 2) * 0.05;
      bar([Math.cos(a) * 0.006, 0.02, Math.sin(a) * 0.006], [Math.cos(a) * rr, h, Math.sin(a) * rr * 0.6], 0.0035, STICK, g, 6);
    }
    // 유리: 몸 · 어깨 · 목 · 입 테 (조금 진하게)
    const gm = glass(GL, 0.36);
    box(0.11, 0.1, 0.11, gm, 0, 0.05, 0, g);
    cylinder(0.03, 0.05, 0.022, gm, 0, 0.11, 0, g, 20);
    cylinder(0.02, 0.02, 0.026, gm, 0, 0.134, 0, g, 16);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.005, 6, 20), glass(GL, 0.6));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.147; g.add(rim);
  },

  // ⑤ 압화 액자: 스스로 서는 나무 액자 (0.3 × 0.36) · 살짝 뒤로 기욺 + 뒤 받침다리 · 미색 바탕에 눌린 꽃 (주황 송이 · 노란 데이지 둘 · 초록 잎) · 앞 얇은 유리
  pressed_flower_frame: (g, item) => {
    const [FRAME, BACK, F1, F2, F3] = item.colors, W = 0.3, H = 0.36, D = 0.03, BW = 0.036;
    const fr = new THREE.Group(); fr.rotation.x = -0.14; fr.position.set(0, 0.003, 0.03); g.add(fr);
    // 테: 위 · 아래 · 양옆 · 뒤판 (바탕)
    box(W, BW, D, FRAME, 0, BW / 2, 0, fr); box(W, BW, D, FRAME, 0, H - BW / 2, 0, fr);
    for (const s of [-1, 1]) box(BW, H - BW * 2 + 0.004, D, FRAME, s * (W / 2 - BW / 2), H / 2, 0, fr);
    box(W - BW * 2 + 0.01, H - BW * 2 + 0.01, 0.012, BACK, 0, H / 2, -0.004, fr);
    // 받침다리: 뒤 가운데에서 바닥으로
    bar([0, H * 0.55, -0.016], [0, 0.02, -0.13], 0.009, hex(FRAME, -25), fr, 8);
    // 눌린 꽃 (바탕 앞 z ≈0.004): 줄기 묶음 → 잎 → 주황 송이 → 데이지
    const Z = 0.005, STEM = mix(F3, '#7a6a48', 0.4);
    for (const [a, b] of [[[0.035, 0.065], [-0.045, 0.19]], [[0.04, 0.065], [0.015, 0.225]], [[0.045, 0.065], [0.065, 0.165]], [[0.042, 0.065], [0.06, 0.28]], [[0.038, 0.065], [-0.06, 0.27]]]) {
      bar([a[0], a[1], Z], [b[0], b[1], Z], 0.0028, STEM, fr, 5);
    }
    flat(0.012, 0.045, F3, -0.07, 0.27, Z + 0.001, 0.55, fr);
    flat(0.011, 0.04, F3, 0.07, 0.282, Z + 0.001, -0.25, fr);
    flat(0.01, 0.034, F3, -0.03, 0.12, Z + 0.001, 1.0, fr);
    flat(0.009, 0.03, hex(F3, -20), 0.085, 0.215, Z + 0.001, -0.7, fr);
    flat(0.008, 0.028, hex(F3, 15), -0.088, 0.21, Z + 0.001, 0.25, fr);
    // 주황 송이: 작은 둥근 꽃잎 뭉치
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.006 + Math.sqrt(i / 9) * 0.026;
      sphere(0.012, i % 3 ? F1 : hex(F1, -22), -0.045 + Math.cos(a) * r, 0.19 + Math.sin(a) * r * 0.9, Z + 0.002, fr, 1, 1, 0.3);
    }
    // 노란 데이지 둘 (꽃잎 일곱 · 짙은 가운데)
    for (const [x, y, s] of [[0.015, 0.228, 1], [0.065, 0.165, 0.85]]) {
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        flat(0.008 * s, 0.017 * s, F2, x + Math.cos(a) * 0.017 * s, y + Math.sin(a) * 0.017 * s, Z + 0.002, a - Math.PI / 2, fr);
      }
      sphere(0.008 * s, hex(F2, -70), x, y, Z + 0.004, fr, 1, 1, 0.5);
    }
    // 작은 주황 꽃봉오리
    for (const [x, y] of [[-0.075, 0.13], [0.09, 0.115], [-0.02, 0.29]]) sphere(0.007, F1, x, y, Z + 0.002, fr, 1, 1, 0.4);
    // 앞 유리 (아주 옅게)
    const gp = new THREE.Mesh(new THREE.PlaneGeometry(W - BW * 2 + 0.004, H - BW * 2 + 0.004), glass('#ffffff', 0.14));
    gp.position.set(0, H / 2, 0.011); fr.add(gp);
  },

  // ⑧ 원목 랜턴: 네모 원목 틀 (0.2 폭) · 네 기둥 · 반투명 유리 · 안에 크림색 초 + 은은한 불꽃 · 위 판 · 낮은 네모 지붕 · 둥근 고리 · 높이 ≈0.355
  wood_lantern: (g, item) => {
    const [WOOD, GL, LIGHT] = item.colors, B = 0.025, T = 0.22;
    // 받침판
    box(0.2, B, 0.2, WOOD, 0, B / 2, 0, g);
    // 초 · 심지 · 불꽃 (유리보다 먼저)
    cylinder(0.036, 0.036, 0.075, glowMat('#fbf2e2', 0.35), 0, B + 0.0375, 0, g, 20);
    cylinder(0.002, 0.002, 0.012, '#5a4a3a', 0, B + 0.081, 0, g, 5);
    sphere(0.015, glowMat(LIGHT, 0.95), 0, B + 0.1, 0, g, 1, 1.75, 1);
    sphere(0.008, glowMat('#fff8e8', 1), 0, B + 0.096, 0.004, g, 1, 1.4, 1);
    // 유리 (한 덩이 · 네 면이 비침)
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.168, T - B, 0.168), glass(GL, 0.28));
    gl.position.y = B + (T - B) / 2; g.add(gl);
    // 네 기둥 · 위 판
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.024, T - B, 0.024, WOOD, sx * 0.087, B + (T - B) / 2, sz * 0.087, g);
    box(0.21, 0.026, 0.21, hex(WOOD, 8), 0, T + 0.013, 0, g);
    // 지붕 (네모뿔) · 꼭지 · 고리
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.128, 0.042, 4), toonMat(hex(WOOD, -12)));
    roof.rotation.y = Math.PI / 4; roof.position.y = T + 0.026 + 0.021; g.add(roof);
    cylinder(0.016, 0.02, 0.016, WOOD, 0, T + 0.072, 0, g, 12);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0075, 8, 24), toonMat(hex(WOOD, -20)));
    ring.position.y = T + 0.08 + 0.027; g.add(ring);
    // 빛 번짐 (불꽃 둘레 · 은은하게)
    halo(0.22, LIGHT, 0, B + 0.09, 0.02, g, 0.35);
    halo(0.07, '#fff6dc', 0, B + 0.1, 0.03, g, 0.35);
  },

  // ⑪ 티 트레이 세트: 금빛 네모 쟁반 (0.42 × 0.28) · 뒤오른쪽 흰 티포트 (분홍 뚜껑 · 분홍 소용돌이) · 앞왼쪽 커피잔 둘 · 높이 ≈0.29
  tea_tray_set: (g, item) => {
    const [TRAY, POT, LID, CUP, COFFEE] = item.colors, TW = 0.42, TD = 0.28, F = 0.014;
    // 쟁반: 바닥 · 앞뒤 낮은 테 · 양끝 조금 높은 손잡이 테
    box(TW, F, TD, TRAY, 0, F / 2, 0, g);
    for (const s of [-1, 1]) box(TW - 0.02, 0.036, 0.016, hex(TRAY, -10), 0, 0.018, s * (TD / 2 - 0.008), g);
    for (const s of [-1, 1]) box(0.018, 0.05, TD, hex(TRAY, -18), s * (TW / 2 - 0.009), 0.025, 0, g);
    // 티포트: 굽 · 몸 · 뚜껑 테 · 볼록 뚜껑 · 꼭지
    const PX = 0.075, PZ = -0.03, R = 0.09, SY = 1.12, PY = F + R * SY;
    cylinder(0.05, 0.046, 0.012, hex(POT, -12), PX, F + 0.006, PZ, g, 20);
    sphere(R, POT, PX, PY, PZ, g, 1, SY, 1);
    cylinder(0.056, 0.06, 0.014, LID, PX, F + R * SY * 1.9, PZ, g, 24);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toonMat(LID));
    dome.scale.y = 0.72; dome.position.set(PX, F + R * SY * 1.9 + 0.006, PZ); g.add(dome);
    sphere(0.022, LID, PX, F + R * SY * 1.9 + 0.058, PZ, g);
    // 주둥이 (왼쪽 위로) · 손잡이 (오른쪽 ◖)
    bar([PX - 0.06, PY - 0.03, PZ], [PX - 0.145, PY + 0.06, PZ], 0.009, POT, g, 10, 0.02);
    sphere(0.011, POT, PX - 0.146, PY + 0.061, PZ, g, 1, 0.6, 1);
    arc(0.045, 0.011, POT, PX + 0.08, PY + 0.005, PZ, g, -Math.PI / 2);
    // 소용돌이 무늬: 몸 앞면에 붙인 분홍 나선
    const pts = [];
    for (let i = 0; i <= 50; i++) {
      const t = i / 50, a = t * Math.PI * 4.6, r = 0.003 + t * 0.03, dx = Math.cos(a) * r, dy = Math.sin(a) * r * 0.9 - 0.012;
      const dz = Math.sqrt(Math.max(0, 1 - (dx / R) ** 2 - (dy / (R * SY)) ** 2)) * R + 0.003;
      pts.push([PX + dx, PY + dy, PZ + dz]);
    }
    tube(pts, 0.0045, LID, g, 80);
    // 커피잔 둘: 열린 잔 · 바닥 · 커피 · 입 테 · 손잡이 (오른쪽)
    for (const [x, z] of [[-0.12, -0.01], [-0.035, 0.075]]) {
      const H = 0.065, cy = F + H / 2;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, H, 22, 1, true), dbl(CUP));
      cup.position.set(x, cy, z); g.add(cup);
      cylinder(0.03, 0.03, 0.006, CUP, x, F + 0.003, z, g, 20);
      cylinder(0.033, 0.033, 0.004, COFFEE, x, F + H - 0.012, z, g, 20);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.004, 6, 24), toonMat(CUP));
      rim.rotation.x = Math.PI / 2; rim.position.set(x, F + H, z); g.add(rim);
      arc(0.017, 0.006, CUP, x + 0.036, cy + 0.004, z, g, -Math.PI / 2);
    }
  },

  // ⑫ 케이크 상자 더미 (바닥): 뚜껑 덮은 빨간 상자 (0.46 × 0.34 · 높이 0.17) 위에 살짝 돌린 분홍 케이크 상자 (손잡이 판) · 분홍 상자 앞 손글씨 라벨 · 높이 ≈0.37
  cake_box_stack: (g, item) => {
    const [RED, PINK, LABEL] = item.colors, INK = '#8a5a5a';
    // 빨간 상자: 몸 · 조금 큰 뚜껑
    box(0.44, 0.13, 0.32, RED, 0, 0.065, 0, g);
    box(0.46, 0.05, 0.34, hex(RED, -18), 0, 0.145, 0, g);
    // 분홍 케이크 상자 (살짝 돌림)
    const pk = new THREE.Group(); pk.position.set(-0.015, 0.17, 0.005); pk.rotation.y = 0.16; g.add(pk);
    box(0.3, 0.14, 0.22, PINK, 0, 0.07, 0, pk);
    box(0.302, 0.006, 0.222, hex(PINK, -18), 0, 0.118, 0, pk);
    // 위 손잡이 판 (구멍 뚫린 둥근 판)
    const sh = new THREE.Shape(), w = 0.16, h = 0.06, r = 0.018;
    sh.moveTo(-w / 2 + r, 0); sh.lineTo(w / 2 - r, 0); sh.quadraticCurveTo(w / 2, 0, w / 2, r); sh.lineTo(w / 2, h - r); sh.quadraticCurveTo(w / 2, h, w / 2 - r, h);
    sh.lineTo(-w / 2 + r, h); sh.quadraticCurveTo(-w / 2, h, -w / 2, h - r); sh.lineTo(-w / 2, r); sh.quadraticCurveTo(-w / 2, 0, -w / 2 + r, 0);
    const hole = new THREE.Path(); hole.absellipse(0, 0.036, 0.04, 0.01, 0, Math.PI * 2, false); sh.holes.push(hole);
    const tg = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 });
    tg.translate(0, 0, -0.004);
    const tab = new THREE.Mesh(tg, toonMat(hex(PINK, 8))); tab.position.y = 0.138; pk.add(tab);
    // 라벨 · 낙서 두 줄 (읽히는 글씨 없음)
    box(0.15, 0.06, 0.006, LABEL, 0, 0.066, 0.111, pk);
    const wave = (x0, x1, y, amp, n) => Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return [x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI * 5) * amp + (rnd(i, 3) - 0.5) * amp * 0.6, 0.1155]; });
    tube(wave(-0.055, 0.045, 0.074, 0.006, 12), 0.0024, INK, pk, 40);
    tube(wave(-0.045, 0.01, 0.054, 0.004, 8), 0.0022, INK, pk, 24);
  },
};
