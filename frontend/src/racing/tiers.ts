import data from '../../../shared/racing-tiers.json' with { type: 'json' };
import type { BodyType, CarClass } from './vehicle/catalog/specs';

/** 레이싱 리그 티어 (shared/racing-tiers.json, 설계 3장). */
export type TierId = 'silver' | 'gold' | 'platinum' | 'diamond';

/** 플레이어 주행 보조 (0..1). */
export interface TierAssist {
  /** 코너 보조: 조향 우선(제동 중 조향) + 다음 코너 속도까지 자동으로 줄임. */
  corner: number;
  /** 스핀 방지 (요 감쇠). */
  stability: number;
  /** 견인력 제어 (휠스핀 방지). */
  traction: number;
  /** ABS 항상 켬. */
  abs: boolean;
}

export interface Tier {
  id: TierId;
  name: string;
  car: string;
  body: BodyType;
  cls: CarClass;
  color: string;
  assist: TierAssist;
  /** 보조를 플레이어가 고름 (다이아: 기본 끔). */
  assistOptional: boolean;
  /** 이 클래스 기본 주행 보조 프로필 (서버가 클래스와 짝을 검사). */
  assistProfile: AssistProfileId;
  topSpeedKmh: number;
  laps: number;
  /** 사이드 브레이크 드리프트 부스트 (실버). */
  drift: boolean;
  /** 이 레이싱 레벨부터 탈 수 있음 (카트 1 → F1 가장 높음, 서버 RacingLeagueData.unlockLevel 과 같은 값). */
  unlockLevel: number;
}

/** 주행 보조 프로필 (shared/racing-tiers.json assistProfiles). F1_PRACTICE_* = 다이아 보조 고르기 mid · easy. */
export type AssistProfileId = 'KART_ASSISTED' | 'GT4_BALANCED' | 'GT3_LIMITED' | 'F1_RAW' | 'F1_PRACTICE_MID' | 'F1_PRACTICE_EASY';
export interface AssistProfile {
  id: AssistProfileId;
  tier: TierId;
  diamondAssist?: string;
  /** 코스 밖이면 몇 초 뒤 자동 복귀 (0 = 안 함, 직접 R). */
  outOfBounds: number;
  /** 잔디 · 모래에서 느리게 몇 초면 자동 복귀 (0 = 안 함, 카트 트랙 복귀 보조). */
  offTrackSlow: number;
  /** 손 조작 코너 보조 허용 (F1_RAW 는 없음). */
  handHold: boolean;
}

/** 보조 프로필 (없는 id 는 null). */
export function findAssistProfile(id: string | null | undefined): AssistProfile | null {
  return ASSIST_PROFILES.find((p) => p.id === id) ?? null;
}

export const TIERS = data.tiers as Tier[];
export const ASSIST_PROFILES: AssistProfile[] = Object.entries(data.assistProfiles)
  .filter(([id]) => !id.startsWith('_'))
  .map(([id, v]) => ({ id: id as AssistProfileId, ...(v as Omit<AssistProfile, 'id'>) }));
export const DEFAULT_TIER: TierId = 'silver';

export function findTier(id: string | null | undefined): Tier {
  return TIERS.find((t) => t.id === id) ?? TIERS.find((t) => t.id === DEFAULT_TIER)!;
}

/** 차 → 티어 (차체로 정함; 연습용 차는 다이아 보조 규칙). */
export function tierForBody(body: BodyType): Tier {
  return TIERS.find((t) => t.body === body) ?? findTier('diamond');
}

/**
 * 코너 보조 세기 → 레이싱 라인 속도 한계의 몇 배까지 허용할지 (F1 레포 `cornerAssist` 와 같은 뜻).
 * 0 = 끔, 0.9 → 0.95 (한계보다 조금 느리게 잡아 줌), 0.3 → 1.04 (넘칠 때만).
 */
export function cornerHoldShare(corner: number): number {
  return corner > 0 ? 1.08 - 0.14 * corner : 0;
}

/** 다이아 보조 고르기 (F1 레포 난이도 초보 · 중급 · 고급 값). */
export const DIAMOND_ASSISTS: { id: string; name: string; assist: TierAssist }[] = [
  { id: 'off', name: '끔', assist: { corner: 0, stability: 0, traction: 0, abs: false } },
  { id: 'mid', name: '중급', assist: { corner: 0.5, stability: 0.4, traction: 0.5, abs: false } },
  { id: 'easy', name: '초보', assist: { corner: 0.85, stability: 1, traction: 1, abs: true } },
];
