// 🌱 텃밭 화면 계산 (순수 — DOM/three 없이). 폰 농장 앱과 농장섬 3D 밭이 같이 쓴다.
//  칸 상태는 서버(GET /me/farms)가 정하고, 여기서는 표시만 정한다. 남은 시간은 서버 시각 차이를 보정해 센다.
import { CROP, CROPS, FERTILIZER } from '../data/catalog.js';

// 칸(slot) → 폰 표의 [줄, 열]: 농장 빌딩 텃밭을 지금 보는 쪽(facing 'N' | 'E' | 'S' | 'W')에서 본 모양 그대로
//  빌딩 배치(farmTowerLayout.lotCell)는 0번 줄이 남쪽 · 한 줄 안 서 → 동. 폰 위쪽 = 보는 쪽(먼 쪽) · 왼쪽 = 보는 쪽 기준 왼손
export function plotCell(slot, facing = 'N') {
  const r = Math.floor(slot / 4), c = slot % 4;
  return facing === 'S' ? [r, 3 - c] : facing === 'E' ? [3 - c, 3 - r] : facing === 'W' ? [c, r] : [3 - r, c];
}

// 아이템 코드 → { name, icon, sellPrice, cropCode, role } (씨앗 · 작물 · 희귀 작물 · 비료)
export const FARM_ITEMS = Object.fromEntries([
  ...CROPS.flatMap((c) => [
    [c.seedItem, { name: `${c.name} 씨앗`, icon: '🌰', cropCode: c.code, role: 'seed', price: c.seedPrice }],
    [c.cropItem, { name: c.name, icon: c.icon, cropCode: c.code, role: 'crop', price: c.sellPrice }],
    ...(c.rare ? [[c.rare.item, { name: c.rare.name, icon: c.rare.icon || c.icon, cropCode: c.code, role: 'rare', price: c.rare.sellPrice }]] : []),
  ]),
  [FERTILIZER.item, { name: FERTILIZER.name, icon: FERTILIZER.icon, cropCode: null, role: 'fertilizer', price: FERTILIZER.price }],
]);
export const SELLABLE = Object.entries(FARM_ITEMS).filter(([, it]) => it.role === 'crop' || it.role === 'rare').map(([code, it]) => ({ code, ...it }));

/**
 * 칸 하나의 표시 상태.
 *  kind: empty(빈 흙) · sprout(심고 물 기다림 / 0단계) · growing(자라는 중) · ripe(수확 가능) · unknown(목록에서 빠진 작물)
 *  N 단계 작물이면 stage 0 → sprout, 0 < stage < N → growing, stage == N → ripe (N = 1 이면 sprout 다음 바로 ripe)
 */
export function plotState(plot) {
  if (!plot?.cropCode) return { kind: 'empty', icon: '🟫', label: '빈 흙', water: false };
  const crop = CROP[plot.cropCode];
  if (!crop || !plot.stages) return { kind: 'unknown', icon: '❔', label: '알 수 없는 작물', water: false };
  if (plot.harvestable) return { kind: 'ripe', icon: crop.icon, label: `${crop.name} 수확!`, water: false, crop };
  const kind = plot.stage === 0 ? 'sprout' : 'growing';
  return { kind, icon: kind === 'sprout' ? '🌱' : '🌿', label: `${crop.name} ${plot.stage + 1}/${plot.stages}단계`, water: !!plot.needsWater, crop };
}

/** 서버 시각 − 내 시각 (ms). 남은 시간을 내 시계로 셀 때 더한다. */
export const clockSkew = (serverTime, localNow = Date.now()) => (serverTime ? Date.parse(serverTime) - localNow : 0);

/** 농지 하나 요약: 물 필요 칸 수 · 수확 가능 칸 수 · 가장 이른 다음 단계 시각 · 가장 이른 다 자라는 시각(ms, 서버 기준) */
export function farmSummary(farm) {
  let water = 0, ripe = 0, next = null, harvest = null;
  for (const p of farm?.plots || []) {
    if (p.harvestable) ripe++;
    else if (p.needsWater) water++;
    if (p.readyAt) { const t = Date.parse(p.readyAt); if (next == null || t < next) next = t; }
    if (p.harvestAt) { const t = Date.parse(p.harvestAt); if (harvest == null || t < harvest) harvest = t; }
  }
  return { water, ripe, next, harvest };
}

/** 여러 농지 중 가장 이른 다음 단계 시각 (그때 한 번만 다시 불러온다). */
export const earliestReady = (farms) => farms.reduce((min, f) => {
  const { next } = farmSummary(f);
  return next != null && (min == null || next < min) ? next : min;
}, null);

