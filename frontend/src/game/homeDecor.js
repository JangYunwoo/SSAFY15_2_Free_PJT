// ============================================================
//  🎨 논현 홈데코 무늬 (shared/home-decor.json patterns) — 실내 무늬 벽지 · 바닥 · 입구 문 · 계단 · 창문
//  - 그림: public/textures/homedecor/<png>.png (scripts/paint-homedecor-pngs.mjs 로 그림) · png 에 '/' 가 있으면 textures/<png>.png (창문은 가구 창문 그림을 같이 씀)
//    바닥 · 벽지는 512px 반복 무늬 한 장 = 방에서 TILE_M 미터 · 벽판(wainscot)은 가로로만 반복 · 문 · 계단은 투명 배경 한 장
//  - 서버 응답 (들어가기 · 내 부동산): wallpaperPattern · floorPattern · door · stairs · window (id · null 이면 기본)
//  - 창문: 방에 원래 있는 창(뒷벽 · 1층 입구 벽 · 2층 앞벽)을 그 그림으로 바꿔 끼움 (가구처럼 더 거는 게 아님)
//  - 무늬 판은 빛을 받지 않는 재질 (decorMat): 실내 햇살 · 노을 보정이 연보라를 복숭아색으로 바꾸지 않게 그림 색 그대로
//  - 그림은 처음 쓸 때 한 번 불러옴. 다 오기 전에는 무늬 대표색(swatch) 한 칸으로 칠해 두었다가 바꿔 끼움
// ============================================================
import * as THREE from 'three';
import DECOR from '../../../shared/home-decor.json' with { type: 'json' };
import { basic } from './toon.js';

export { DECOR };
export const TILE_M = 1.2; // 반복 무늬 한 장이 방에서 차지하는 크기 (m) — 헤링본 판 0.6 × 0.15 · 타일 0.15
export const PARTS = ['wallpaper', 'floor', 'door', 'stairs', 'window'];
// 응답 · 집 목록에서 이 칸이 바뀌면 그 부분을 다시 그림 (색 칸 · 무늬 칸)
export const DECOR_KEYS = { wallpaper: ['wallpaper', 'wallpaperPattern'], floor: ['floor', 'floorPattern'], door: ['door'], stairs: ['stairs'], window: ['window'] };
export const patternKey = (part) => DECOR_KEYS[part].at(-1);
export const colored = (part) => DECOR_KEYS[part].length > 1;

export const patternsOf = (part) => DECOR[part]?.patterns || [];
export const patternOf = (part, id) => (id ? patternsOf(part).find((p) => p.id === id) || null : null);
export const decorImage = (png) => `${import.meta.env?.BASE_URL || '/'}textures/${png.includes('/') ? '' : 'homedecor/'}${png}.png`;
// 계단 무늬는 2층집(minLevel 단계)부터 — 서버 HomeDecorService 와 같은 조건
export const STAIRS_MIN_LEVEL = DECOR.stairs?.minLevel || 1;

// 응답 → Interior 에 넘길 무늬 { wallpaper, floor, door, stairs, window } (home-decor.json 항목 · 모르는 id 는 기본)
export function decorOf(r = {}) {
  return { wallpaper: patternOf('wallpaper', r.wallpaperPattern), floor: patternOf('floor', r.floorPattern), door: patternOf('door', r.door), stairs: patternOf('stairs', r.stairs),
    window: patternOf('window', r.window) };
}
// 창문 그림 자리 (m): 그림 한 장 크기 · 창턱 아래 끝에서 그림 가운데까지 · 창턱 윗면까지 (그림 1024px = span m)
export function windowArt(p) {
  const span = p.span || 2, sillY = p.sillY || 912, sillH = p.sillH || 60;
  return { span, center: (sillY - 512) * span / 1024, sillTop: sillH * span / 1024 };
}
// 칠한 뒤 응답에서 그 부분 칸만 (방 다시 짓기 · 집 목록 고치기)
export const decorPatch = (part, r) => Object.fromEntries(DECOR_KEYS[part].map((k) => [k, r[k] ?? null]));

const images = new Map();
function imageOf(png) {
  if (!images.has(png)) {
    const entry = { img: null, wait: null };
    entry.wait = new THREE.ImageLoader().loadAsync(decorImage(png)).then((img) => (entry.img = img), () => null);
    images.set(png, entry);
  }
  return images.get(png);
}

/** 무늬 그림 텍스처. tiled: 반복 무늬 (판의 UV 는 tileUv 로 미터 단위) · 'x' 면 가로로만 반복 (벽판) · 아니면 한 장 그대로 */
export function decorTexture(p, { tiled = false } = {}) {
  const e = imageOf(p.png), tex = new THREE.Texture();
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (tiled) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = tiled === 'x' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; }
  if (e.img) { tex.image = e.img; tex.needsUpdate = true; return tex; }
  // 오기 전: 대표색 한 칸 (투명 그림은 빈 칸) → 오면 바꿔 끼움 (크기가 달라서 GPU 쪽은 버리고 새로 올림)
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const ctx = c.getContext('2d');
  if (tiled && p.swatch) { ctx.fillStyle = p.swatch; ctx.fillRect(0, 0, 1, 1); }
  tex.image = c; tex.needsUpdate = true;
  e.wait.then((img) => { if (!img) return; tex.image = img; tex.dispose(); tex.needsUpdate = true; });
  return tex;
}

/** 그림 색 그대로 보이는 재질 (빛 · 색 보정 없음) · 문 같은 투명 그림은 alphaTest 로 테두리만 잘라 냄 */
export function decorMat(p, { tiled = false, color } = {}) {
  const m = basic({ map: p ? decorTexture(p, { tiled }) : null, ...(color && { color }), ...(p && !tiled && { alphaTest: 0.5 }) });
  m.defines = { NO_GRADE: '' };
  return m;
}

/** 판(PlaneGeometry)의 UV 를 판 위 미터 좌표 / TILE_M 로 — 판 크기와 상관없이 무늬 크기가 같고, 돌려도 비틀어지지 않음
 *  origin: 무늬가 시작하는 판 위 점 (벽은 왼쪽 아래 → 타일 줄이 바닥에서 시작) · rotation: 무늬를 돌리는 각 (라디안) */
export function tileUv(geo, { origin = [0, 0], rotation = 0 } = {}) {
  const pos = geo.attributes.position, uv = geo.attributes.uv, c = Math.cos(rotation), s = Math.sin(rotation);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - origin[0], y = pos.getY(i) - origin[1];
    uv.setXY(i, (x * c - y * s) / TILE_M, (x * s + y * c) / TILE_M);
  }
  uv.needsUpdate = true;
  return geo;
}

/** 방을 짓기 전에 그 집 무늬 그림을 미리 불러 둠 (없으면 바로 끝남) */
export function preloadDecor(decor) {
  return Promise.all(Object.values(decor || {}).filter(Boolean).flatMap((p) => [p, p.wainscot].filter(Boolean)).map((p) => imageOf(p.png).wait));
}
