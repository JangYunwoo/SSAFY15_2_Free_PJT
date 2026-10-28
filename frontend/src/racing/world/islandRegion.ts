import * as THREE from 'three';
import { Merger, vcMat, treeGeometry } from '../../game/city.js';
import { gangnamTower, coexComplex, b63Building, assemblyHall, gyroDrop, lotteAdventure, lotteTower, magicCastle, rubberDuck } from '../../game/landmarkDetails.js';
import { musicFountain } from '../../game/musicFountain.js';
import { duckBoatGeometry } from '../../game/animalModels.js';

/**
 * 동글스울 그림체 레이스의 지역 랜드마크: 코스가 지나는 동네의 섬 랜드마크(game/landmarkDetails · 섬과 같은 모양)를
 * 레이싱 크기로 키워 트랙 밖 빈 땅에 세움 — 잠실 = 롯데월드타워 · 롯데월드 · 석촌호수 러버덕 · 매직아일랜드,
 * 광진 = 뚝섬 음악분수 광장, 용산 · 남산 · 시청 = N서울타워 언덕, 여의도 = 63빌딩 · 국회의사당, 서초 = 강남 타워 · 코엑스, 노원 = 불암산.
 * 3D 모양만: 섬 랜드마크의 글씨판(이름판 · 간판)은 붙이지 않음.
 */
export type RegionPiece = 'lotte' | 'seokchon' | 'ttukseom' | 'namsan' | 'yeouido' | 'gangnam' | 'buram';

/** 지역 → 세울 랜드마크 (트랙 id 로). */
const BY_KEY: [RegExp, RegionPiece[]][] = [
  [/jamsil|gangnam/, ['lotte', 'seokchon']],
  [/gwangjin/, ['ttukseom']],
  [/yongsan|namsan|cityhall/, ['namsan']],
  [/yeouido/, ['yeouido']],
  [/seocho/, ['gangnam']],
  [/nowon|seongbuk/, ['buram']],
];

export function regionPiecesFor(trackId: string): RegionPiece[] {
  const id = trackId.toLowerCase();
  for (const [re, p] of BY_KEY) if (re.test(id)) return p;
  return [];
}

/** 조각마다: 키울 목표 크기(m · 가장 큰 쪽) · 트랙에서 떨어질 거리(m) · 멀리 보이는 배경인지. */
export const PIECE_SIZE: Record<RegionPiece, { size: number; near: number; far: number }> = {
  lotte: { size: 120, near: 70, far: 170 },
  seokchon: { size: 60, near: 22, far: 60 },
  ttukseom: { size: 48, near: 18, far: 50 },
  namsan: { size: 130, near: 90, far: 190 },
  yeouido: { size: 80, near: 60, far: 150 },
  gangnam: { size: 80, near: 60, far: 150 },
  buram: { size: 110, near: 90, far: 200 },
};

/** 섬 랜드마크 재질 (섬 정점색 툰 · 톤 매핑 없이 섬 화면과 같은 색). */
let MAT: THREE.Material | null = null;
function vc(): THREE.Material {
  if (MAT) return MAT;
  const src = vcMat() as THREE.Material, m = src.clone();
  m.onBeforeCompile = src.onBeforeCompile;
  m.customProgramCacheKey = src.customProgramCacheKey;
  m.toneMapped = false;
  return (MAT = m);
}

/** 글씨판(무늬 그림이 있는 메시)은 빼고 3D 조각만 붙이는 add. */
const only3d = (g: THREE.Object3D) => (o: THREE.Object3D) => {
  const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
  if (mat && !Array.isArray(mat) && mat.map) return;
  g.add(o);
};

/** 섬 나무 (정점색 그대로 · 섬 공용 geometry 라 정리하지 않음). */
function tree(g: THREE.Group, kind: string, x: number, z: number, s: number, y = 0): void {
  const m = new THREE.Mesh(treeGeometry(kind) as THREE.BufferGeometry, vc());
  m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = x * 1.7 + z;
  g.add(m);
}

/**
 * 조각 하나를 섬 크기(원점 · 바닥 y 0)로 만듦. 반환: 그룹 · 매 프레임 움직임(있으면).
 * tick 은 (dt, t) — 뚝섬 음악분수.
 */
