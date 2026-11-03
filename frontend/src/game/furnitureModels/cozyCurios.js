// 논현 가구 모형 [아늑한 방 소품] 8종: 클래식 알람시계 · 데이지 미니 화병 · 화이트 새 오브제 · 미니 나무 오브제 · 펼친 그림책 · 커피잔 · 백합 화병 · 잉크와 편지지
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 가운데에 작게 (kit.js)
//  모두 올려놓기(tabletop) 소품: 받침 없이 y = 0 에서 시작 (탁자 위면 게임이 탁자 높이만큼 올림) · 글자 · 숫자 없음 (눈금 · 줄로)
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

// 두 점 사이 막대 (줄기 · 다리 · 펜) · r2 = 시작 쪽 굵기
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r2, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 반원 고리 (손잡이): 앞(+z)을 보는 면 · rotZ 로 방향
function arc(r, t, color, x, y, z, parent, rotZ = Math.PI, len = Math.PI) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 14, len), typeof color === 'string' ? toonMat(color) : color);
  m.position.set(x, y, z); m.rotation.z = rotZ; parent.add(m); return m;
}
// 납작한 꽃잎 · 잎 (판에 눌린 모양): 중심 (x, y) · 길이 방향 각 a · z 위치
function flat(rx, ry, color, x, y, z, a, parent, sz = 0.003) {
  const m = sphere(1, color, x, y, z, parent); m.scale.set(rx, ry, sz); m.rotation.z = a; return m;
}
// 방향 dir 을 위(+y)로 삼는 무리 (꽃송이 · 잎 붙이기)
function aim(parent, pos, dir) {
  const q = new THREE.Group(); q.position.copy(V(pos)); q.quaternion.setFromUnitVectors(UP, V(dir).normalize()); parent.add(q); return q;
}

