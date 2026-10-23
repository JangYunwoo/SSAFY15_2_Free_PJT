import * as THREE from 'three';

/**
 * 레이싱 리그 2b: 내가 그린 차의 색 · 무늬를 티어 차체 틀에 입힌다 (모양은 틀 그대로 — 정교한 외형은 6b).
 * 그린 차 꾸미기(look v1, `src/vehicle/drawing3d/look.js`)의 무늬 종류를 그대로 쓴다.
 * 합쳐진 차체 메시에는 UV 가 없어서, 무늬는 차 좌표(옆모습: z 앞뒤 · y 위아래)로 셰이더에서 그린다.
 */
export type PatternKind = 'stripes' | 'diagonal' | 'dots' | 'checker' | 'zigzag';
export interface Livery {
  color: number;
  accent?: number;
  pattern?: { kind: PatternKind; color: number; scale?: number } | null;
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

/** 차체 도색(바탕색과 같은 색의 도장 재질)에 무늬를 입힌다. */
export function applyPattern(root: THREE.Object3D, paintColor: number, pattern: NonNullable<Livery['pattern']>): void {
  const kind = KINDS.indexOf(pattern.kind);
  const done = new Set<THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (done.has(m) || !(m instanceof THREE.MeshPhysicalMaterial) || m.color.getHex() !== paintColor) continue;
      done.add(m);
      patch(m, kind, new THREE.Color(pattern.color), 0.28 * (pattern.scale ?? 1));
    }
  });
}

function patch(m: THREE.MeshPhysicalMaterial, kind: number, color: THREE.Color, period: number): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPatColor = { value: color };
    shader.uniforms.uPatPeriod = { value: period };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPatPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPatPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPatPos;
uniform vec3 uPatColor;
uniform float uPatPeriod;
float patOn(vec2 p) {
  vec2 c = p / uPatPeriod;
  ${[
    'return mod(floor(c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'return mod(floor(c.x + c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'return length(fract(c) - 0.5) < 0.3 ? 1.0 : 0.0;',
    'return mod(floor(c.x) + floor(c.y), 2.0) < 0.5 ? 1.0 : 0.0;',
    'float tri = abs(mod(c.x, 2.0) - 1.0) * 0.6; return mod(floor(c.y + tri), 2.0) < 0.5 ? 1.0 : 0.0;',
  ][kind]}
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPatColor, patOn(vec2(vPatPos.z, vPatPos.y)));');
  };
  m.customProgramCacheKey = () => `racing-pattern-${kind}`;
  m.needsUpdate = true;
}