function buildPiece(kind: RegionPiece): { group: THREE.Group; tick?: (dt: number, t: number) => void } {
  const group = new THREE.Group();
  const M = new Merger();
  const add = only3d(group);
  let tick: ((dt: number, t: number) => void) | undefined;
  switch (kind) {
    case 'lotte': { // 롯데월드타워 + 롯데월드 어드벤처 유리 돔 (섬 lotte 랜드마크와 같은 배치)
      const tg = new THREE.Group(), TM = new Merger();
      tg.position.set(1.85, 0, -1.25);
      lotteTower({ M: TM, add: only3d(tg) });
      tg.add(TM.build(vc()));
      group.add(tg);
      lotteAdventure({ M, add }, -2.0, -0.95, 3.6, 4.3);
      for (const [x, z] of [[-3.6, 2.6], [-0.4, 2.0], [1.0, 2.9], [3.5, 1.8]]) tree(group, 'maple', x, z, 0.8);
      break;
    }
    case 'seokchon': { // 석촌호수: 둥근 호수 · 러버덕 · 매직아일랜드 성 · 자이로드롭 · 둘레 벚꽃
      M.cyl(5.4, 5.6, 0.12, '#e8dcc0', 0, 0.06, 0, 40); // 둘레 산책로
      M.cyl(4.8, 4.8, 0.14, '#7fd0ee', 0, 0.08, 0, 40); // 물
      rubberDuck(M, 1.8, 0.6, 1.3, -0.6);
      const CM = new Merger(); magicCastle({ M: CM }); const castle = CM.build(vc()); castle.scale.setScalar(0.9); castle.position.set(-2.2, 0.1, -1.2); group.add(castle);
      M.cyl(1.3, 1.4, 0.2, '#cfe7a8', -2.2, 0.1, -1.2, 24); // 성 아래 섬
      gyroDrop(M, -0.9, -2.6, 5, 0.1);
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; tree(group, 'maple', Math.cos(a) * 6.3, Math.sin(a) * 6.3, 0.75 + (i % 3) * 0.08); }
      break;
    }
    case 'ttukseom': { // 뚝섬 음악분수 광장 (섬 뚝섬한강공원과 같은 춤추는 물줄기) + 물가 계단 느낌 둥근 턱
      M.cyl(4.6, 4.7, 0.1, '#e9e4d8', 0, 0.05, 0, 40); // 광장
      M.cyl(2.2, 2.2, 0.16, '#e9e4d8', 0, 0.08, 0, 32); M.cyl(1.95, 1.95, 0.17, '#5fc8e8', 0, 0.09, 0, 32);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; M.cyl(0.09, 0.11, 0.06, '#9aa6ae', Math.cos(a) * 1.3, 0.19, Math.sin(a) * 1.3, 8); }
      M.geom(new THREE.TorusGeometry(4.75, 0.22, 8, 56).rotateX(Math.PI / 2), '#d8d6d0', 0, 0.12, 0); // 둘레 둥근 턱 (고리)
      // 광장 강 쪽(+z): 한강 물가 — 물 · 계단 두 단 · 오리배 두 척
      M.box(16, 0.12, 6, '#7fd0ee', 0, 0.02, 8.6);
      for (const [z, y, c] of [[5.6, -0.02, '#e9e4d8'], [6.2, -0.08, '#d8d6d0']] as [number, number, string][]) M.box(15, 0.14, 0.6, c, 0, y, z);
      const duck = duckBoatGeometry('#ffd23f', '#e0a91e') as THREE.BufferGeometry, duck2 = duckBoatGeometry('#ff9eb5', '#e07090') as THREE.BufferGeometry;
      for (const [g, x, z, ry] of [[duck, -3, 8.5, 0.6], [duck2, 2.5, 9.6, -0.9]] as [THREE.BufferGeometry, number, number, number][]) { const d = new THREE.Mesh(g, vc()); d.position.set(x, 0.05, z); d.rotation.y = ry; d.scale.setScalar(0.9); group.add(d); }
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; tree(group, 'round', Math.cos(a) * 6, Math.sin(a) * 6, 0.7); }
      const f = musicFountain({ scene: group }, 0, 0) as (dt: number, t: number, p: null) => void;
      tick = (dt, t) => f(dt, t, null);
      break;
    }
    case 'namsan': { // 남산 언덕 + N서울타워 (섬 namsan 랜드마크 모양)
      M.sphere(9, '#7fbf5a', 0, -2, 0, 1, 0.62, 1); // 언덕 (꼭대기 약 3.6)
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; tree(group, i % 3 ? 'round' : 'pine', Math.cos(a) * 6.2, Math.sin(a) * 6.2, 0.9, 1.6); }
      const T = 1.4 * 0.7, y0 = 3.3;
      M.box(2.6 * T, 0.9 * T, 2.2 * T, '#e8e2d6', 0, y0 + 0.45 * T, 0);
      M.cyl(0.36 * T, 0.5 * T, 9.2 * T, '#f4f4f2', 0, y0 + 5.5 * T, 0, 8);
      M.cyl(0.38 * T, 0.38 * T, 0.25 * T, '#e8413a', 0, y0 + 3.2 * T, 0, 8);
      M.cyl(1.05 * T, 0.85 * T, 0.75 * T, '#e9e6df', 0, y0 + 10.4 * T, 0, 10); M.cyl(1.08 * T, 1.08 * T, 0.18 * T, '#6fa8d6', 0, y0 + 10.5 * T, 0, 10);
      M.cyl(0.8 * T, 1.0 * T, 0.55 * T, '#dcd8cf', 0, y0 + 11.05 * T, 0, 10);
      M.cyl(0.55 * T, 0.7 * T, 0.4 * T, '#f0ede6', 0, y0 + 11.5 * T, 0, 8);
      for (let i = 0; i < 6; i++) M.cyl(0.1 * T, 0.12 * T, 0.7 * T, i % 2 ? '#ffffff' : '#e8413a', 0, y0 + (12.05 + i * 0.7) * T, 0, 6);
      break;
    }
    case 'yeouido': { // 63빌딩 + 국회의사당 (나란히)
      const a = new THREE.Group(), AM = new Merger(); b63Building({ M: AM }); a.add(AM.build(vc())); a.position.set(-3, 0, 0); group.add(a);
      const b = new THREE.Group(), BM = new Merger(); assemblyHall({ M: BM, add: only3d(b) }); b.add(BM.build(vc())); b.position.set(3.5, 0, 0.5); group.add(b);
      break;
    }
    case 'gangnam': { // 강남 타워 + 코엑스
      const a = new THREE.Group(), AM = new Merger(); gangnamTower({ M: AM, add: only3d(a) }); a.add(AM.build(vc())); a.position.set(-2.5, 0, 0); group.add(a);
      const b = new THREE.Group(), BM = new Merger(); coexComplex({ M: BM, add: only3d(b) }); b.add(BM.build(vc())); b.position.set(3, 0, 0.5); group.add(b);
      break;
    }
    case 'buram': { // 불암산: 둥근 바위 봉우리 셋 + 숲
      for (const [x, z, r, h, c] of [[0, 0, 7, 1.0, '#a9a9a0'], [-6, 2, 5, 0.75, '#b8b5aa'], [5.5, 1.5, 5.5, 0.8, '#9fa39a']] as [number, number, number, number, string][]) {
        M.sphere(r, c, x, -r * 0.25, z, 1, h, 1);
        M.sphere(r * 0.95, '#6fae5a', x, -r * 0.45, z, 1.05, h * 0.75, 1.05); // 아래쪽 숲
      }
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; tree(group, i % 2 ? 'pine' : 'round', Math.cos(a) * 9, Math.sin(a) * 5, 1); }
      break;
    }
  }
  if (!M.empty) group.add(M.build(vc()));
  // 섬 랜드마크 조각의 재질도 같은 섬 재질 · 톤 매핑 없이
  group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m)) m.toneMapped = false; });
  return { group, tick };
}

/**
 * 조각을 만들어 목표 크기로 키운 그룹 (바닥 y 0 · 가운데 x z 0). radius = 바닥에서 차지하는 반지름(m).
 */
export function regionPiece(kind: RegionPiece): { group: THREE.Group; radius: number; tick?: (dt: number, t: number) => void } {
  const { group, tick } = buildPiece(kind);
  const box = new THREE.Box3().setFromObject(group), size = box.getSize(new THREE.Vector3());
  const s = PIECE_SIZE[kind].size / Math.max(size.x, size.y, size.z);
  const c = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group();
  inner.add(group);
  group.position.set(-c.x, -Math.min(0, box.min.y), -c.z); // 바닥 아래로 묻힌 언덕 · 산은 그대로 묻힘
  if (kind === 'namsan' || kind === 'buram') group.position.y = 0;
  inner.scale.setScalar(s);
  inner.name = `Region:${kind}`;
  inner.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: inner, radius: (Math.max(size.x, size.z) * s) / 2, tick };
}
