/**
 * 동글서울 그림체 레이스의 맵별 분위기: 동글서울 장소 하나를 테마로 (거리 · 벚꽃길 · 한강공원 · 서울숲 · 농장섬 · 남산 단풍길 · 바다 방파제 도로).
 * 테마가 정하는 것: 잔디색 · 나무 종류와 색 · 길가 소품 · 관중 셔츠 · 출발 아치 풍선 색 (+ 바다 테마는 하늘 · 해 · 바다 꾸미기, world/seaCoast).
 * 동글서울 코스는 구(용산 · 강남 …)로, 서울 시가지 · 실제 서킷은 장소 성격으로, 랜덤 · 오늘의 서킷은 시드로 고른다.
 */
export type DecorKind = 'lamp' | 'bench' | 'planter' | 'stall' | 'cart' | 'gumball' | 'flowers' | 'lantern' | 'petals' | 'pond' | 'crops' | 'hay' | 'fence' | 'can' | 'leaves' | 'bush';

export interface IslandTheme {
  id: string;
  /** 장소 이름 (HUD · 로그용). */
  name: string;
  grass: number;
  /** 나무: [종류(game/city.js treeGeometry), 비율, 색 입히기(없으면 그대로)] */
  trees: [kind: string, weight: number, tints?: number[]][];
  /** 숲이 적은 맵에 더 심는 나무 수 (km 당). */
  treesPerKm: number;
  /** 길가 소품과 비율. */
  decor: [DecorKind, number][];
  shirts: number[];
  balloons: number[];
  /** 바다 방파제 도로 (world/seaCoast): 땅 · 건물 · 숲 대신 바다 · 난간 · 화단 · 가로등 · 나무 부두, 코너 바깥 난간을 넓힘. */
  coast?: boolean;
  /** 하늘 · 빛을 섬 낮 하늘 대신 이 값으로 (world/Environment). */
  sky?: IslandSky;
}

export interface IslandSky {
  top: string; mid: string; horizon: string; fog: string;
  sun: string; sunIntensity: number; sunOffset: [number, number, number];
  hemiSky: string; hemiGround: string; hemi: number;
}

