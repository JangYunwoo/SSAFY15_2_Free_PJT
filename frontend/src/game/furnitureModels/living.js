// 논현 가구 [테이블·책상·생활]: 시스템 키친 · 변기 · 사무용 책상 · 전신거울
//  좌표: 바닥 가운데 원점 · 정면 +z · 단위 m (kit.js)
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

// ⑮ 화이트 시스템 키친: 흰 상판 (왼쪽 스테인리스 개수대 · 오른쪽 검정 전기레인지) + 앞 수납장 (문 둘 · 서랍 둘) · 윗면 0.7
function whiteSystemKitchen(g) {
  const TOP = '#f7f7f5', FRONT = '#e6e6e2', SINK = '#b8bcc2', RANGE = '#2a2a2e';
  const SHADE = '#cfcfca', DEEP = '#8e9298';
  // 몸통 · 걸레받이 (안으로 들어감) · 상판
  box(1.78, 0.58, 0.74, FRONT, 0, 0.36, -0.02, g);
  box(1.7, 0.08, 0.66, SHADE, 0, 0.04, -0.05, g);
  box(1.88, 0.07, 0.86, TOP, 0, 0.665, 0, g);
  // 상판 아래 손잡이 홈 (가로 그늘 띠)
  box(1.74, 0.04, 0.02, SHADE, 0, 0.6, 0.35, g);
  // 앞면: 왼쪽 문 둘 (개수대 아래) · 오른쪽 서랍 둘 (레인지 아래) + 은색 손잡이
  for (const x of [-0.65, -0.22]) {
    box(0.41, 0.48, 0.03, FRONT, x, 0.33, 0.355, g);
    box(0.025, 0.12, 0.025, SINK, x + (x < -0.4 ? 0.16 : -0.16), 0.48, 0.375, g);
  }
  for (const y of [0.46, 0.22]) {
    box(0.84, 0.22, 0.03, FRONT, 0.44, y, 0.355, g);
    box(0.22, 0.025, 0.025, SINK, 0.44, y + 0.07, 0.375, g);
  }
  // 개수대: 스테인리스 테 + 한 단 깊은 통 + 배수구 · 뒤에서 휘어 나온 수도꼭지
  box(0.66, 0.012, 0.5, SINK, -0.44, 0.704, 0.02, g);
  box(0.54, 0.012, 0.36, '#9ea3aa', -0.44, 0.709, 0.04, g);
  cylinder(0.035, 0.035, 0.006, DEEP, -0.44, 0.717, 0.06, g, 12);
  cylinder(0.022, 0.028, 0.2, SINK, -0.44, 0.8, -0.26, g, 10);
  const spout = cylinder(0.018, 0.018, 0.2, SINK, -0.44, 0.9, -0.17, g, 10); spout.rotation.x = Math.PI / 2;
  cylinder(0.02, 0.016, 0.06, SINK, -0.44, 0.87, -0.07, g, 10);
  sphere(0.024, SINK, -0.44, 0.9, -0.26, g);
  box(0.03, 0.03, 0.08, SINK, -0.36, 0.82, -0.26, g);
  // 전기레인지: 검정 유리판 + 화구 테 셋 + 앞 조작부 점
  box(0.68, 0.016, 0.54, RANGE, 0.44, 0.706, 0, g);
  const ring = (r, x, z) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 28), toonMat('#5a5a62'));
    m.rotation.x = Math.PI / 2; m.position.set(x, 0.716, z); g.add(m);
  };
  ring(0.11, 0.3, -0.06); ring(0.11, 0.6, -0.06); ring(0.07, 0.44, 0.13);
  for (const x of [0.62, 0.68]) cylinder(0.012, 0.012, 0.006, '#9a9aa2', x, 0.716, 0.22, g, 8);
}

// ⑲ 화이트 변기: 둥근 변기통 (도자기 회전체) + 열린 시트 · 세워진 덮개 · 뒤 물탱크 · 탱크 옆 은색 레버 · 시트 높이 0.36
function whiteToilet(g) {
  const W = '#f8f8f6', SH = '#d8dcde', LEVER = '#b8bcc2';
  // 변기통: 바닥 받침 → 잘록한 허리 → 넓은 그릇 → 안쪽으로 파인 속 (깊이 앞뒤로 길게)
  const prof = [[0.001, 0], [0.15, 0], [0.155, 0.02], [0.125, 0.07], [0.12, 0.15], [0.15, 0.23], [0.195, 0.3], [0.205, 0.325], [0.195, 0.335],
    [0.165, 0.32], [0.11, 0.26], [0.05, 0.22], [0.001, 0.215]].map(([r, y]) => new THREE.Vector2(r, y));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), toonMat(W));
  bowl.scale.set(1, 1, 1.3); bowl.position.z = 0.08; g.add(bowl);
  // 고인 물 (옅은 그늘) · 통과 탱크를 잇는 뒷몸
  cylinder(0.075, 0.075, 0.01, SH, 0, 0.228, 0.06, g, 20).scale.z = 1.3;
  box(0.26, 0.3, 0.22, W, 0, 0.18, -0.16, g);
  // 시트: 납작한 고리 (앞뒤로 긴 타원)
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.032, 8, 32), toonMat(W));
  seat.rotation.x = Math.PI / 2; seat.scale.set(1, 1.3, 0.55); seat.position.set(0, 0.345, 0.08); g.add(seat);
  // 물탱크 + 뚜껑 (조금 넓게) + 아래 그늘 줄
  box(0.46, 0.42, 0.2, W, 0, 0.56, -0.29, g);
  box(0.5, 0.06, 0.24, W, 0, 0.79, -0.29, g);
  box(0.44, 0.012, 0.2, SH, 0, 0.757, -0.28, g);
  // 덮개: 탱크 앞에 세워 기댐 (타원판) + 안쪽 그늘 타원
  const lid = new THREE.Group(); lid.position.set(0, 0.36, -0.15); lid.rotation.x = -0.12; g.add(lid);
  const lp = cylinder(0.18, 0.18, 0.035, W, 0, 0.22, 0, lid, 28); lp.rotation.x = Math.PI / 2; lp.scale.set(1, 1, 1.2);
  const li = cylinder(0.135, 0.135, 0.01, SH, 0, 0.22, 0.02, lid, 28); li.rotation.x = Math.PI / 2; li.scale.set(1, 1, 1.2);
  // 레버: 탱크 왼쪽 옆면 위 (둥근 받침 + 앞으로 뻗은 손잡이)
  sphere(0.03, LEVER, -0.235, 0.7, -0.24, g, 0.6, 1, 1);
  box(0.03, 0.03, 0.13, LEVER, -0.25, 0.7, -0.18, g);
}

