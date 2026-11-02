// 강남 도심 빌딩 모양 (자리는 gangnamCity.downtownLots · 사무 빌딩: 흰·회색 몸체 + 층마다 유리 띠창 + 옥상 기계실)
import { Merger, vcMat } from './city.js';
import { downtownLots, DOWNTOWN_SHOPS } from './gangnamCity.js';
import { LANDMARKS } from './seoulMap.js';

const GLASS = ['#8fb6d8', '#a7c3d9', '#7fa3c4', '#b4c9d6'], FRAME = ['#e6e3dc', '#cfd5db', '#9aa6b2', '#dcd2c2'];
// 띠창을 창 칸으로 나누는 세로 창살 (네 면 · 0.45 간격 · 폭 0.07 · 두께 0.034 → 둥근 모서리 없는 상자 12삼각형) · 밤에 불 켜진 띠가 창 줄로 보이게
export function mullions(M, x, z, w, d, h, color, ry = 0) {
  const cs = Math.cos(ry), sn = Math.sin(ry), T = 0.034, H = h - 0.3, put = (lx, lz, bw, bd) => M.box(bw, H, bd, color, x + lx * cs + lz * sn, 0.15 + H / 2, z - lx * sn + lz * cs, ry);
  for (const [len, other, along] of [[w, d, true], [d, w, false]]) {
    const n = Math.max(2, Math.round(len / 0.45));
    for (let i = 1; i < n; i++) {
      const u = -len / 2 + (len * i) / n;
      for (const s of [-1, 1]) along ? put(u, s * (other / 2 + 0.03), 0.07, T) : put(s * (other / 2 + 0.03), u, T, 0.07); // 면을 따라 0.07 폭 · 두께 T
    }
  }
}
export function buildDowntown(world) {
  const lots = downtownLots(world.map, LANDMARKS.filter((L) => DOWNTOWN_SHOPS.includes(L.id)));
  if (!lots.length) return;
  const M = new Merger();
  for (const b of lots) {
    const glass = GLASS[(b.c * GLASS.length) | 0], frame = FRAME[((b.c * 7) % 1) * FRAME.length | 0];
    M.box(b.w, b.h, b.d, frame, b.x, b.h / 2, b.z);
    // 층마다 띠창 (네 면을 감싸는 유리 띠 · 밤엔 불 켜짐 city.js Merger.glow) + 띠를 창 칸으로 나누는 얇은 세로 창살 (얇은 상자라 가벼움)
    for (let y = 0.45; y < b.h - 0.25; y += 0.42) M.glow(b.w + 0.03, 0.22, b.d + 0.03, glass, b.x, y, b.z);
    mullions(M, b.x, b.z, b.w, b.d, b.h, frame);
    M.box(b.w * 0.92, 0.08, b.d * 0.92, '#7c868f', b.x, b.h + 0.04, b.z); // 옥상 바닥
    M.box(b.w * 0.35, 0.3, b.d * 0.35, '#b9c0c6', b.x + b.w * 0.15, b.h + 0.19, b.z - b.d * 0.12); // 옥상 기계실
    M.box(0.5, 0.42, 0.04, '#3d4a57', b.x, 0.21, b.z + b.d / 2 + 0.02); // 1층 문
    world.addCollider({ type: 'r', x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
  }
  const mesh = M.build(vcMat());
  mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);
  world.downtownLots = lots;
}
