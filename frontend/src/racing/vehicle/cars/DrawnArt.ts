import * as THREE from 'three';
import { composeLook, defaultLook } from '../../../vehicle/drawing3d/look.js';
import { decodeLabels, decodeMask } from '../../../vehicle/drawing3d/meshDoc.js';

/**
 * 레이싱 리그 6b: 내가 그린 차의 "옆면 그림"(실루엣 · 영역 색 · 무늬)을 티어 차체 옆면에 입힌다.
 * 섬의 그린 탈것과 같은 합성(look.js composeLook)을 쓰고, 실루엣 밖은 투명(mask)이라 그림 모양 그대로 보인다.
 * 모양 · 충돌 · 무게는 여전히 티어 틀 — 그림은 틀 옆면 안에 비율을 지켜 맞춘다(contain).
 * 그림 좌표: u 0 = 그림 왼쪽 = 차 앞, v 0 = 위. 스티커는 넣지 않는다(스티커 이미지를 따로 받아야 함).
 */
export interface DrawnArt {
  /** 같은 그림 = 같은 열쇠 (재질 · 데칼 캐시). */
  key: string;
  /** 가로 ÷ 세로 (그림 crop 비율). */
  aspect: number;
  /** 셰이더용 (행 0 = 그림 위). */
  texture: THREE.DataTexture;
  /** F1 데칼 캔버스에 그릴 때 (브라우저에서만). */
  image: HTMLCanvasElement | null;
}

interface SavedPaint {
  width: number;
  height: number;
  edge?: number;
  regions: { id: number; color: string; soft: string }[];
  labels: number[];
  mask: number[];
}
interface SavedDrawn {
  id?: string;
  look?: unknown;
  mesh?: { aspect?: number; view?: string; paint?: SavedPaint } | null;
}

/** 저장된 그린 탈것 → 옆면 그림. 문서가 이상하면 null (색 · 무늬만 입힘). */
export function drawnArtFromSaved(v: SavedDrawn | null | undefined): DrawnArt | null {
  // 앞모습 그림(2판)은 옆면에 붙이면 이상하다 → 레이싱 외형은 색 · 무늬(Livery)만
  if (v?.mesh?.view === 'front' || v?.mesh?.view === 'both') return null;
  const p = v?.mesh?.paint;
  const aspect = v?.mesh?.aspect ?? 0;
  if (!p || !(p.width > 0 && p.height > 0) || !(aspect > 0) || !p.regions?.length) return null;
  try {
    const cells = p.width * p.height;
    const paint = { width: p.width, height: p.height, edge: p.edge ?? 0, regions: p.regions, labels: decodeLabels(p.labels, cells), mask: decodeMask(p.mask, cells) };
    const look = (v!.look as object | null) ?? defaultLook(paint);
    const px = composeLook(paint, { ...defaultLook(paint), ...look, stickers: [] }) as Uint8ClampedArray;
    for (let i = 0; i < cells; i++) px[i * 4 + 3] = paint.mask[i] ? 255 : 0;
    const texture = new THREE.DataTexture(new Uint8Array(px.buffer.slice(0)), p.width, p.height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    let image: HTMLCanvasElement | null = null;
    if (typeof document !== 'undefined') {
      image = document.createElement('canvas');
      image.width = p.width;
      image.height = p.height;
      image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), p.width, p.height), 0, 0);
    }
    return { key: `${v!.id ?? 'drawn'}|${JSON.stringify(look)}`, aspect, texture, image };
  } catch {
    return null;
  }
}
