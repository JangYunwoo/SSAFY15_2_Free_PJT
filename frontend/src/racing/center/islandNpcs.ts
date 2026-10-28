import type * as THREE from 'three';

/**
 * 레이싱 속 사람 = 동글스울 주민 (game/npcs.js HOSTS). 패독 드라이버 · 정비사 · AI 선수 · 관중 · 피트 크루가 모두 섬 주민이다.
 * 드라이버는 섬 옷장의 레이싱 슈트(racing_suit) · 레이싱 헬멧(racing_helmet_*)을 입되, 색은 사람마다 (look.topColors · hatColors),
 * 바이저는 올려서 눈이 보이게(look.visorUp). 몸 · 얼굴 · 털 · 이름은 그 주민 그대로.
 * 섬 코드(character.js)는 레이싱 청크와 따로라 쓸 때만 불러온다 (섬에서 들어오면 이미 받아 둔 모듈).
 */
export interface RacingNpc {
  code: string;
  name: string;
  /** 이름표 색 (#rrggbb). */
  tag: string;
  /** 섬 그대로의 외형 (character.js look). */
  look: Record<string, unknown>;
}

type IslandLook = Record<string, unknown>;
interface AvatarLike { root: THREE.Object3D; joints: Record<string, THREE.Object3D>; animate(dt: number, t: number, st?: Record<string, unknown>): void; dispose(): void }

let roster: Promise<RacingNpc[]> | null = null;

/** 섬 주민 명단 (부릉 = 레이싱 센터 주인이 맨 앞). */
export function racingNpcRoster(): Promise<RacingNpc[]> {
  roster ??= import('../../game/npcs.js').then(({ HOSTS }) => {
    const all = Object.entries(HOSTS as Record<string, { name: string; tag: string; look: IslandLook }>).map(([code, h]) => ({ code, name: h.name, tag: h.tag, look: h.look }));
    return [...all.filter((n) => n.code === 'kart'), ...all.filter((n) => n.code !== 'kart')];
  }).catch((e) => { roster = null; throw e; });
  return roster;
}

/** 시드로 섞은 명단에서 n 명 (같은 시드 = 같은 사람들, 겹치지 않게 · 모자라면 되풀이). skip = 빼고 고를 code. */
export function pickNpcs(list: readonly RacingNpc[], n: number, seed: number, skip: readonly string[] = []): RacingNpc[] {
  const pool = list.filter((x) => !skip.includes(x.code));
  if (!pool.length) return [];
  const order = pool.map((x, i) => ({ x, k: hash(seed * 31 + i * 7 + 3) })).sort((a, b) => a.k - b.k).map((o) => o.x);
  return Array.from({ length: Math.max(0, n) }, (_, i) => order[i % order.length]);
}

/** 레이싱 차림: 그 주민 외형 + 레이싱 슈트 · 헬멧(바이저 올림) · 번호. 클래스 색 묶음에서 사람마다 다른 색. */
export function racingLook(base: IslandLook, seed: number, opts: { helmet?: boolean; number?: number | null; palette?: readonly [string, string][] } = {}): IslandLook {
  const pal = opts.palette ?? SUIT_PALETTE;
  const [main, trim] = pal[Math.abs(hash(seed)) % pal.length];
  const helmetMain = HELMET_COLORS[Math.abs(hash(seed * 13 + 5)) % HELMET_COLORS.length];
  return {
    ...base,
    top: 'racing_suit', topColors: [main, trim], bottom: 'pants', pants: trim,
    hat: opts.helmet === false ? 'none' : 'racing_helmet_silver', hatColors: [helmetMain === main ? trim : helmetMain, '#ffffff'], visorUp: true,
    // character.js 의 look.number 는 등판 무늬 '색'(문자열)이다 — 경기 번호를 넣으면 재질이 없는 메시가 생김 → 비움
    number: null,
    raceNumber: opts.number ?? null,
    acc: 'none', backAcc: 'none',
  };
}

/** 정비사 · 피트 크루: 사람 체형 + 슈트 + 안전 헬멧. */
export const crewLook = (base: IslandLook, seed: number, palette?: readonly [string, string][]): IslandLook => racingLook({
  ...base,
  type: 'human',
  skin: base.skin ?? base.fur ?? '#d9a77a',
}, seed, { helmet: true, palette });

/** 클래스마다 슈트 색 (자체 색 · 팀 이름 없음). */
export const CLASS_PALETTES: Record<string, readonly [string, string][]> = {
  kart: [['#ff6b4a', '#2b2f36'], ['#3fa7ff', '#ffffff'], ['#ffc93c', '#2b2f36'], ['#5ad17a', '#ffffff'], ['#b57dff', '#2b2f36']],
  gt4: [['#2f6fd0', '#ffffff'], ['#d13a33', '#1f2329'], ['#e8e8e8', '#2f6fd0'], ['#1f8a5c', '#ffffff']],
  gt3: [['#1d2128', '#f2c14e'], ['#7a1d22', '#ffffff'], ['#23344f', '#d8d8d8'], ['#3b3f46', '#ff8a3d']],
  f1: [['#15171a', '#e10600'], ['#c8102e', '#ffffff'], ['#0b3d91', '#ffd166'], ['#f26b1d', '#15171a'], ['#0e7c66', '#ffffff']],
};
const SUIT_PALETTE = CLASS_PALETTES.gt4;
const HELMET_COLORS = ['#ffffff', '#e5322d', '#2a6fd6', '#f2c014', '#1f9d55', '#15171a', '#f28c28', '#8a55d6'];

/** 섬 캐릭터 하나 (Avatar, 섬과 같은 모양 · 재질 캐시 — dispose 는 장면에서 빼기만). */
export async function npcAvatar(look: IslandLook, height = 1.7): Promise<AvatarLike> {
  const { Avatar } = await import('../../game/character.js');
  return new Avatar(look, { height }) as unknown as AvatarLike;
}

function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}
