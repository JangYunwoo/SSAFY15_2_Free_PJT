// 강남 도심 빌딩 모양 (자리는 gangnamCity.downtownLots · 사무 빌딩: 흰·회색 몸체 + 층마다 유리 띠창 + 옥상 기계실)
import { Merger, vcMat } from './city.js';
import { downtownLots, DOWNTOWN_SHOPS } from './gangnamCity.js';
import { LANDMARKS } from './seoulMap.js';

const GLASS = ['#8fb6d8', '#a7c3d9', '#7fa3c4', '#b4c9d6'], FRAME = ['#e6e3dc', '#cfd5db', '#9aa6b2', '#dcd2c2'];
export function buildDowntown(world) {
  const lots = downtownLots(world.map, LANDMARKS.filter((L) => DOWNTOWN_SHOPS.includes(L.id)));
  if (!lots.length) return;
  const M = new Merger();
  for (const b of lots) {
    const glass = GLASS[(b.c * GLASS.length) | 0], frame = FRAME[((b.c * 7) % 1) * FRAME.length | 0];
    M.box(b.w, b.h, b.d, frame, b.x, b.h / 2, b.z);
    // 층마다 띠창 (네 면을 감싸는 유리 띠)
    for (let y = 0.45; y < b.h - 0.25; y += 0.42) M.box(b.w + 0.03, 0.22, b.d + 0.03, glass, b.x, y, b.z);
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
