import * as THREE from 'three';
import type { DrawnArt } from './DrawnArt';

/**
 * 레이싱 리그 2b: 내가 그린 차의 색 · 무늬를 티어 차체 틀에 입힌다. 6b: 그린 옆모습(DrawnArt)도 틀 옆면에 (모양 · 충돌은 틀 그대로).
 * 그린 차 꾸미기(look v1, `src/vehicle/drawing3d/look.js`)의 무늬 종류를 그대로 쓴다.
 * 합쳐진 차체 메시에는 UV 가 없어서, 무늬는 차 좌표(옆모습: z 앞뒤 · y 위아래)로 셰이더에서 그린다.
 */
export type PatternKind = 'stripes' | 'diagonal' | 'dots' | 'checker' | 'zigzag';
export interface Livery {
  color: number;
  accent?: number;
  pattern?: { kind: PatternKind; color: number; scale?: number } | null;
  /** 6b: 그린 차 옆면 그림 (실루엣 · 영역 색 · 무늬). */
  art?: DrawnArt | null;
}

const KINDS: PatternKind[] = ['stripes', 'diagonal', 'dots', 'checker', 'zigzag'];
const hexNum = (s: unknown): number | null => (typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? parseInt(s.slice(1), 16) : null);

/**
 * 그린 탈것 look → 차체 색: 가장 넓은 영역 색(바탕) · 두 번째 색(장식) · 무늬.
 * `areas` = 영역 id → 칸 수 (모르면 영역 순서대로).
 */
export function liveryFromLook(look: { regions?: Record<string, string>; pattern?: { kind?: string; color?: string; scale?: number } | null } | null | undefined, areas?: Record<string, number>): Livery | null {
  const entries = Object.entries(look?.regions ?? {}).filter(([, c]) => hexNum(c) !== null);
  if (!entries.length) return null;
  if (areas) entries.sort(([a], [b]) => (areas[b] ?? 0) - (areas[a] ?? 0));
  const color = hexNum(entries[0][1])!;
  const accent = entries[1] ? hexNum(entries[1][1])! : undefined;
  const p = look?.pattern;
  const pc = hexNum(p?.color);
  const pattern = p && KINDS.includes(p.kind as PatternKind) && pc !== null ? { kind: p.kind as PatternKind, color: pc, scale: p.scale ?? 1 } : null;
  return { color, accent, pattern };
}

/** 영역 번호 지도(RLE `[값, 개수, …]`) → 영역별 칸 수. */
export function regionAreas(runs: number[] | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; runs && i + 1 < runs.length; i += 2) out[String(runs[i])] = (out[String(runs[i])] ?? 0) + runs[i + 1];
  return out;
}


/** 차체 도색(바탕색과 같은 색의 도장 재질)에 무늬 · 옆면 그림(6b)을 입힌다. */
export function applyLook(root: THREE.Object3D, paintColor: number, livery: Pick<Livery, 'pattern' | 'art'>): void {
  const pattern = livery.pattern ?? null, art = livery.art ?? null;
  if (!pattern && !art) return;
  const kind = pattern ? KINDS.indexOf(pattern.kind) : -1;
  // 그림을 맞출 옆면 상자: 이 도장 재질을 쓰는 메시들의 (메시 좌표) 상자 — 셰이더의 position 과 같은 좌표
  const box = new THREE.Box3(), part = new THREE.Box3();
  const mats = new Set<THREE.MeshPhysicalMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!(m instanceof THREE.MeshPhysicalMaterial) || m.color.getHex() !== paintColor) continue;
      mats.add(m);
      mesh.geometry.computeBoundingBox();
      box.union(part.copy(mesh.geometry.boundingBox!));
    }
  });
  if (!mats.size) return;
  const fit = art ? artRect(box, art.aspect) : null;
  for (const m of mats) patch(m, kind, pattern ? new THREE.Color(pattern.color) : null, 0.28 * (pattern?.scale ?? 1), art, fit);
}


/**
 * 옆면 상자 안에 그림 비율을 지켜 넣은 사각형 (z0, y0, 길이, 높이). 차 앞이 −z: 그림 왼쪽(앞)이 z0 쪽.
 * 바닥 12% · 위 8% 는 비움(바퀴 아래 · 지붕 모서리), 앞뒤는 4% 여백.
 */
export function artRect(box: THREE.Box3, aspect: number): THREE.Vector4 {
  const len = (box.max.z - box.min.z) * 0.92, y0 = box.min.y + (box.max.y - box.min.y) * 0.12;
  const hgt = (box.max.y - box.min.y) * 0.8;
  let w = len, h = len / aspect;
  if (h > hgt) { h = hgt; w = h * aspect; }
  const z0 = (box.min.z + box.max.z) / 2 - w / 2;
  return new THREE.Vector4(z0, y0 + (hgt - h) / 2, w, h);
}

function patch(m: THREE.MeshPhysicalMaterial, kind: number, color: THREE.Color | null, period: number, art: DrawnArt | null, fit: THREE.Vector4 | null): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPatColor = { value: color ?? new THREE.Color() };
    shader.uniforms.uPatPeriod = { value: period };
    shader.uniforms.uArt = { value: art?.texture ?? null };
    shader.uniforms.uArtRect = { value: fit ?? new THREE.Vector4(0, 0, 1, 1) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPatPos;\nvarying vec3 vPatNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPatPos = position;\nvPatNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPatPos;
varying vec3 vPatNormal;
uniform vec3 uPatColor;
uniform float uPatPeriod;
${art ? 'uniform sampler2D uArt;\nuniform vec4 uArtRect;' : ''}
float patOn(vec2 p) {
  vec2 c = p / uPatPeriod;
  ${[
    'return 0.0;',
    'return mod(floor(c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'return mod(floor(c.x + c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'return length(fract(c) - 0.5) < 0.3 ? 1.0 : 0.0;',
    'return mod(floor(c.x) + floor(c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'float tri = abs(mod(c.x, 2.0) - 1.0) * 0.6; return mod(floor(c.y + tri), 2.0) < 0.5 ? 1.0 : 0.0;',
  ][kind + 1]}
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, uPatColor, patOn(vec2(vPatPos.z, vPatPos.y)));
${art ? `{
  // 옆면(법선이 좌우로 누운 면)에만: 그림 사각형 안 · 실루엣 안(알파)이면 그림 색
  vec2 uvA = vec2((vPatPos.z - uArtRect.x) / uArtRect.z, 1.0 - (vPatPos.y - uArtRect.y) / uArtRect.w);
  float inside = step(0.0, uvA.x) * step(uvA.x, 1.0) * step(0.0, uvA.y) * step(uvA.y, 1.0);
  vec4 a = texture2D(uArt, clamp(uvA, 0.0, 1.0));
  float side = smoothstep(0.45, 0.75, abs(normalize(vPatNormal).x));
  diffuseColor.rgb = mix(diffuseColor.rgb, a.rgb, a.a * inside * side);
}` : ''}`);
  };
  m.customProgramCacheKey = () => `racing-look-${kind}-${art ? 'art' : 'plain'}`;
  m.needsUpdate = true;
}
