// 발표 시연 6단계: 유저가 옷가게(성수 옷가게)에 들어가면 동행 주민도 같은 가게 안에 보이고,
//  둘러보기 → 착용할 수 있는 옷 무작위 고르기 → 사는 모습 → 그 옷으로 갈아입기 → 같이 나가서 바뀐 옷으로 따라오기.
//
// - 옷은 상점 카탈로그(shared/customization.json)의 실제 아이템 id 만 쓴다. 입는 규칙은 상점과 같은 wearPatch.
// - "구매"는 연출이다: 유저 냥을 쓰지 않고, 유저 구매 API 를 대신 부르지 않고, 주민 지갑을 새로 만들지 않는다.
// - 한 번 들어올 때 한 벌만 산다. 사기 전에 나가면 옷은 그대로 (동행은 계속).
// - 새 옷 모습을 못 만들면(깨진 아이템 등) 원래 모습을 유지한다.
import { CUSTOM_ITEMS, wearPatch } from '../data/customization.js';

/** 주민이 고를 부위 (상의 · 한벌옷 · 아우터 · 모자 · 신발). 동물 주민은 상의 · 모자만 */
export const OUTFIT_SLOTS = ['top', 'onepiece', 'outer', 'hat', 'shoes'];
const ANIMAL_SLOTS = ['top', 'hat'];

/** 이 외형이 입을 수 있는 가게 옷 (보상 · 한정 · 코스튬 · 수영복 · 기본값 제외) */
export function shopOutfits(look, items = Object.values(CUSTOM_ITEMS)) {
  const slots = look?.type && look.type !== 'human' ? ANIMAL_SLOTS : OUTFIT_SLOTS;
  return items.filter((i) => slots.includes(i.slot) && !i.reward && !i.costume && !i.shop && i.category !== 'swim'
    && Number.isFinite(i.price) && i.price > 0 && !['tee', 'pants', 'none'].includes(i.id));
}

/** 무작위 한 벌: { item, look } (look = 원래 외형 + 그 옷). 고를 것이 없으면 null */
export function pickOutfit(look, rng = Math.random, items) {
  const pool = shopOutfits(look, items).filter((i) => look?.[i.slot] !== i.id);
  if (!pool.length) return null;
  const item = pool[Math.floor(rng() * pool.length)];
  return { item, look: { ...(look || {}), ...wearPatch(item.slot, item.id, look) } };
}

/** 가게 안 한 번의 방문 시간표 (초) */
export const VISIT = Object.freeze({ browse: 1.5, decide: 6, buy: 7.5 });

/**
 * 가게 안 동행 주민 (three 는 makeAvatar 로만). room = { scene, player(Object3D), halfX, halfZ, ox }
 * say(text) 로 짧은 알림. result = 산 옷 { item, look } (사기 전이면 null)
 */
export class CompanionShopVisit {
  constructor({ room, name, look, makeAvatar, say = () => {}, rng = Math.random }) {
    Object.assign(this, { room, name, look, makeAvatar, say, rng });
    this.t = 0; this.phase = 'enter'; this.result = null; this.choice = null; this.aim = null;
    this.avatar = this.spawn(look);
    if (this.avatar) { const p = room.player.position; this.avatar.root.position.set(p.x + 1.1, p.y, p.z + 0.4); }
    say(`${name} 님도 같이 들어왔어요`);
  }
  spawn(look) {
    try { const a = this.makeAvatar(look); if (a?.handProp) a.handProp.visible = false; this.room.scene.add(a.root); return a; }
    catch (e) { console.warn('가게 안 동행 주민을 만들지 못했어요', e); return null; }
  }
  clamp(p) {
    const hx = (this.room.halfX ?? 4) - 0.8, hz = (this.room.halfZ ?? 3) - 0.8, ox = this.room.ox ?? 0;
    return { x: Math.max(ox - hx, Math.min(ox + hx, p.x)), z: Math.max(-hz, Math.min(hz, p.z)) };
  }
  rack() { // 벽 쪽 옷걸이 앞 아무 데나
    const hx = (this.room.halfX ?? 4) - 1, hz = (this.room.halfZ ?? 3) - 1, ox = this.room.ox ?? 0;
    return this.rng() < 0.5 ? { x: ox + (this.rng() * 2 - 1) * hx, z: -hz } : { x: ox + (this.rng() < 0.5 ? -hx : hx), z: (this.rng() * 2 - 1) * hz };
  }
  update(dt, t) {
    this.t += dt;
    if (this.phase === 'enter' && this.t >= VISIT.browse) { this.phase = 'browse'; this.aim = this.clamp(this.rack()); }
    if (this.phase === 'browse' && this.t >= VISIT.decide) {
      this.choice = pickOutfit(this.look, this.rng);
      this.phase = this.choice ? 'decide' : 'follow';
      if (this.choice) this.say(`${this.name}: 이거 마음에 들어요! '${this.choice.item.name}'`);
    }
    if (this.phase === 'decide' && this.t >= VISIT.buy) this.buy();
    const a = this.avatar;
    if (!a) return;
    const target = this.phase === 'browse' || this.phase === 'decide' ? this.aim : this.beside();
    const dx = target.x - a.root.position.x, dz = target.z - a.root.position.z, d = Math.hypot(dx, dz);
    const moving = d > 0.15, step = Math.min(d, dt * 1.6);
    if (moving) { a.root.position.x += (dx / d) * step; a.root.position.z += (dz / d) * step; }
    const p = this.room.player.position;
    a.animate(dt, t, { moving, yaw: moving ? Math.atan2(dx, dz) : Math.atan2(p.x - a.root.position.x, p.z - a.root.position.z) });
  }
  beside() { const p = this.room.player.position; return this.clamp({ x: p.x + 1.1, z: p.z + 0.4 }); }
  /** 사는 모습 → 갈아입기 (가상 구매 · 유저 냥 그대로). 새 모습을 못 만들면 원래 모습 그대로 */
  buy() {
    if (this.result || !this.choice) return;
    this.phase = 'follow';
    const next = this.spawn(this.choice.look);
    if (!next) { this.say(`${this.name}: 앗, 이 옷은 다음에 입을게요`); return; }
    const at = this.avatar?.root.position;
    if (at) next.root.position.copy(at);
    this.avatar?.root.removeFromParent(); this.avatar?.dispose?.();
    this.avatar = next;
    this.result = this.choice;
    this.say(`${this.name} 님이 '${this.choice.item.name}'을(를) 사서 입었어요`);
  }
  dispose() { this.avatar?.root.removeFromParent(); this.avatar?.dispose?.(); this.avatar = null; }
}
