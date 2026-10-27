import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { treeGeometry } from '../../game/city.js';
import { FONT } from '../../game/textures.js';
import { TiledInstances } from './TiledInstances';
import { islandLook } from '../islandLook';

/**
 * 서울섬 그림체 레이스(islandLook)의 서킷 조각 — Track.ts 가 철망 · 가드레일 · 연석 · 게이트 · 광고판 · 나무 대신 쓴다.
 * 재질은 MeshStandardMaterial 로 만들고 world/islandStyle 이 섬 툰 재질로 바꾼다 (색은 섬 파스텔 · 톤 매핑 없음).
 * 보이는 것만: 충돌 · 물리는 Track.ts 그대로.
 */

/** 섬 색 (game 의 상점 · 거리 색과 맞춤). */
export const ISLE = {
  asphalt: 0x8b8a8e, line: 0xfffaf0, grass: 0x8fcf5c, sand: 0xead7a4, pave: 0xf1e3c8,
  wall: 0xfff1d8, wallTop: 0xf2b8a6, hedge: 0x5fae5a, hedgeDk: 0x4f9a4c,
  kerbRed: 0xe8584f, kerbWhite: 0xfff8ec,
  tyres: [0xf4a6b6, 0x8fd6c0, 0xffd27a, 0x9cc8f0],
};

/** 둥근 상자 (섬 rbox 와 같은 둥글기) — 소품 하나하나는 인스턴스로 그리니 한 번만 만든다. */
function rounded(w: number, h: number, d: number, r = Math.min(w, h, d) * 0.35, seg = 3): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, r); // 많이 깔리는 벽 · 연석은 seg 1 (둥근 모서리는 남고 삼각형 수가 1/9)
}

const standard = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 1, ...extra });

/**
 * 철망 · 가드레일 대신: 낮고 둥근 크림 벽(위에 분홍 테) + 그 뒤 생울타리 + 군데군데 파스텔 타이어 더미.
 * segments = 가드레일 조각 자리(Track.buildBarriers 와 같은 행렬: 가운데 · 길이 · 방향) + 바깥(트랙 반대쪽) 방향 · 길이 1 의 단위 조각을 늘려 씀.
 */
export function islandBarrier(segments: { m: THREE.Matrix4; out: THREE.Vector3 }[], hedgeEvery = 1): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const group = new THREE.Group();
  group.name = 'IslandWalls';
  const wallGeo = mergeGeometries([
    new THREE.BoxGeometry(0.5, 0.75, 1.02).translate(0, 0.375, 0), // 벽 몸통은 단순 상자 (둥근 테가 위를 덮음 · 큰 서킷에서 조각 수가 많아서)
  ])!;
  const capGeo = new THREE.BoxGeometry(0.58, 0.16, 1.02).translate(0, 0.8, 0); // 위 테 (단순 상자 · 조각이 많은 큰 서킷에서도 가볍게)
  const hedgeGeo = mergeGeometries([
    new THREE.SphereGeometry(0.62, 8, 6).scale(0.9, 0.8, 1.1).translate(0, 0.55, 0),
    new THREE.SphereGeometry(0.5, 7, 5).scale(0.9, 0.85, 1).translate(0, 0.95, 0.15),
  ])!;
  const tyreGeo = mergeGeometries([0, 1, 2].map((k) => new THREE.TorusGeometry(0.42, 0.2, 8, 18).rotateX(Math.PI / 2).translate(0, 0.2 + k * 0.38, 0)))!;
  const wallMat = standard(ISLE.wall), capMat = standard(ISLE.wallTop), hedgeMat = standard(ISLE.hedge), tyreMat = standard(0xffffff);
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const hedges: THREE.Matrix4[] = [], tyres: THREE.Matrix4[] = [], tyreColors: THREE.Color[] = [];
  segments.forEach(({ m, out }, i) => {
    m.decompose(p, q, s);
    if (i % hedgeEvery === 0) {
      hedges.push(new THREE.Matrix4().compose(p.clone().addScaledVector(out, 0.8), q, new THREE.Vector3(1, 0.9 + ((i * 37) % 10) / 40, Math.max(0.6, s.z * 0.55))));
    }
    if (i % 23 === 7) {
      tyres.push(new THREE.Matrix4().compose(p.clone().addScaledVector(out, 1.0), q, new THREE.Vector3(1, 1, 1)));
      tyreColors.push(new THREE.Color(ISLE.tyres[i % ISLE.tyres.length]));
    }
  });
  const tiled = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, mats: THREE.Matrix4[], colors: THREE.Color[] | null = null) =>
    group.add(new TiledInstances([{ geometry, material, distance: 0 }], mats, colors, { name, castShadow: true, receiveShadow: true }).group);
  const walls = segments.map((x) => x.m);
  tiled('IslandWall', wallGeo, wallMat, walls);
  tiled('IslandWallCap', capGeo, capMat, walls);
  if (hedges.length) tiled('IslandHedge', hedgeGeo, hedgeMat, hedges);
  if (tyres.length) tiled('IslandTyres', tyreGeo, tyreMat, tyres, tyreColors);
  return { group, disposables: [wallGeo, capGeo, hedgeGeo, tyreGeo, wallMat, capMat, hedgeMat, tyreMat] };
}

