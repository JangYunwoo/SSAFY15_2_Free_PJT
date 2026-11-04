import { lookName } from './npcLooks.js';

// ============================================================
//  🗺 지도의 주민 (1025 TODO #17): 걸어 다니는 주민(llmNpcs: code → { def, npc }) → 지도 점 · 지도 검색 장소
//  - 차에 같이 타고 있는 주민은 빼고 (내 차 안이라 내 위치와 겹침), 위치를 모르면 뺀다
//  - 이름은 별명이 있으면 "콩이 (김싸피)" — 검색은 이름 · 별명 둘 다로 찾힘
// ============================================================
export const NPC_PLACE_CAT = '주민';
export const npcPlaceId = (code) => `npc:${code}`;

// residents: [code, { def, npc }] 목록 · nickOf(code) → 별명 | null
export function npcMapDots(residents, nickOf = () => null) {
  const dots = [];
  for (const [code, { def, npc } = {}] of residents || []) {
    if (!npc || !Number.isFinite(npc.x) || !Number.isFinite(npc.z) || npc.walker?.riding) continue;
    const name = def?.name || code, nick = nickOf(code) || null;
    dots.push({ code, x: npc.x, z: npc.z, name, nick, label: lookName(name, nick) });
  }
  return dots;
}

// 지도 검색 · 초점용 장소 (mapSearch.js mapPlaces 와 같은 모양)
export const npcMapPlaces = (dots) => dots.map((d) => ({
  id: npcPlaceId(d.code), cat: NPC_PLACE_CAT, name: d.label, x: d.x, z: d.z, npc: d.code, aliases: d.nick ? [d.name, d.nick] : [d.name],
}));

export function questNpcMapPlace(place, symbol) {
  if (!place.name || !Number.isFinite(place.x) || !Number.isFinite(place.z) || !['!', '?'].includes(symbol)) return null;
  return { ...place, symbol, cat: symbol === '!' ? '퀘스트 시작' : '퀘스트 완료', aliases: [...(place.aliases || []), '주민', 'NPC'] };
}

const MAIN_STORY_NPC = {
  ARRIVE_GWANGHWAMUN: 'rangi',
  MEET_KIMSSAFY: 'rangi',
  REUNION_TALK: 'rangi',
  TOUR_GWANGHWAMUN: 'rangi',
  TALK_TO_LOCAL: 'karaoke',
  RIDE_TO_BORI: 'fruit',
  TRY_DELIVERY: 'fruit',
  MEET_YUNA: 'yuna',
  TRY_MINIGAME: 'yuna',
  CONSULT_REALTOR: 'mongsil',
};

export function mainStoryMapNpc(snapshot) {
  return snapshot?.status === 'ACTIVE' ? MAIN_STORY_NPC[snapshot.currentStep] ?? null : null;
}

export function mainStoryNpcMapPlace(place, symbol = '!') {
  return questNpcMapPlace({ ...place, aliases: [...(place.aliases || []), '메인 스토리'] }, symbol);
}
