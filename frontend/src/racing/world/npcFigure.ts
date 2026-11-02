import * as THREE from 'three';

/**
 * 동글서울 주민을 수백 명 그려야 하는 곳(관중석 · 피트 크루)용 저폴리 주민 머리.
 * 섬 캐릭터(character.js Avatar)와 같은 주민 외형(look: 종류 · 털 · 피부 · 머리 · 포인트 색)을 따라
 * 큰 머리 + 종류별 귀(토끼 · 고양이 · 곰 · 강아지 · 다람쥐 · 양 · 사슴) · 사람 머리카락 + 눈 · 주둥이 · 볼을 만든다.
 * 꼭짓점 색만 쓰므로(텍스처 없음) 인스턴스 한 번에 그린다. 원점 = 목, 앞 = -Z (관중 · 크루 모양과 같은 방향).
 */
export interface NpcLookLite {
  type?: string;
  fur?: string;
  skin?: string;
  hair?: string;
  accent?: string;
  hairStyle?: string;
}

export interface FigurePart {
  geometry: THREE.BufferGeometry;
  color: number;
}

const hex = (c: string | undefined, d: number): number => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : d);

/**
 * 주민 머리 부품 (r = 머리 반지름 m, 섬 주민처럼 몸보다 크게). detail 0 = 먼 거리(귀 · 눈만 큼직하게, 면 수 적게).
 */
export function npcHeadParts(look: NpcLookLite, r = 0.17, detail: 0 | 1 = 1): FigurePart[] {
  const type = look.type ?? 'human';
  const human = type === 'human';
  const fur = hex(human ? look.skin : look.fur ?? look.skin, 0xf2c29b);
  const accent = hex(look.accent, 0xffffff);
  const hair = hex(look.hair, 0x3b2416);
  const seg = detail ? 14 : 7;
  const out: FigurePart[] = [];
  const add = (g: THREE.BufferGeometry, color: number) => out.push({ geometry: g, color });
  add(new THREE.SphereGeometry(r, seg, Math.max(5, seg - 4)).scale(1.06, 0.98, 1), fur);
  // 귀 · 머리카락 (종류별)
  if (type === 'bunny') for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * 0.24, 8, 6).scale(1, 2.6, 0.7).translate(s * r * 0.38, r * 1.35, 0.02).rotateZ(-s * 0.12), fur);
  else if (type === 'cat') for (const s of [-1, 1]) add(new THREE.ConeGeometry(r * 0.32, r * 0.5, 4).translate(s * r * 0.58, r * 0.95, 0).rotateZ(-s * 0.25), fur);
  else if (type === 'bear') for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * 0.3, 8, 6).scale(1, 1, 0.6).translate(s * r * 0.7, r * 0.78, 0), fur);
  else if (type === 'dog') for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * 0.3, 8, 6).scale(0.7, 1.5, 0.6).translate(s * r * 0.98, r * 0.12, 0.02), accent);
  else if (type === 'squirrel') for (const s of [-1, 1]) add(new THREE.ConeGeometry(r * 0.22, r * 0.42, 5).translate(s * r * 0.55, r * 1.02, 0), fur);
  else if (type === 'sheep') {
    for (let i = 0; i < (detail ? 7 : 4); i++) { const a = (i / (detail ? 7 : 4)) * Math.PI * 2; add(new THREE.SphereGeometry(r * 0.38, 7, 5).translate(Math.cos(a) * r * 0.55, r * 0.72, Math.sin(a) * r * 0.45 + r * 0.05), accent); }
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * 0.22, 6, 4).scale(1.6, 0.7, 0.6).translate(s * r * 1.02, r * 0.2, 0), fur);
  } else if (type === 'deer') {
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(r * 0.2, 6, 4).scale(1.7, 0.8, 0.6).translate(s * r * 0.95, r * 0.5, 0), fur);
      add(new THREE.CylinderGeometry(r * 0.05, r * 0.06, r * 0.6, 5).translate(s * r * 0.42, r * 1.15, 0.02), 0x8a5a33);
    }
  } else if (human) {
    // 머리카락: 정수리 · 뒤를 덮는 반구 (+ 긴 머리 · 단발은 옆 · 뒤로)
    add(new THREE.SphereGeometry(r * 1.05, seg, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, r * 0.06, r * 0.04), hair);
    if (look.hairStyle === 'long' || look.hairStyle === 'bob') add(new THREE.SphereGeometry(r * 0.98, 8, 6).scale(1.02, 0.9, 0.6).translate(0, -r * 0.3, r * 0.45), hair);
  }
  // 얼굴: 눈 둘 (어두운 점) · 동물은 주둥이(포인트 색) · 볼
  const front = -r * 0.93;
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * (detail ? 0.13 : 0.16), detail ? 8 : 5, detail ? 6 : 4).scale(0.85, 1.15, 0.5).translate(s * r * 0.36, r * 0.05, front), 0x2b1d14);
  if (!human) add(new THREE.SphereGeometry(r * 0.32, detail ? 10 : 6, detail ? 6 : 4).scale(1.1, 0.75, 0.6).translate(0, -r * 0.32, front + r * 0.08), accent);
  if (detail) for (const s of [-1, 1]) add(new THREE.SphereGeometry(r * 0.11, 6, 4).scale(1.2, 0.7, 0.4).translate(s * r * 0.62, -r * 0.2, front + r * 0.2), 0xff9fae);
  if (!human && detail) add(new THREE.SphereGeometry(r * 0.09, 6, 4).translate(0, -r * 0.18, front - r * 0.08), 0x3a2618);
  return out;
}

/** 쉬운 비교 · 테스트: 그 종류 머리에 귀(또는 머리카락)가 있는지 · 눈이 앞에 둘인지. */
export function describeHead(look: NpcLookLite): { parts: number; eyes: number } {
  const parts = npcHeadParts(look);
  const eyes = parts.filter((p) => p.color === 0x2b1d14).length;
  parts.forEach((p) => p.geometry.dispose());
  return { parts: parts.length, eyes };
}