/** 남은 ms → "1:05" · "12:00" · "1시간 3분" (0 이하는 "곧") */
export function leftText(ms) {
  if (!(ms > 0)) return '곧';
  const s = Math.ceil(ms / 1000);
  if (s >= 3600) return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 작물이 다 자라기까지 (물 한 번 준 뒤, 서버 배속 반영, 초) */
export const growSeconds = (crop, timeScale = 1) => crop.stageSeconds.reduce((sum, s) => sum + Math.max(1, Math.ceil(s / (timeScale > 0 ? timeScale : 1))), 0);

/** 초 → "9분" · "1시간 30분" · "45초" */
export function durationText(sec) {
  if (sec < 60) return `${sec}초`;
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
}

/** 받침에 맞는 조사를 붙인다: josa('상추', '을', '를') → '상추를', josa('딸기', '과', '와') → '딸기와' */
export function josa(word, withFinal, withoutFinal) {
  const c = word.charCodeAt(word.length - 1);
  const final = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (final ? withFinal : withoutFinal);
}

/**
 * 빈 칸 앞 E 에 심을 씨앗. remembered: 마지막으로 고른 작물 코드
 *  → { crop: 바로 심을 작물 | null(고르기 창), kinds: 가진 씨앗 종류 수 }
 *  고른 씨앗이 남아 있으면 그것, 아니면 한 종류만 가졌을 때 그것, 여러 종류면 고르기
 */
export function plantingSeed(inventory = {}, remembered = null) {
  const have = CROPS.filter((c) => (inventory[c.seedItem] || 0) > 0);
  const kept = have.find((c) => c.code === remembered);
  return { crop: kept || (have.length === 1 ? have[0] : null), kinds: have.length };
}

/**
 * 밭 칸 앞 E 알약 문구. hints: { fertilizers: 가진 비료 수(있으면 물을 준 칸 E = 비료 주기 → 바로 수확),
 *  inventory · seed: 가방 · 마지막으로 고른 작물 코드 (빈 칸 E 로 무엇을 심는지, 여러 종류면 R 로 바꾸기) }
 */
export function plotPrompt(plot, now, { fertilizers = 0, inventory = null, seed = null } = {}) {
  const st = plotState(plot);
  const n = `${plot.slot + 1}번 칸`;
  if (st.kind === 'empty') {
    if (!inventory) return `🌱 씨앗 심기 (${n})`;
    const { crop, kinds } = plantingSeed(inventory, seed);
    if (!crop) return kinds ? `🌱 심을 씨앗 고르기 (${n})` : `🌱 씨앗 심기 (${n})`;
    return `${crop.icon} ${josa(crop.name, '을', '를')} 심기 (${n})${kinds > 1 ? ' · R 씨앗 바꾸기' : ''}`;
  }
  if (st.kind === 'unknown') return `${n} · 알 수 없는 작물`;
  if (plot.harvestable) return `🧺 ${st.crop.name} 거두기`;
  if (plot.needsWater) return `💧 ${st.crop.name}에 물 주기`;
  if (fertilizers > 0) return `${FERTILIZER.icon} ${st.crop.name}에 ${FERTILIZER.name} 주기 · 바로 수확`;
  const left = plot.harvestAt ? leftText(Date.parse(plot.harvestAt) - now) : '';
  return `${st.crop.name} 자라는 중 · 다 자라기까지 ${left}`;
}

/**
 * 농부 보리 대사 한 줄과 선택지. state: { member, loaded, farms, inventory, now }
 *  action: 'farm'(폰 농장 앱으로 내 텃밭 보기) · 'claim'(농장 상점 창에서 텃밭 분양) · null(씨앗은 농장 상점)
 */
export function farmerLine({ member, loaded, farms = [], inventory = {}, now = Date.now() }) {
  if (!member) return { line: '텃밭 일은 로그인한 주민만 할 수 있구먼.\n로그인하고 다시 오면 밭 가꾸는 법을 알려 주지.', action: null };
  if (!loaded) return { line: '텃밭 일은 꾸준함이 제일이여.', action: 'farm' };
  if (!farms.length) return { line: '저 농장 빌딩 텃밭은 여기서도 분양해 주고 있어.\n받으면 바로 4칸짜리 밭이 생긴다구먼.', action: 'claim' };
  let water = 0, ripe = 0, planted = 0, next = null;
  for (const f of farms) for (const p of f.plots) {
    if (p.cropCode) planted++;
    if (p.harvestable) ripe++; else if (p.needsWater) water++;
    if (p.harvestAt) { const t = Date.parse(p.harvestAt); if (next == null || t < next) next = t; }
  }
  if (ripe) return { line: `다 익었어! 얼른 거둬.\n수확할 칸이 ${ripe}개 있구먼.`, action: 'farm' };
  if (water) return { line: `물 줘야 하는 칸이 ${water}개 있구먼.\n칸 앞에서 E를 누르면 물을 줄 수 있어.`, action: 'farm' };
  if (planted && next != null) return { line: `다 자라기까지 ${leftText(next - now)} 남았구먼.\n급하면 비료를 줘 봐. 바로 거둘 수 있어.`, action: 'farm' };
  const seeds = CROPS.reduce((n, c) => n + (inventory[c.seedItem] || 0), 0);
  if (!seeds) return { line: '씨앗이 없구먼.\n광장 옆 농장 상점에서 살 수 있어.', action: null };
  return { line: '씨앗을 심어 볼까?\n빈 칸 앞에서 E를 누르면 돼.', action: 'farm' };
}
