import { CAR_SPECS } from '../vehicle/catalog/specs';
import { ASSIST_PROFILES, findTier, TIERS, type AssistProfileId, type TierId } from '../tiers';

/**
 * 혼자 · 멀티 공통 레이스 준비 상태 (레이싱 센터 공통 흐름: 모드 → 클래스 → 차 → 내 디자인 → 맵).
 *
 * 정본은 다섯 가지로 나눈다 — 성능과 외형을 섞지 않는다.
 * - performanceModelId: 물리 성능 (클래스 표준. 차 id 는 모양 · 색만 다르고 성능은 클래스 안에서 같다, specs.ts)
 * - appearanceSource: 외형 (클래스 기본 · 내가 그린 차 · 보상 리버리) — 성능 · 충돌체 · 좌석은 바꾸지 않는다
 * - ownedVehicleId: 내 차(그린 탈것) 소유 확인용 id (서버 carKey `drawn:<id>`)
 * - trackId: 맵
 * - assistProfile: 주행 보조 (서버가 클래스와 짝을 검사, shared/racing-tiers.json assistProfiles)
 * 혼자와 멀티의 차이는 playType · roomId(네트워크 · 참가자)뿐이다.
 */
export type PlayType = 'solo' | 'multiplayer';
export type VehicleClass = 'kart' | 'gt4' | 'gt3' | 'f1';
export type SetupMode = 'ranked' | 'race' | 'practice' | 'arcade' | 'friendly';
export type AppearanceSource = { kind: 'class-default' } | { kind: 'drawn'; drawnId: string } | { kind: 'asset'; assetId: string } | { kind: 'reward'; rewardId: 'gold-livery' };

export interface RaceSetup {
  playType: PlayType;
  mode: SetupMode;
  tier: TierId;
  vehicleClass: VehicleClass;
  performanceModelId: string;
  /** 고른 차 모양 · 색 (같은 클래스 차, 성능은 performanceModelId). */
  carId: string;
  appearanceSource: AppearanceSource;
  ownedVehicleId: string | null;
  /** null = 서버가 정함 (랭크전 · 서버가 고르는 방). */
  trackId: string | null;
  assistProfile: AssistProfileId;
  /** AI 실력 (지금은 서버 · 레이스 기본, 랭크전 AI 는 서버 표). */
  difficulty: 'standard';
  roomId: string | null;
}

/** 공통 흐름 화면 순서: 혼자는 모드부터, 멀티는 방 목록부터. 방에 참가하면 클래스는 방이 정한다. */
export const FLOW_STEPS: Record<PlayType, readonly string[]> = {
  solo: ['mode', 'class', 'car', 'design', 'map'],
  multiplayer: ['multi', 'class', 'car', 'design', 'map'],
};

/** 공통 흐름에서 뒤로 한 단계 (참가하는 방은 클래스가 정해져 있어 차 → 방 목록). */
export function flowBack(screen: string, playType: PlayType, joining = false): string | null {
  if (screen === 'car' && joining) return 'multi';
  const steps = FLOW_STEPS[playType];
  const i = steps.indexOf(screen);
  return i > 0 ? steps[i - 1] : null;
}

const BODY_CLASS: Record<string, VehicleClass> = { kart: 'kart', gt4: 'gt4', gt3: 'gt3', f1: 'f1' };

export function classOfTier(tier: TierId): VehicleClass {
  return BODY_CLASS[findTier(tier).body] ?? 'f1';
}

/** 클래스 표준 성능 모델 id (서버가 carId 앞부분 · 클래스로 같은 것을 확인). */
export function performanceModelOf(tier: TierId): string {
  return `${classOfTier(tier)}-standard`;
}

/** 클래스 목록 (혼자 · 멀티 같은 표). */
export function classCatalog(): { tier: TierId; vehicleClass: VehicleClass; name: string; car: string; color: string; topSpeedKmh: number; assistProfile: AssistProfileId }[] {
  return TIERS.map((t) => ({ tier: t.id, vehicleClass: classOfTier(t.id), name: t.name, car: t.car, color: t.color, topSpeedKmh: t.topSpeedKmh, assistProfile: t.assistProfile }));
}