/** 빨강 · 흰 둥근 연석 블록 (길이 방향 한 칸씩 · 살짝 도톰). */
export function islandKerbs(blocks: { m: THREE.Matrix4; red: boolean }[]): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const geo = rounded(1, 0.12, 1, 0.05, 1).translate(0, 0.0, 0);
  const mat = standard(0xffffff);
  const colors = blocks.map((b) => new THREE.Color(b.red ? ISLE.kerbRed : ISLE.kerbWhite));
  const t = new TiledInstances([{ geometry: geo, material: mat, distance: 0 }], blocks.map((b) => b.m), colors, { name: 'IslandKerbs', castShadow: false, receiveShadow: true });
  return { group: t.group, disposables: [geo, mat] };
}

/**
 * 출발 게이트: 둥근 아치(크림 · 분홍 줄) + 가운데 동그란 신호등 다섯 개 + 양 끝 풍선 · 꼭대기 깃발 줄.
 * 신호등 재질(lamp)은 돌려줘서 출발 신호에 맞춰 켤 수 있게 (지금은 늘 켜짐 — 원래 게이트와 같음).
 */
export function islandStartArch(span: number): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const g = new THREE.Group();
  g.name = 'IslandStartArch';
  const R = span, H = 6.4, rise = 2.2;
  // 아치: 두 기둥 + 위가 둥근 들보 (튜브)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-R, 0, 0), new THREE.Vector3(-R, H * 0.7, 0), new THREE.Vector3(-R * 0.55, H + rise * 0.8, 0),
    new THREE.Vector3(0, H + rise, 0), new THREE.Vector3(R * 0.55, H + rise * 0.8, 0), new THREE.Vector3(R, H * 0.7, 0), new THREE.Vector3(R, 0, 0),
  ]);
  const archGeo = new THREE.TubeGeometry(curve, 64, 0.55, 14, false);
  const stripeGeo = new THREE.TubeGeometry(curve, 64, 0.6, 14, false);
  // 분홍 줄: 아치를 따라 일정 간격 고리
  const rings: THREE.BufferGeometry[] = [];
  for (let k = 1; k < 14; k++) {
    const t = k / 14, pt = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const ring = new THREE.TorusGeometry(0.6, 0.12, 8, 18);
    ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan)).translate(pt.x, pt.y, pt.z);
    rings.push(ring);
  }
  const ringGeo = mergeGeometries(rings)!;
  rings.forEach((r) => r.dispose());
  stripeGeo.dispose();
  // 신호등 판: 둥근 크림 판 + 동그란 빨간 전구 다섯
  const panelGeo = rounded(5.2, 1.4, 0.5, 0.4).translate(0, H + rise - 1.6, -0.2);
  const bulbGeo = mergeGeometries([-2, -1, 0, 1, 2].map((k) => new THREE.SphereGeometry(0.36, 16, 12).translate(k * 0.95, H + rise - 1.6, -0.55)))!;
  // 풍선: 기둥 바깥 바닥에 묶은 풍선 다발 (줄 끝에 매끈한 물방울 풍선 · 꼭지 매듭) + 아치 꼭대기 양옆 작은 다발
  const balloonCols = islandLook.theme.balloons; // 맵 테마 색 (world/islandTheme)
  const balloons: THREE.BufferGeometry[] = [];
  const balloonColor: number[] = [];
  const balloon = (x: number, y: number, z: number, r: number, col: number, anchor: THREE.Vector3 | null) => {
    // 물방울 모양: 아래가 살짝 좁은 구 + 꼭지 매듭 (같은 색)
    const b = new THREE.SphereGeometry(r, 18, 14);
    const p = b.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const yy = p.getY(i) / r; p.setX(i, p.getX(i) * (1 - Math.max(0, -yy) * 0.18)); p.setZ(i, p.getZ(i) * (1 - Math.max(0, -yy) * 0.18)); p.setY(i, p.getY(i) * 1.15); }
    b.computeVertexNormals();
    b.translate(x, y, z);
    balloons.push(b); balloonColor.push(col);
    const knot = new THREE.ConeGeometry(r * 0.16, r * 0.22, 8).rotateX(Math.PI).translate(x, y - r * 1.2, z);
    balloons.push(knot); balloonColor.push(col);
    if (anchor) { // 줄: 매듭에서 바닥 고정점까지 가는 흰 줄
      const top = new THREE.Vector3(x, y - r * 1.3, z), d = top.clone().sub(anchor);
      const s = new THREE.CylinderGeometry(0.018, 0.018, d.length(), 4)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))
        .translate((top.x + anchor.x) / 2, (top.y + anchor.y) / 2, (top.z + anchor.z) / 2);
      balloons.push(s); balloonColor.push(0xfff8ec);
    }
  };
  // 기둥 바깥 다발: 다섯 개가 둥글게 모여 위로 (바닥 한 점에 묶임)
  const bunch = [[0, 4.2, 0], [-0.5, 3.7, 0.3], [0.5, 3.75, -0.25], [-0.25, 3.3, -0.45], [0.3, 3.25, 0.45]];
  for (const sx of [-1, 1]) {
    const ax = sx * (R + 1.0), anchor = new THREE.Vector3(ax, 0.1, 0);
    bunch.forEach(([dx, y, dz], k) => balloon(ax + sx * 0.3 + dx, y, dz, 0.42, balloonCols[(k + (sx > 0 ? 2 : 0)) % balloonCols.length], anchor));
    balloons.push(new THREE.SphereGeometry(0.16, 10, 8).translate(ax, 0.12, 0)); balloonColor.push(0xf49aa8); // 바닥 추 (분홍 동그라미)
    // 아치 어깨: 세 개 작은 다발 (아치에 붙어 있음 · 줄 없음)
    const sh = curve.getPointAt(sx < 0 ? 0.24 : 0.76);
    [[0, 0.55, 0.25], [0.32, 0.25, 0.5], [-0.3, 0.2, 0.5]].forEach(([dx, dy, dz], k) => balloon(sh.x + sx * dx, sh.y + dy, dz, 0.34, balloonCols[(k + 1 + (sx > 0 ? 3 : 0)) % balloonCols.length], null));
  }
  const colored = balloons.map((b, i) => {
    const c = new THREE.Color(balloonColor[i]), n = b.attributes.position.count, arr = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) c.toArray(arr, v * 3);
    b.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return b;
  });
  const balloonGeo = mergeGeometries(colored)!;
  colored.forEach((b) => b.dispose());
  // 깃발 줄: 아치 위 세모 깃발
  const flags: THREE.BufferGeometry[] = [];
  const flagCols: number[] = [];
  for (let k = 1; k < 18; k++) {
    const t = k / 18, pt = curve.getPointAt(t);
    const f = new THREE.ConeGeometry(0.28, 0.6, 3).rotateX(Math.PI).translate(pt.x, pt.y - 0.95, 0.35);
    flags.push(f); flagCols.push(balloonCols[k % balloonCols.length]);
  }
  const flagGeo = mergeGeometries(flags.map((f, i) => {
    const c = new THREE.Color(flagCols[i]), n = f.attributes.position.count, arr = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) c.toArray(arr, v * 3);
    f.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (f.index) return f.toNonIndexed();
    return f;
  }))!;
  flags.forEach((f) => f.dispose());
  const archMat = standard(0xfff3dc), ringMat = standard(0xf49aa8), panelMat = standard(0xfff8ec);
  const bulbMat = standard(0xff6b6b, { emissive: 0xff4a4a, emissiveIntensity: 0.9 });
  const vc = standard(0xffffff, { vertexColors: true });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m); };
  add(archGeo, archMat); add(ringGeo, ringMat); add(panelGeo, panelMat); add(bulbGeo, bulbMat); add(balloonGeo, vc); add(flagGeo, vc);
  return { group: g, disposables: [archGeo, ringGeo, panelGeo, bulbGeo, balloonGeo, flagGeo, archMat, ringMat, panelMat, bulbMat, vc] };
}

