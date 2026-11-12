// 🏊 수영장 자동 갈아입기 (engine.enterWater · 회원만)
//  물가에서 E: 수영복을 안 입었고 가진 수영복이 있으면 → 입던 옷을 기억하고 수영복으로 갈아입은 뒤 물에 들어감
//  수영장 둘레(POOL_AREA_R)를 벗어나거나 건물 · 미니게임으로 가면 → 기억한 옷으로 되돌림 (서버 checkout · 가진 옷이라 냥은 안 듦)
//  어떤 수영복: 마지막에 입었거나 산 수영복 (성별 상관없음) · 없으면 가진 수영복 중 상점 순서 첫 번째
//  직접 수영복을 입고 다니는 건 그대로 (되돌리는 건 자동으로 갈아입힌 때만 · 그사이 옷을 직접 바꾸면 기억을 지움)
//  입던 옷은 브라우저에 기억 → 갈아입은 채 접속이 끊겨도 다음 접속에 수영장 밖이면 되돌림
import { CUSTOM_ITEMS, WEAR_SLOTS, BARE, isSwim, wearingSwim, tabItems, SWIM_TAB } from '../data/customization.js';

export const POOL_AREA_R = 14; // 가장 가까운 수영장 · 온탕 입구에서 이만큼 (칸) 멀어지면 원래 옷으로 (강원 수영장 데크 19 × 14)
export const AUTO_SWIM_TOAST = '👙 수영복으로 갈아입었어요 · 수영장을 나가면 원래 옷으로 돌아가요';
export const RESTORED_TOAST = '👕 원래 옷으로 갈아입었어요';

const OUTFIT_SLOTS = WEAR_SLOTS.map(([slot]) => slot);
const memory = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const read = (key) => { try { const v = memory()?.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } };
const write = (key, v) => { try { if (v == null) memory()?.removeItem(key); else memory()?.setItem(key, JSON.stringify(v)); } catch { /* 저장 못 하는 브라우저: 이번 판만 */ } };
const lastKey = (playerId) => `swimLast:${playerId}`;
const autoKey = (playerId) => `swimAuto:${playerId}`;

// 마지막에 입었거나 산 수영복 (save.js 가 입기 · 사기 · 피팅룸 구매 때 부름)
export function rememberSwim(playerId, id) {
  if (playerId && isSwim(id)) write(lastKey(playerId), id);
}

// 갈아입을 수영복: 마지막 것이 아직 있으면 그것 · 아니면 가진 수영복 중 상점 순서 첫 번째 · 없으면 null
export function pickSwim(inventory, last) {
  const owns = (id) => (inventory?.[id] || 0) > 0;
  if (last && isSwim(last) && owns(last)) return last;
  return tabItems(SWIM_TAB).find((it) => owns(it.id))?.id || null;
}

// 되돌릴 착장: 옷 부위마다 입던 것 (가진 게 아니면 기본 옷 → checkout 이 냥을 쓰지 않게) + 그려 입던 윗옷 · 거래소 디자인 윗옷
export function rememberOutfit(look, owns) {
  const outfit = {};
  for (const slot of OUTFIT_SLOTS) {
    const id = look?.[slot];
    outfit[slot] = id && id !== BARE[slot] && CUSTOM_ITEMS[id]?.slot === slot && owns(id) && !isSwim(id) ? id : BARE[slot];
  }
  return { outfit, drawnTop: look?.drawnTop || null, print: look?.print || null, shirt: look?.shirt || null };
}

export class SwimChanger {
  constructor(save) { this.save = save; this.busy = false; this.failAt = 0; }
  get id() { return this.save.data.playerId; }
  get state() { return this.id ? read(autoKey(this.id)) : null; }
  // 물가에서 E → 갈아입었으면 true (이미 입었으면 아무것도 안 하고 true)
  async change() {
    const save = this.save, look = save.data.look;
    if (wearingSwim(look)) return true;
    if (!save.member || !save.customReady || this.busy) return false;
    const id = pickSwim(save.data.inventory, read(lastKey(this.id)));
    if (!id) return false;
    this.busy = true;
    try {
      const prev = rememberOutfit(look, (x) => save.owned(x) > 0), slot = CUSTOM_ITEMS[id].slot;
      write(autoKey(this.id), { swim: id, slot, prev }); // 먼저 기억 (입는 중에 끊겨도 되돌릴 수 있게)
      const r = await save.changeLook({ [slot]: id }, 'wear');
      if (!r?.ok) { write(autoKey(this.id), null); return false; }
      return true;
    } finally { this.busy = false; }
  }
  // 원래 옷으로 (되돌렸으면 true) · 그사이 직접 다른 옷을 입었으면 기억만 지움
  async restore(now = Date.now()) {
    const st = this.state, save = this.save;
    if (!st || this.busy || !save.member || !save.customReady || now < this.failAt) return false; // 서버 옷 상태를 받기 전엔 안 봄
    if (save.data.look?.[st.slot] !== st.swim) { write(autoKey(this.id), null); return false; }
    this.busy = true;
    try {
      const r = await save.checkout(st.prev.outfit);
      if (!r?.ok) { this.failAt = now + 15000; return false; } // 서버가 안 되면 잠시 뒤 다시
      if (st.prev.drawnTop) await save.applyDrawnTop(st.prev.drawnTop);
      else if (st.prev.print) await save.wearPrint(st.prev.print, st.prev.shirt);
      write(autoKey(this.id), null);
      return true;
    } finally { this.busy = false; }
  }
  // 매 틱 (engine): 자동으로 갈아입혔고 · 물 밖이고 · 수영장 둘레 밖(또는 섬 밖 화면)이면 되돌림
  shouldRestore({ inWater, nearPool, onIsland }) {
    return !!this.state && !this.busy && !inWater && (!onIsland || !nearPool);
  }
}
