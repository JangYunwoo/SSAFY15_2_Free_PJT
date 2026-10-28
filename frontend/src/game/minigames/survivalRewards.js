import RULES from '../../../../shared/survival-rewards.json' with { type: 'json' };

import {GROWTH,GROWTH_KINDS,growthRank,dashDelay,sustainNeed} from './survivalGrowth.js';

export const REWARD_TIERS = RULES.tiers;
let nextCardId = 0;
export function rewardWeights(level) { return RULES.bands.findLast((b) => level >= b.minLevel)?.weights || RULES.bands[0].weights; }
export function rewardTier(rarity) { return REWARD_TIERS.find((t) => t.id === rarity); }
export function availableRewards(p) {
  return ['power', ...GROWTH_KINDS.filter(k=>(p[k]||0)<GROWTH.cap), ...(p.maxHp < 10 || p.hp < p.maxHp ? ['heal'] : []), ...(p.burstCount < 5 ? ['burst'] : []), ...(p.pellets < 5 ? ['pellets'] : []), ...(p.fireRate < 2.5 ? ['haste'] : []), ...(p.speed < 1.7 ? ['speed'] : []), ...['pierce','ricochet','blast'].filter((kind)=>p[kind]>0)];
}
export function rollRewards(p, level, random = Math.random) {
  const pool = availableRewards(p), weights = rewardWeights(level), cards = [];
  while (pool.length && cards.length < 3) {
    const kind = pool.splice(Math.floor(random() * pool.length), 1)[0], roll = random() * 100;
    const rarity = roll < weights[0] ? 'common' : roll < weights[0] + weights[1] ? 'rare' : 'legendary';
    cards.push({ id: `solo-${++nextCardId}`, kind, rarity, level });
  }
  if (level % 5 === 0 && cards.every((c) => c.rarity === 'common')) cards[0].rarity = 'rare';
  return cards;
}
export function rollBossRewards(p) {
  return ['pierce', 'ricochet', 'blast'].map((kind) => ({ id: `solo-${++nextCardId}`, kind, rarity: 'legendary', level: p.level, source: 'boss' }));
}
const specialGain = (card) => card.source === 'boss' ? 1 : REWARD_TIERS.findIndex((tier)=>tier.id===card.rarity)+1;
export function applyReward(p, card) {
  const tier = rewardTier(card.rarity);
  if (!tier) return false;
  if(GROWTH_KINDS.includes(card.kind)){p[card.kind]=Math.min(GROWTH.cap,(p[card.kind]||0)+specialGain(card));return true;}
  switch (card.kind) {
    case 'pierce': case 'ricochet': case 'blast': p[card.kind] = (p[card.kind] || 0) + specialGain(card); break;
    case 'power': p.damage *= 1 + tier.power; break;
    case 'heal': p.maxHp = Math.min(10, p.maxHp + tier.maxHp); p.hp = Math.min(p.maxHp, p.hp + tier.heal); break;
    case 'speed': p.speed = Math.min(1.7, p.speed + tier.speed); break;
    case 'haste': p.fireRate = Math.min(2.5, p.fireRate * (1 + tier.haste)); break;
    case 'burst': p.burstCount = Math.min(5, p.burstCount + tier.burst); p.damage *= 1 + tier.shotPower; break;
    case 'pellets': p.pellets = Math.min(5, p.pellets + tier.pellets); p.damage *= 1 + tier.shotPower; break;
    default: return false;
  }
  return true;
}
const pct = (n) => Math.round(n * 100);
export function rewardLabel(card, p) {
  const t = rewardTier(card.rarity); if (!t) return '강화';
  const rank=Math.min(GROWTH.cap,growthRank(p[card.kind])+specialGain(card));
  if(card.kind==='crit')return `🎯 치명타 Lv.${rank} · ${pct(rank*GROWTH.critChance)}% 확률로 피해 2배`;
  if(card.kind==='range')return `🚀 장거리 탄환 Lv.${rank} · 탄속 +${pct(rank*GROWTH.rangeSpeed)}% · 탄환 수명 +${pct(rank*GROWTH.rangeLife)}%`;
  if(card.kind==='dash')return `💨 기동 회피 Lv.${rank} · 회피 대기 ${dashDelay({dash:rank}).toFixed(2)}초`;
  if(card.kind==='sustain')return `💚 전투 회복 Lv.${rank} · 직접 ${sustainNeed({sustain:rank})}마리 처치마다 체력 1 회복`;
  const bonus = t.shotPower ? ` · 공격력 +${pct(t.shotPower)}%` : '';
  switch (card.kind) {
    case 'pierce': return `🎯 관통 Lv.${(p.pierce || 0) + specialGain(card)} · 최대 ${Math.min(4, (p.pierce || 0) + specialGain(card))}명 추가 관통 · 탄환 피해 보너스 +${8*specialGain(card)}%`;
    case 'ricochet': return `⚡ 도탄 Lv.${(p.ricochet || 0) + specialGain(card)} · 최대 ${Math.min(3, (p.ricochet || 0) + specialGain(card))}회 튕김 · 탄환 피해 보너스 +${4*specialGain(card)}%`;
    case 'blast': return `💥 폭발 Lv.${(p.blast || 0) + specialGain(card)} · 주변 범위 피해 · 탄환 피해 보너스 +${6*specialGain(card)}%`;
    case 'power': return `⚡ 공격력 +${pct(t.power)}%`;
    case 'burst': return `🔥 연사 수 ${p.burstCount} → ${Math.min(5, p.burstCount + t.burst)}회${bonus}`;
    case 'pellets': return `💠 동시 탄환 ${p.pellets} → ${Math.min(5, p.pellets + t.pellets)}발${bonus}`;
    case 'haste': return `⏩ 공격 속도 ${p.fireRate.toFixed(2)} → ${Math.min(2.5, p.fireRate * (1 + t.haste)).toFixed(2)}배`;
    case 'speed': return `👟 이동 속도 ${p.speed.toFixed(2)} → ${Math.min(1.7, p.speed + t.speed).toFixed(2)}배`;
    case 'heal': return `❤️ ${p.maxHp < 10 ? `최대 체력 +${Math.min(t.maxHp, 10 - p.maxHp)} · ` : ''}체력 최대 ${t.heal}칸 회복`;
    default: return '강화';
  }
}
export function rewardButton(card, player, onPick) {
  const button = document.createElement('button'); button.className = `btn survival-reward reward-${card.rarity}`;
  const badge = document.createElement('b'); badge.className = 'survival-reward-tier'; badge.textContent = `${card.source === 'boss' ? '보스 · ' : ''}${rewardTier(card.rarity)?.name || ''}`;
  const label = document.createElement('span'); label.textContent = rewardLabel(card, player);
  button.append(badge, label); button.onclick = onPick; return button;
}
