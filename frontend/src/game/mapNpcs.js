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

// 제자리에 서 있는 주민 (1104): 걸어 다니지 않아 llmNpcs 에 없는 사람들도 지도에 같은 주민 표시로
//  - 미니 놀이 주인(아직 걸어 다니는 주민이 되지 않은 · 서 있는 자리 hostSpot) · 퀘스트 주는 주민(청과상 보리 등) · 농장섬 농부 · 말 걸 수 있는 고정 주민(시험관 등)
//  - 숨긴 자리 · 이미 걸어 다니는 주민(skip 에 든 code) · 같은 이름이 가까이 겹치면 하나만
const nameOfTalk = (label) => /^(.+?)에게 말 걸기/.exec(label || '')?.[1] || null;
export function stationaryMapDots(interactables, { skip = new Set(), nickOf = () => null } = {}) {
  const dots = [];
  for (const it of interactables || []) {
    if (!it || it.hidden || it.llm) continue;
    let code = null, name = null, x = it.x, z = it.z;
    if (it.kind === 'minigame') {
      if (!it.host || it.resident || !it.villager) continue;
      code = `host:${it.game}`; name = it.host.name;
      if (it.hostSpot) ({ x, z } = it.hostSpot);
    } else if (it.kind === 'quest') {
      if (it.npcCode && skip.has(it.npcCode)) continue;
      code = it.npcCode || `quest:${it.questCode || it.giver}`; name = it.giver || nameOfTalk(it.label);
    } else if (it.kind === 'farmNpc' || (it.kind === 'dialog' && it.tag && /에게 말 걸기$/.test(it.label || ''))) {
      name = nameOfTalk(it.label) || it.name; code = `${it.kind}:${name}`;
    } else continue;
    if (!name || !Number.isFinite(x) || !Number.isFinite(z) || skip.has(code)) continue;
    if (dots.some((d) => d.name === name && Math.hypot(d.x - x, d.z - z) < 8)) continue;
    const nick = nickOf(code) || null;
    dots.push({ code, x, z, name, nick, label: lookName(name, nick), still: true });
  }
  return dots;
}

// 지도 검색 · 초점용 장소 (mapSearch.js mapPlaces 와 같은 모양)
export const npcMapPlaces = (dots) => dots.map((d) => ({
  id: npcPlaceId(d.code), cat: NPC_PLACE_CAT, name: d.label, x: d.x, z: d.z, npc: d.code, aliases: d.nick ? [d.name, d.nick] : [d.name],
}));