// ⑳ 화이트 사무용 책상: 하늘빛 회색 몸체 · 양쪽 서랍장 (서랍 3단씩) · 가운데 서랍 하나 · 흰 상판 · 윗면 0.62
function whiteOfficeDesk(g) {
  const TOP = '#f4f4f2', BODY = '#dce6ea', SH = '#b9c7ce', HANDLE = '#8a969c';
  box(1.88, 0.06, 0.88, TOP, 0, 0.59, 0, g);
  // 양쪽 서랍장 + 걸레받이 · 서랍 3단 (앞판 · 위아래 틈 그늘 · 손잡이)
  for (const sx of [-1, 1]) {
    const x = sx * 0.6;
    box(0.6, 0.06, 0.74, SH, x, 0.03, -0.01, g);
    box(0.62, 0.52, 0.78, BODY, x, 0.32, -0.01, g);
    for (let i = 0; i < 3; i++) {
      const y = 0.5 - i * 0.16;
      box(0.54, 0.14, 0.03, BODY, x, y, 0.385, g);
      box(0.4, 0.08, 0.012, SH, x, y, 0.4, g);
      box(0.14, 0.026, 0.03, HANDLE, x, y, 0.415, g);
    }
  }
  // 가운데: 상판 밑 서랍 하나 (긴 손잡이) · 다리 들어가는 자리 뒤 가림판
  box(0.6, 0.11, 0.74, BODY, 0, 0.505, -0.01, g);
  box(0.56, 0.085, 0.03, BODY, 0, 0.505, 0.37, g);
  box(0.2, 0.024, 0.03, HANDLE, 0, 0.505, 0.395, g);
  box(0.6, 0.38, 0.04, SH, 0, 0.27, -0.33, g);
}

// ⑩ 원목 전신거울: 얇은 원목 틀 + 거울 (대각선 반사 한 줄) · 뒤로 기대고 받침다리가 뒤에서 받침 · 높이 약 1.55
function woodFullMirror(g) {
  const FRAME = '#e3c27a', MIRROR = '#8e93a3', REFLECT = '#b8bdcb';
  const tilt = 0.12, H = 1.56, zb = 0.12;
  const p = new THREE.Group(); p.position.z = zb; p.rotation.x = -tilt; g.add(p);
  // 틀 (옆 두 기둥 · 위아래 가로대) + 거울판
  for (const sx of [-1, 1]) box(0.06, H, 0.06, FRAME, sx * 0.27, H / 2, 0, p);
  box(0.6, 0.07, 0.07, FRAME, 0, H - 0.035, 0, p);
  box(0.6, 0.08, 0.07, FRAME, 0, 0.06, 0, p);
  box(0.5, H - 0.13, 0.02, MIRROR, 0, H / 2 + 0.005, 0, p);
  // 반사 한 줄: 거울 안에서 비스듬히
  const s = box(0.05, 0.9, 0.006, REFLECT, 0, H * 0.62, 0.013, p); s.rotation.z = -0.55;
  // 받침다리: 틀 뒤 높이 1.0 경첩에서 바닥 뒤쪽으로
  const hy = 1.0, top = new THREE.Vector3(0, hy * Math.cos(tilt), zb - hy * Math.sin(tilt) - 0.05), foot = new THREE.Vector3(0, 0.02, -0.4);
  const len = top.distanceTo(foot), mid = top.clone().add(foot).multiplyScalar(0.5);
  const leg = box(0.05, len, 0.035, FRAME, 0, mid.y, mid.z, g); leg.rotation.x = Math.atan2(top.z - foot.z, top.y - foot.y);
  box(0.1, 0.05, 0.05, FRAME, 0, top.y, top.z + 0.01, g);
  // 앞 발: 틀 아래 양쪽 작은 받침
  for (const sx of [-1, 1]) box(0.08, 0.04, 0.14, FRAME, sx * 0.27, 0.02, zb, g);
}

export const LIVING_MODELS = {
  white_system_kitchen: whiteSystemKitchen,
  white_toilet: whiteToilet,
  white_office_desk: whiteOfficeDesk,
  wood_full_mirror: woodFullMirror,
};
