import { creationApi } from '../api/creationApi.js';

// ============================================================
//  내가 만든 것 보관 (그림 초안 · 총 그림 · 카트 서킷)
//  회원은 서버(player_creations)에 저장. 손님은 로그인하지 않았으니 이번 판 메모리에만 (새로고침하면 처음부터)
//  브라우저 저장소에는 두지 않음 — save.js · prefs.js 와 같은 원칙
//  item 모양: { slot, name, data, updatedAt }  (최근 고친 순)
// ============================================================
const LIMITS = { drawing: 20, 'kart-circuit': 1 };
const guests = new Map(); // `${kind}` → [item] (손님 한 명 = 이 탭)

const isMember = (player) => !!(player?.member && player?.id);
const guestList = (kind) => { if (!guests.has(kind)) guests.set(kind, []); return guests.get(kind); };

export const creations = {
  async list(player, kind) {
    if (!isMember(player)) return guestList(kind).map((it) => ({ ...it }));
    return (await creationApi.list(kind)).items || [];
  },
  async put(player, kind, slot, name, data) {
    if (kind === 'blaster') throw new Error('총 그림은 더 이상 저장할 수 없습니다.');
    if (isMember(player)) return creationApi.put(kind, slot, name, data);
    const item = { slot, name, data, updatedAt: new Date().toISOString() };
    const list = [item, ...guestList(kind).filter((it) => it.slot !== slot)].slice(0, LIMITS[kind] || 1);
    guests.set(kind, list);
    return { ...item };
  },
  async remove(player, kind, slot) {
    if (isMember(player)) return creationApi.remove(kind, slot);
    guests.set(kind, guestList(kind).filter((it) => it.slot !== slot));
  },
  // 손님에서 회원으로 바뀌는 등 이번 탭의 손님 보관을 비울 때 (테스트에서도 씀)
  clearGuest() { guests.clear(); },
};