export const COZY_CURIO_MODELS = {
  // ⑧ 클래식 알람시계: 흰 둥근 몸 (지름 0.2 · 두께 0.075) · 은빛 테 · 위 양쪽 은빛 종 둘 + 가운데 작은 망치 · 짧은 다리 둘 · 앞 시계판 (눈금 열둘 · 바늘 둘) · 높이 ≈0.3
  classic_alarm_clock: (g, item) => {
    const [BODY, BELL, INK] = item.colors, R = 0.1, D = 0.075, CY = 0.145;
    // 다리: 몸 아래 양옆으로 벌어짐 · 둥근 발
    for (const s of [-1, 1]) {
      bar([s * 0.05, CY - 0.07, 0], [s * 0.07, 0.012, 0.004], 0.008, BELL, g, 8);
      sphere(0.014, BELL, s * 0.072, 0.011, 0.004, g, 1, 0.75, 1);
    }
    // 몸: 옆으로 누운 원기둥 · 앞뒤 은빛 테
    const body = cylinder(R, R, D, BODY, 0, CY, 0, g, 32); body.rotation.x = Math.PI / 2;
    for (const z of [-D / 2, D / 2]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.003, 0.009, 8, 36), toonMat(BELL));
      rim.position.set(0, CY, z); g.add(rim);
    }
    // 시계판 (테 안 · 조금 밝게) · 눈금 열둘 · 바늘 (10시 10분쯤) · 가운데 꼭지
    const FZ = D / 2 + 0.002, face = cylinder(R - 0.012, R - 0.012, 0.004, mix(BODY, '#ffffff', 0.5), 0, CY, FZ, g, 32);
    face.rotation.x = Math.PI / 2;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, big = k % 3 === 0, L = big ? 0.02 : 0.011, rr = R - 0.03 + (big ? 0 : 0.004);
      const t = box(big ? 0.006 : 0.004, L, 0.003, INK, Math.sin(a) * rr, CY + Math.cos(a) * rr, FZ + 0.003, g);
      t.rotation.z = -a;
    }
    const hand = (len, w, a) => { const h = box(w, len, 0.003, INK, Math.sin(a) * len / 2, CY + Math.cos(a) * len / 2, FZ + 0.005, g); h.rotation.z = -a; };
    hand(0.045, 0.008, -Math.PI / 3); hand(0.064, 0.006, Math.PI / 3);
    cylinder(0.008, 0.008, 0.006, BELL, 0, CY, FZ + 0.007, g, 12).rotation.x = Math.PI / 2;
    // 종 둘: 위 양쪽에서 비스듬히 · 반구 + 꼭지
    for (const s of [-1, 1]) {
      const a = s * 0.68, bx = Math.sin(a) * (R + 0.012), by = CY + Math.cos(a) * (R + 0.012);
      const bp = new THREE.Group(); bp.position.set(bx, by, 0); bp.rotation.z = -a; g.add(bp);
      bp.add(new THREE.Mesh(new THREE.SphereGeometry(0.048, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toonMat(BELL)));
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.004, 6, 24), toonMat(hex(BELL, -22)));
      lip.rotation.x = Math.PI / 2; bp.add(lip);
      sphere(0.009, hex(BELL, -10), 0, 0.05, 0, bp);
    }
    // 망치: 가운데 위 짧은 막대 + 작은 머리 (종 사이)
    bar([0, CY + R, 0], [0, CY + R + 0.05, 0], 0.005, BELL, g, 6);
    box(0.034, 0.014, 0.016, hex(BELL, -14), 0, CY + R + 0.052, 0, g);
  },

  // ⑨ 데이지 미니 화병: 투명 유리 꽃병 (둥근 몸 지름 0.1 · 가는 목) · 물 조금 · 초록 줄기 + 잎 하나 · 흰 데이지 한 송이 (노란 가운데 · 살짝 앞을 봄) · 높이 ≈0.3
  daisy_mini_vase: (g, item) => {
    const [PET, MID, STEM, GL] = item.colors;
    // 속 (유리보다 먼저): 물 · 줄기
    sphere(0.042, toonMat({ color: '#d8e8e2', transparent: true, opacity: 0.55 }), 0, 0.04, 0, g, 1, 0.75, 1);
    bar([0, 0.012, 0], [0.006, 0.15, 0], 0.0045, STEM, g, 6);
    bar([0.006, 0.15, 0], [0.012, 0.255, 0.012], 0.0045, STEM, g, 6);
    // 잎 (목 위로 나온 줄기에)
    const lf = aim(g, [0.009, 0.19, 0.004], [0.8, 0.9, 0.2]);
    sphere(1, STEM, 0, 0.026, 0, lf).scale.set(0.011, 0.028, 0.004);
    // 꽃: 앞 위를 보는 판 · 꽃잎 열둘 · 노란 가운데
    const fl = aim(g, [0.012, 0.262, 0.014], [0, 0.75, 0.66]);
    const pm = toonMat(PET);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, p = sphere(1, pm, Math.cos(a) * 0.026, 0, Math.sin(a) * 0.026, fl);
      p.scale.set(0.026, 0.004, 0.009); p.rotation.y = -a;
    }
    sphere(0.014, MID, 0, 0.004, 0, fl, 1, 0.55, 1);
    // 유리: 둥근 몸 · 목 · 입 테
    const gm = glass(GL, 0.38);
    sphere(0.05, gm, 0, 0.048, 0, g, 1, 0.95, 1);
    cylinder(0.016, 0.022, 0.07, gm, 0, 0.12, 0, g, 16);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 18), glass(GL, 0.6));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.156; g.add(rim);
  },

  // ⑩ 화이트 새 오브제: 앉은 흰 도자기 새 (왼쪽을 봄 · 길이 ≈0.32) · 둥근 몸 · 머리 · 짧은 부리 · 위로 들린 꼬리 · 양옆 날개 (음영색) · 까만 점 눈 · 높이 ≈0.18
  white_bird_figurine: (g, item) => {
    const [BODY, SHADE, EYE] = item.colors;
    // 몸 (앞뒤로 긴 달걀 · 바닥에 닿음)
    sphere(0.075, BODY, 0.01, 0.07, 0, g, 1.45, 0.92, 0.95);
    // 머리 · 부리
    sphere(0.052, BODY, -0.085, 0.125, 0, g);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.032, 10), toonMat(SHADE));
    beak.rotation.z = Math.PI / 2; beak.position.set(-0.148, 0.12, 0); g.add(beak);
    // 꼬리: 뒤로 납작하게 위로 들림
    const tail = sphere(1, BODY, 0.13, 0.1, 0, g); tail.scale.set(0.055, 0.016, 0.034); tail.rotation.z = 0.5;
    // 날개 (양옆 · 음영색 · 뒤로 갈수록 위로)
    for (const s of [-1, 1]) {
      const w = sphere(1, SHADE, 0.035, 0.085, s * 0.058, g); w.scale.set(0.072, 0.036, 0.018); w.rotation.z = 0.3; w.rotation.y = s * 0.15;
    }
    // 눈 (양옆 까만 점)
    for (const s of [-1, 1]) sphere(0.0085, EYE, -0.108, 0.135, s * 0.04, g);
  },

  // ⑪ 미니 나무 오브제: 원목 고깔 나무 둘 (큰 것 0.28 · 작은 것 0.2) · 둥근 받침 · 짧은 줄기 · 고깔 몸 · 옅은 결 띠
  mini_wood_trees: (g, item) => {
    const [WOOD, SHADE] = item.colors;
    const tree = (x, z, H, R) => {
      cylinder(R * 0.78, R * 0.85, 0.016, SHADE, x, 0.008, z, g, 20);
      cylinder(R * 0.18, R * 0.2, 0.04, SHADE, x, 0.036, z, g, 10);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(R, H - 0.05, 24), toonMat(WOOD));
      cone.position.set(x, 0.05 + (H - 0.05) / 2, z); g.add(cone);
      // 결 띠 (고깔 둘레 얇은 고리 둘)
      for (const t of [0.28, 0.58]) {
        const rr = R * (1 - t) + 0.001, ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.0025, 4, 24), toonMat(hex(SHADE, 6)));
        ring.rotation.x = Math.PI / 2; ring.position.set(x, 0.05 + (H - 0.05) * t, z); g.add(ring);
      }
    };
    tree(-0.055, -0.01, 0.28, 0.058);
    tree(0.065, 0.025, 0.2, 0.048);
  },

  // ⑫ 펼친 그림책: 세이지 표지 (0.46 × 0.31) 위 양쪽 종이 묶음 (가운데로 살짝 기욺) · 왼쪽 꽃 그림 · 오른쪽 새 그림 · 회색 글줄 · 높이 ≈0.045
  open_picture_book: (g, item) => {
    const [PAPER, ILL1, ILL2, TXT, COVER] = item.colors, W = 0.46, D = 0.31, PW = 0.218, PD = 0.29;
    box(W, 0.01, D, COVER, 0, 0.005, 0, g);
    // 한쪽 면: 가운데(책등)에서 바깥으로 살짝 올라가는 종이 묶음 · 위에 그림 · 글줄
    const page = (s) => {
      const pg = new THREE.Group(); pg.position.set(0, 0.01, 0); pg.rotation.z = s * 0.07; g.add(pg);
      box(PW, 0.022, PD, PAPER, s * (PW / 2 + 0.002), 0.011, 0, pg);
      // 종이 옆면 결 (바깥 · 앞에서 보이는 얇은 줄)
      box(PW - 0.01, 0.003, 0.004, hex(PAPER, -26), s * (PW / 2 + 0.002), 0.011, PD / 2 + 0.001, pg);
      const top = new THREE.Group(); top.position.set(s * (PW / 2 + 0.002), 0.0225, 0); pg.add(top);
      top.rotation.x = -Math.PI / 2;   // 위면 그림판: x 오른쪽 · y 뒤쪽 (앞에서 보면 위로)
      return top;
    };
    const L = page(-1), R = page(1), Z = 0.0012;
    // 글줄 (회색 얇은 막대) · 아래쪽 몇 줄
    const lines = (p, ys, x0, x1) => ys.forEach((y, i) => box((x1 - x0) * (i % 3 === 2 ? 0.6 : 1), 0.006, 0.0015, TXT, (x0 + x1) / 2 - (i % 3 === 2 ? (x1 - x0) * 0.2 : 0), y, Z, p));
    lines(L, [-0.105, -0.085, -0.065], -0.085, 0.085);
    lines(R, [0.11, 0.09, -0.085, -0.105], -0.085, 0.085);
    // 왼쪽 꽃 그림: 줄기 · 잎 둘 · 꽃잎 다섯 (분홍빛) · 가운데
    box(0.004, 0.11, 0.0015, ILL1, 0.005, -0.005, Z, L);
    flat(0.01, 0.024, ILL1, -0.018, -0.02, Z, 0.8, L, 0.0015);
    flat(0.01, 0.022, ILL1, 0.026, 0.0, Z, -0.8, L, 0.0015);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + 0.3; flat(0.012, 0.02, ILL2, 0.005 + Math.cos(a) * 0.022, 0.07 + Math.sin(a) * 0.022, Z + 0.0005, a - Math.PI / 2, L, 0.0015); }
    sphere(0.009, hex(ILL2, -30), 0.005, 0.07, Z + 0.001, L, 1, 1, 0.2);
    // 오른쪽 새 그림: 몸 · 머리 · 날개 · 꼬리 · 가지
    box(0.13, 0.004, 0.0015, hex(ILL1, -20), 0, -0.035, Z, R).rotation.z = 0.1;
    flat(0.042, 0.026, ILL1, 0.004, 0.0, Z + 0.0005, 0.15, R, 0.0015);
    sphere(0.018, ILL1, -0.036, 0.022, Z + 0.0008, R, 1, 1, 0.08);
    flat(0.026, 0.012, hex(ILL1, -22), 0.012, 0.006, Z + 0.001, 0.4, R, 0.0015);
    flat(0.02, 0.008, ILL1, 0.05, 0.018, Z + 0.0005, 0.6, R, 0.0015);
    flat(0.007, 0.004, ILL2, -0.057, 0.02, Z + 0.001, 0, R, 0.0015);
    flat(0.012, 0.012, ILL2, -0.045, -0.06, Z + 0.0005, 0, R, 0.0015);
    flat(0.012, 0.012, ILL2, 0.06, 0.06, Z + 0.0005, 0, R, 0.0015);
  },

  // ⑭ 커피잔: 흰 받침 접시 (지름 0.17) · 흰 잔 (입 지름 0.1 · 높이 0.085) · 짙은 커피 · 오른쪽 둥근 손잡이 · 높이 ≈0.11
  coffee_cup: (g, item) => {
    const [CUP, COF] = item.colors, F = 0.014, H = 0.09;
    // 받침 접시: 낮은 굽 · 넓은 판 · 테 · 잔 자리 홈
    cylinder(0.05, 0.048, 0.006, hex(CUP, -12), 0, 0.003, 0, g, 24);
    cylinder(0.085, 0.06, F - 0.006, CUP, 0, 0.006 + (F - 0.006) / 2, 0, g, 32);
    const sr = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.004, 6, 32), toonMat(CUP));
    sr.rotation.x = Math.PI / 2; sr.position.y = F; g.add(sr);
    // 잔: 열린 몸 · 바닥 · 커피 · 입 테 · 손잡이 (오른쪽)
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, H, 28, 1, true), dbl(CUP));
    cup.position.y = F + H / 2; g.add(cup);
    cylinder(0.034, 0.034, 0.008, CUP, 0, F + 0.004, 0, g, 24);
    cylinder(0.046, 0.046, 0.004, COF, 0, F + H - 0.014, 0, g, 24);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0045, 6, 28), toonMat(CUP));
    rim.rotation.x = Math.PI / 2; rim.position.y = F + H; g.add(rim);
    arc(0.022, 0.007, CUP, 0.05, F + H * 0.55, 0, g, -Math.PI / 2);
  },

  // ⑮ 백합 화병: 흰 원기둥 화병 (지름 0.13 · 높이 0.26) · 줄기 다섯이 부채처럼 · 활짝 핀 흰 백합 넷 (꽃잎 여섯 나팔 · 노란 꽃술) + 꽃봉오리 하나 · 긴 초록 잎 · 높이 ≈0.6
  lily_vase: (g, item) => {
    const [PET, STAM, LEAF, VASE] = item.colors, VH = 0.26, VR = 0.064;
    // 화병: 몸 (아래 조금 좁음) · 입 테 · 안 그늘
    cylinder(VR, VR * 0.9, VH, VASE, 0, VH / 2, 0, g, 28);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(VR - 0.003, 0.006, 6, 28), toonMat(hex(VASE, 6)));
    rim.rotation.x = Math.PI / 2; rim.position.y = VH; g.add(rim);
    cylinder(VR - 0.008, VR - 0.008, 0.004, '#5a6a50', 0, VH - 0.006, 0, g, 24);
    // 백합 한 송이: 줄기 끝 (p) 에서 dir 쪽으로 핀 나팔 · 꽃잎 여섯 · 꽃술 셋
    const pm = toonMat(PET), sm = toonMat(mix(STAM, '#9a7a3a', 0.25)), fm = toonMat(mix(LEAF, '#d8d8a0', 0.5));
    const lily = (tip, dir, k = 1) => {
      bar([0, VH - 0.01, 0], tip, 0.0045, LEAF, g, 6);
      const f = aim(g, tip, dir);
      for (let i = 0; i < 6; i++) {
        const pv = new THREE.Group(); pv.rotation.order = 'YXZ'; pv.rotation.y = (i / 6) * Math.PI * 2 + (i % 2) * 0.1; pv.rotation.x = 0.85; f.add(pv);
        const p = sphere(1, pm, 0, 0.05 * k, 0, pv); p.scale.set(0.02 * k, 0.052 * k, 0.005);
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5, e = [Math.cos(a) * 0.016 * k, 0.065 * k, Math.sin(a) * 0.016 * k];
        bar([0, 0.004, 0], e, 0.0018, fm, f, 4);
        sphere(0.006 * k, sm, e[0], e[1], e[2], f, 1, 0.6, 1);
      }
      sphere(0.012 * k, fm, 0, 0.008, 0, f, 1, 1.4, 1);
    };
    lily([-0.1, 0.48, 0.02], [-0.7, 0.55, 0.45]);
    lily([0.09, 0.5, 0.0], [0.75, 0.55, 0.35]);
    lily([-0.01, 0.53, 0.06], [-0.05, 0.6, 0.8], 0.95);
    lily([0.03, 0.47, -0.07], [0.3, 0.9, -0.3], 0.9);
    // 꽃봉오리 (가늘고 긴 흰 봉오리)
    bar([0, VH - 0.01, 0], [0.005, 0.52, -0.02], 0.004, LEAF, g, 6);
    sphere(0.018, mix(PET, LEAF, 0.15), 0.006, 0.56, -0.022, g, 1, 2.2, 1);
    // 잎: 화병 입에서 비스듬히 나온 긴 잎
    for (const [x, z, dx, dz, len] of [[-0.03, 0.03, -0.6, 0.4, 0.09], [0.03, 0.03, 0.6, 0.3, 0.085], [0.0, -0.03, 0.2, -0.5, 0.08], [-0.02, 0, -0.3, -0.2, 0.1], [0.01, 0.04, 0.1, 0.6, 0.075]]) {
      const lf = aim(g, [x, VH + 0.01, z], [dx, 1, dz]);
      sphere(1, LEAF, 0, len, 0, lf).scale.set(0.014, len, 0.004);
    }
  },

  // ⑱ 잉크와 편지지: 흰 편지지 두 장 (살짝 엇갈림 · 옅은 줄) · 뒤오른쪽 까만 잉크병 (네모 몸 · 둥근 어깨 · 뚜껑) · 종이 위 까만 만년필 (금빛 펜촉 · 금 띠 · 클립)
  ink_and_letter: (g, item) => {
    const [PAPER, INK, PEN, NIB] = item.colors;
    // 편지지 두 장
    const s1 = box(0.22, 0.003, 0.29, hex(PAPER, -8), -0.04, 0.0015, -0.005, g); s1.rotation.y = 0.16;
    const sheet = new THREE.Group(); sheet.position.set(-0.025, 0.0035, 0.02); sheet.rotation.y = -0.08; g.add(sheet);
    box(0.22, 0.003, 0.29, PAPER, 0, 0.0015, 0, sheet);
    // 옅은 줄 (편지지 괘선)
    const LN = mix(PAPER, '#9aa4b4', 0.4);
    for (let i = 0; i < 8; i++) box(0.17, 0.0008, 0.0025, LN, 0, 0.0034, -0.1 + i * 0.03, sheet);
    // 잉크병: 둥근 네모 몸 · 둥근 어깨 · 목 · 뚜껑 (윤기)
    const IX = 0.15, IZ = -0.11;
    box(0.075, 0.05, 0.075, INK, IX, 0.025, IZ, g);
    cylinder(0.022, 0.04, 0.016, INK, IX, 0.058, IZ, g, 16);
    cylinder(0.02, 0.02, 0.022, hex(INK, 14), IX, 0.077, IZ, g, 16);
    sphere(0.008, '#ffffff', IX - 0.022, 0.04, IZ + 0.036, g, 1, 2, 0.3);
    // 만년필: 종이 위 비스듬히 · 몸통 · 뚜껑 쪽 둥근 끝 · 금 띠 · 금 펜촉
    const A = [0.1, 0.012, 0.09], B = [-0.06, 0.012, -0.03];
    bar(A, B, 0.008, PEN, g, 12);
    sphere(0.008, PEN, A[0], A[1], A[2], g);
    const dir = new THREE.Vector3(...B).sub(new THREE.Vector3(...A)).normalize(), at = (t) => new THREE.Vector3(...A).add(dir.clone().multiplyScalar(t));
    const L = new THREE.Vector3(...A).distanceTo(new THREE.Vector3(...B));
    const band = cylinder(0.0085, 0.0085, 0.006, NIB, 0, 0, 0, g, 12); band.position.copy(at(L * 0.55)); band.quaternion.setFromUnitVectors(UP, dir);
    bar(at(L - 0.004), at(L + 0.012), 0.0065, PEN, g, 10, 0.008);
    const nib = new THREE.Mesh(new THREE.ConeGeometry(0.0065, 0.026, 10), toonMat(NIB));
    nib.position.copy(at(L + 0.025)); nib.quaternion.setFromUnitVectors(UP, dir); nib.scale.z = 0.55; g.add(nib);
    // 클립 (금 · 몸통 위)
    bar(at(0.01).add(new THREE.Vector3(0, 0.008, 0)), at(0.05).add(new THREE.Vector3(0, 0.008, 0)), 0.0025, NIB, g, 6);
  },
};