/** 클래스 차 id 목록 (연습용 차 제외, 혼자 · 멀티 같은 표). */
export function classCarIds(tier: TierId): string[] {
  const t = findTier(tier);
  return CAR_SPECS.filter((c) => c.body === t.body && c.cls === t.cls).map((c) => c.id);
}

/** 차가 그 클래스 차인지 (서버 RacingLeagueData.carFitsTier 와 같은 규칙: 차체 body 앞부분). */
export function carFitsTier(tier: TierId, carId: string): boolean {
  return carId.startsWith(`${findTier(tier).body}-`) && classCarIds(tier).includes(carId);
}

/** 그 클래스 주행 보조 프로필: 다이아만 플레이어가 고른 보조(off · mid · easy), 나머지는 클래스 고정. */
export function assistProfileFor(tier: TierId, diamondAssist = 'off'): AssistProfileId {
  const t = findTier(tier);
  if (!t.assistOptional) return t.assistProfile;
  return ASSIST_PROFILES.find((p) => p.tier === tier && p.diamondAssist === diamondAssist)?.id ?? t.assistProfile;
}

export function assistFitsTier(tier: TierId, profile: string): boolean {
  return ASSIST_PROFILES.some((p) => p.id === profile && p.tier === tier);
}

/** 센터 고른 것 → 공통 상태. */
export function buildSetup(sel: {
  mode: 'practice' | 'race' | 'ranked' | 'arcade';
  tier: TierId;
  carId: string;
  diamondAssist: string;
  trackId: string | null;
  drawnId: string | null;
  appearanceKey?: string;
  goldLivery?: boolean;
}, ctx: { playType: PlayType; roomId?: string | null; friendly?: boolean }): RaceSetup {
  const appearanceSource: AppearanceSource = sel.goldLivery && sel.tier === 'diamond' ? { kind: 'reward', rewardId: 'gold-livery' }
    : sel.appearanceKey?.startsWith('asset:') ? { kind: 'asset', assetId: sel.appearanceKey.slice(6) }
    : sel.drawnId ? { kind: 'drawn', drawnId: sel.drawnId } : { kind: 'class-default' };
  return {
    playType: ctx.playType,
    mode: ctx.playType === 'multiplayer' && ctx.friendly ? 'friendly' : sel.mode,
    tier: sel.tier,
    vehicleClass: classOfTier(sel.tier),
    performanceModelId: performanceModelOf(sel.tier),
    carId: sel.carId,
    appearanceSource,
    ownedVehicleId: appearanceSource.kind === 'asset' ? appearanceSource.assetId : sel.drawnId,
    trackId: sel.trackId,
    assistProfile: assistProfileFor(sel.tier, sel.diamondAssist),
    difficulty: 'standard',
    roomId: ctx.roomId ?? null,
  };
}

/** 조합 검사 (서버도 같은 규칙으로 다시 검사한다). 빈 배열 = 통과. */
export function validateSetup(s: RaceSetup, trackIds?: readonly string[]): string[] {
  const errors: string[] = [];
  if (!TIERS.some((t) => t.id === s.tier)) errors.push('tier');
  if (s.vehicleClass !== classOfTier(s.tier)) errors.push('vehicleClass');
  if (s.performanceModelId !== performanceModelOf(s.tier)) errors.push('performanceModelId');
  if (!carFitsTier(s.tier, s.carId)) errors.push('carId');
  if (!assistFitsTier(s.tier, s.assistProfile)) errors.push('assistProfile');
  if (s.appearanceSource.kind === 'drawn' ? s.ownedVehicleId !== s.appearanceSource.drawnId
    : s.appearanceSource.kind === 'asset' ? s.ownedVehicleId !== s.appearanceSource.assetId
    : s.ownedVehicleId !== null) errors.push('ownedVehicleId');
  if (s.appearanceSource.kind === 'reward' && s.tier !== 'diamond') errors.push('appearanceSource');
  if (s.playType === 'solo' && s.roomId) errors.push('roomId');
  if (s.trackId && trackIds && !trackIds.includes(s.trackId) && !/^(random|daily)-/.test(s.trackId)) errors.push('trackId');
  return errors;
}