/** 서울섬 장소 간판 (굵고 둥근 글씨 · 크림 바탕 둥근 판) — 글씨 · 색은 맵 테마(world/islandTheme)의 장소들. */
function placeAtlas(PLACES: { text: string; bg: string; fg: string }[]): THREE.CanvasTexture {
  const W = 512, H = 160, c = document.createElement('canvas');
  c.width = W; c.height = H * PLACES.length;
  const g = c.getContext('2d')!;
  PLACES.forEach((p, i) => {
    const y = i * H;
    g.fillStyle = '#fff6e2';
    g.fillRect(0, y, W, H);
    const r = 46;
    g.fillStyle = p.bg;
    g.beginPath();
    g.roundRect(14, y + 14, W - 28, H - 28, r);
    g.fill();
    g.fillStyle = p.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 76;
    g.font = `${size}px ${FONT}`;
    while (g.measureText(p.text).width > W - 90 && size > 30) g.font = `${(size -= 4)}px ${FONT}`;
    g.fillText(p.text, W / 2, y + H / 2 + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/**
 * 광고판 대신 서울섬 장소 간판: 직선 구간 벽 뒤에 둥근 판 + 크림 기둥 두 개, 트랙을 바라봄.
 * spots: 간판 자리(가운데 · 바깥 방향 = 트랙 반대쪽 수평 벡터 · 진행 방향).
 */
export function islandSigns(spots: { at: THREE.Vector3; out: THREE.Vector3; along: THREE.Vector3 }[]): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const group = new THREE.Group();
  group.name = 'IslandSigns';
  if (typeof document === 'undefined' || !spots.length) return { group, disposables: [] };
  const PLACES = islandLook.theme.signs;
  const tex = placeAtlas(PLACES);
  const w = 6, h = 1.9, y0 = 1.6;
  const pos: number[] = [], uv: number[] = [];
  const board: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  spots.forEach((s, i) => {
    const face = s.out.clone().negate(); // 트랙 쪽
    const right = new THREE.Vector3().crossVectors(face, up).negate().normalize(); // 트랙에서 보면 왼 → 오
    const row = i % PLACES.length, v0 = 1 - (row + 1) / PLACES.length, v1 = 1 - row / PLACES.length;
    const c = s.at.clone().addScaledVector(face, 0.16);
    const P = (sx: number, y: number) => c.clone().addScaledVector(right, sx * w * 0.5).setY(s.at.y + y);
    const quad = [P(-1, y0), P(1, y0), P(1, y0 + h), P(-1, y0), P(1, y0 + h), P(-1, y0 + h)];
    const quv = [0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1];
    for (const q of quad) pos.push(q.x, q.y, q.z);
    uv.push(...quv);
    // 둥근 뒤판 + 기둥 둘
    const yaw = Math.atan2(face.x, face.z);
    const back = rounded(w + 0.5, h + 0.5, 0.26, 0.2).rotateY(yaw).translate(s.at.x, s.at.y + y0 + h / 2, s.at.z);
    board.push(back);
    for (const sx of [-0.33, 0.33]) board.push(new THREE.CylinderGeometry(0.16, 0.2, y0 + 0.2, 10).translate(s.at.x + right.x * sx * w, s.at.y + (y0 + 0.2) / 2, s.at.z + right.z * sx * w));
  });
  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  faceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  faceGeo.computeVertexNormals();
  const boardGeo = mergeGeometries(board.map((b) => (b.index ? b.toNonIndexed() : b)))!;
  board.forEach((b) => b.dispose());
  const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, side: THREE.DoubleSide });
  const boardMat = standard(0xfff1d8);
  const f = new THREE.Mesh(faceGeo, faceMat), b = new THREE.Mesh(boardGeo, boardMat);
  b.castShadow = true;
  group.add(f, b);
  return { group, disposables: [tex, faceGeo, boardGeo, faceMat, boardMat] };
}

/**
 * 섬 나무 (game/city.js treeGeometry · 섬과 같은 모양): 종류마다 묶어 그림 · tint 가 있으면 그 색을 곱함 (남산 단풍).
 * 섬 공용 geometry 라 정리하지 않음.
 */
export function islandTrees(trees: { m: THREE.Matrix4; kind: string; tint: number | null }[]): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const group = new THREE.Group();
  group.name = 'IslandTrees';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  for (const kind of new Set(trees.map((t) => t.kind))) {
    const list = trees.filter((t) => t.kind === kind);
    const tinted = list.some((t) => t.tint !== null);
    const t = new TiledInstances(
      [{ geometry: treeGeometry(kind) as THREE.BufferGeometry, material: mat, distance: 0 }, { geometry: treeGeometry(kind, true) as THREE.BufferGeometry, material: mat, distance: 55 }, { geometry: null, material: null, distance: 420 }],
      list.map((x) => x.m), tinted ? list.map((x) => new THREE.Color(x.tint ?? 0xffffff)) : null, { name: `IslandTree:${kind}`, castShadow: true },
    );
    group.add(t.group);
  }
  return { group, disposables: [mat] };
}