export const ISLAND_THEMES: Record<string, IslandTheme> = {
  street: {
    id: 'street', name: '성수 · 홍대 거리', grass: 0x8fcf5c,
    trees: [['round', 3], ['ginkgo', 1]], treesPerKm: 60,
    decor: [['lamp', 3], ['planter', 3], ['stall', 2], ['cart', 1], ['gumball', 1], ['bench', 2]],
    shirts: [0xff9eb5, 0xffd97a, 0x8fcff2, 0xc9b2ff, 0xfff1d8],
    balloons: [0xff8fa3, 0xffd166, 0x7fd0ee, 0xc3a6ff, 0xffffff],
  },
  blossom: {
    id: 'blossom', name: '석촌호수 벚꽃길', grass: 0x9ad66a,
    trees: [['maple', 5], ['round', 1]], treesPerKm: 120,
    decor: [['lantern', 3], ['petals', 4], ['bench', 2], ['flowers', 2]],
    shirts: [0xff9eb5, 0xffc2d4, 0xfff1d8, 0xc9b2ff, 0xffffff],
    balloons: [0xff8fa3, 0xffc2d4, 0xffffff, 0xf49aa8, 0xc3a6ff],
  },
  river: {
    id: 'river', name: '한강공원', grass: 0x8fd468,
    trees: [['round', 2], ['pine', 1]], treesPerKm: 70,
    decor: [['pond', 1], ['flowers', 2], ['bench', 2], ['lamp', 2], ['bush', 1]],
    shirts: [0x8fcff2, 0x9be0b0, 0xffd97a, 0xffffff, 0x7fd0ee],
    balloons: [0x7fd0ee, 0xffd23f, 0xffffff, 0x9be08a, 0x5fc8e8],
  },
  park: {
    id: 'park', name: '서울숲', grass: 0x86cc58,
    trees: [['round', 2], ['pine', 2], ['ginkgo', 1]], treesPerKm: 160,
    decor: [['flowers', 3], ['bush', 3], ['bench', 2], ['lamp', 1]],
    shirts: [0x9be0b0, 0xffd97a, 0x8fcff2, 0xffb98a, 0xfff1d8],
    balloons: [0x9be08a, 0xffd166, 0x7fd0ee, 0xff8fa3, 0xffffff],
  },
  farm: {
    id: 'farm', name: '농장섬', grass: 0xb3d86a,
    trees: [['round', 3]], treesPerKm: 50,
    decor: [['crops', 4], ['hay', 2], ['fence', 3], ['can', 1]],
    shirts: [0xffd97a, 0x9be0b0, 0xffb98a, 0xfff1d8, 0xff9eb5],
    balloons: [0xffd166, 0x9be08a, 0xff8a5c, 0xffffff, 0xe8413a],
  },
  autumn: {
    id: 'autumn', name: '남산 단풍길', grass: 0xb9cf6a,
    trees: [['ginkgo', 3], ['round', 3, [0xffa060, 0xff7a5a, 0xffc070]], ['pine', 1]], treesPerKm: 120,
    decor: [['leaves', 4], ['bench', 2], ['lamp', 2], ['lantern', 1]],
    shirts: [0xffb98a, 0xffd97a, 0xff9eb5, 0xfff1d8, 0xe8a070],
    balloons: [0xff8a5c, 0xffd166, 0xf2c14e, 0xffffff, 0xe8743c],
  },
  sea: {
    id: 'sea', name: '해 질 녘 바다 방파제 도로', grass: 0x7fbf5a,
    trees: [], treesPerKm: 0, decor: [],
    shirts: [0xff9eb5, 0xffd97a, 0x8fcff2, 0xc9b2ff, 0xfff1d8],
    balloons: [0xffb3c7, 0xffd08a, 0xc9b2ff, 0xffffff, 0x8fe0e0],
    coast: true,
    sky: {
      top: '#b9a6ec', mid: '#f4b3cb', horizon: '#ffd3a6', fog: '#f6c6c6',
      sun: '#ffcf9e', sunIntensity: 1.9, sunOffset: [-110, 48, 70],
      hemiSky: '#f6e0f2', hemiGround: '#6fb9c2', hemi: 1.7,
    },
  },
};

const ORDER = ['street', 'blossom', 'river', 'park', 'farm', 'autumn'];

/** 동글서울 코스 구 · 서울 시가지 코스 · 실제 서킷 → 테마. 없으면 id 해시. */
const BY_KEY: [RegExp, string][] = [
  [/kart-nowon/, 'sea'], // 노원 카트 블록 서킷 = 바다 위 방파제 해안 도로 (노원 F1 · GT3 코스는 아래 농장섬)
  [/yongsan|cityhall|madrid/, 'street'],
  [/gangnam|jamsil|suzuka|shanghai/, 'blossom'],
  [/gwangjin|yeouido|banpo|monaco|baku|singapore|miami|jeddah|yasmarina|zandvoort/, 'river'],
  [/seocho|spa|silverstone|montreal|melbourne|saopaulo/, 'park'],
  [/nowon|austin|mexicocity|budapest|sakhir|lusail/, 'farm'],
  [/namsan|seongbuk|monza|catalunya|spielberg|lasvegas/, 'autumn'],
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function islandThemeFor(trackId: string | null | undefined): IslandTheme {
  const id = (trackId ?? '').toLowerCase();
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('theme') : null; // 개발용 &theme=farm
  if (q && ISLAND_THEMES[q]) return ISLAND_THEMES[q];
  for (const [re, t] of BY_KEY) if (re.test(id)) return ISLAND_THEMES[t];
  return ISLAND_THEMES[ORDER[hash(id) % ORDER.length]]; // 랜덤 · 오늘의 서킷 · 나머지: id(시드 · 날짜 포함)로
}
