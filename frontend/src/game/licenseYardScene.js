// 도봉운전면허시험장 연습 코스 마당 모양 (칸은 licenseYard.js · map.licenseYard)
import { NX, HX, HZ } from './mapConst.js';
import { Merger, vcMat } from './city.js';

const ASPHALT = '#5d6066', LINE = '#f4f2ea', YEL = '#ffd23f', CONE = '#f28c28';

// 마당 모양 (world.js 가 나무·소품보다 먼저 부름) · 마당 칸 밖으로 나가는 조각은 안 그림
export function buildLicenseYard(world) {
  const map = world.map, yard = map.licenseYard;
  if (!yard) return;
  const on = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && yard[map.i(tx, tz)] === 1; };
  const onBox = (x, z, hw, hd) => on(x - hw, z - hd) && on(x + hw, z - hd) && on(x - hw, z + hd) && on(x + hw, z + hd) && on(x, z);
  const M = new Merger(), F = new Merger({ round: false });
  // 마당 칸 범위
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < yard.length; k++) if (yard[k]) { const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  if (!Number.isFinite(x0)) return;
  // 띠 한 조각 (a → b · 폭 w · 색) : 양 끝이 마당 안일 때만
  const band = (ax, az, bx, bz, w, c, y = 0.03, h = 0.03) => {
    const len = Math.hypot(bx - ax, bz - az); if (len < 0.01 || !on(ax, az) || !on(bx, bz)) return;
    F.box(w, h, len + 0.02, c, (ax + bx) / 2, y, (az + bz) / 2, Math.atan2(bx - ax, bz - az));
  };
  const path = (pts, w) => { // 아스팔트 길 + 양쪽 흰 선
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
      band(ax, az, bx, bz, w, ASPHALT, 0.025, 0.03);
      for (const s of [-1, 1]) band(ax + nx * s * (w / 2 - 0.08), az + nz * s * (w / 2 - 0.08), bx + nx * s * (w / 2 - 0.08), bz + nz * s * (w / 2 - 0.08), 0.08, LINE, 0.045, 0.01);
    }
  };
  // 1) 바깥 순환 코스: 마당 둘레 1.6칸 안쪽 직사각형 (모서리 둥글게) · 가운데 노란 점선
  const ix0 = x0 + 1.4, ix1 = x1 - 1.4, iz0 = z0 + 1.4, iz1 = z1 - 1.4, R = 1.6, loop = [];
  const corner = (cx, cz, a0) => { for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * Math.PI / 2; loop.push([cx + Math.cos(a) * R, cz + Math.sin(a) * R]); } };
  corner(ix1 - R, iz0 + R, -Math.PI / 2); corner(ix1 - R, iz1 - R, 0); corner(ix0 + R, iz1 - R, Math.PI / 2); corner(ix0 + R, iz0 + R, Math.PI); loop.push(loop[0]);
  path(loop, 1.5);
  for (let i = 0; i < loop.length - 1; i++) { const [ax, az] = loop[i], [bx, bz] = loop[i + 1], len = Math.hypot(bx - ax, bz - az); for (let t = 0.2; t < len; t += 0.9) { const u = t / len; band(ax + (bx - ax) * u, az + (bz - az) * u, ax + (bx - ax) * Math.min(1, u + 0.45 / len), az + (bz - az) * Math.min(1, u + 0.45 / len), 0.07, YEL, 0.05, 0.01); } }
  // 2) S자 코스 (마당 안 서쪽 절반) · 3) 직각 코스 (동쪽 절반) · 4) T자 주차 칸 (가운데)
  const cx = (ix0 + ix1) / 2, cz = (iz0 + iz1) / 2, w = ix1 - ix0, d = iz1 - iz0;
  const S = []; for (let i = 0; i <= 16; i++) { const t = i / 16; S.push([ix0 + 2.6 + Math.sin(t * Math.PI * 2) * Math.min(1.6, w * 0.08), iz0 + 2.4 + t * (d - 4.8)]); }
  path(S, 1.3);
  const L = [[cx + w * 0.18, iz0 + 2.4], [cx + w * 0.18, cz], [ix1 - 2.6, cz], [ix1 - 2.6, iz1 - 2.4]];
  path(L, 1.3);
  for (let i = 0; i < 3; i++) { // 주차 칸: 흰 ㄷ자 선
    const px = cx - w * 0.12 + i * 1.5, pz = iz1 - 3.2;
    if (!onBox(px, pz, 0.8, 1.2)) continue;
    F.box(1.3, 0.03, 2.2, ASPHALT, px, 0.025, pz);
    for (const s of [-1, 1]) F.box(0.07, 0.012, 2.1, LINE, px + s * 0.6, 0.045, pz);
    F.box(1.27, 0.012, 0.07, LINE, px, 0.045, pz - 1.05);
  }
  // 라바콘: 코스 가장자리를 따라 · 정지선 앞
  for (let i = 1; i < S.length - 1; i += 3) { const [x, z] = S[i]; for (const s of [-1, 1]) { const qx = x + s * 0.85; if (on(qx, z)) { M.cyl(0.02, 0.13, 0.3, CONE, qx, 0.15, z, 6); M.box(0.2, 0.03, 0.2, CONE, qx, 0.02, z); } } }
  for (const [x, z] of [[L[1][0] - 0.8, L[1][1] + 0.8], [L[2][0] + 0.8, L[2][1] - 0.8], [cx, cz - 1.5], [cx - 1.2, cz - 1.5]]) if (on(x, z)) { M.cyl(0.02, 0.13, 0.3, CONE, x, 0.15, z, 6); M.box(0.2, 0.03, 0.2, CONE, x, 0.02, z); }
  // 신호등 · 안내판 (코스 출발점 옆)
  const [sx, sz] = [ix1 - 0.4, iz0 + 3.2];
  if (on(sx, sz)) {
    M.box(0.1, 1.6, 0.1, '#3a3f46', sx, 0.8, sz); M.box(0.16, 0.5, 0.18, '#222222', sx, 1.55, sz);
    for (const [i, c] of [[-1, '#e8413a'], [0, '#ffd23f'], [1, '#5fc04a']]) M.box(0.04, 0.12, 0.12, c, sx - 0.1, 1.55 + i * 0.15, sz);
    world.addCollider({ type: 'c', x: sx, z: sz, r: 0.12 });
  }
  const [bx, bz] = [ix0 + 0.4, iz0 + 0.6];
  if (on(bx, bz)) { M.box(0.08, 1.0, 0.08, '#6b7178', bx, 0.5, bz); M.box(1.3, 0.55, 0.06, '#2f7fd8', bx + 0.55, 1.05, bz); M.box(1.1, 0.08, 0.07, '#ffffff', bx + 0.55, 1.12, bz); world.addCollider({ type: 'c', x: bx, z: bz, r: 0.1 }); }
  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; world.scene.add(mesh); }
}
