import type { OsmData } from '../OsmScenery';
import type { TrackLayout } from '../TrackLayout';

/**
 * 3b 서울 실제 코스 (설계 5-1장). OpenStreetMap 실제 도로를 이어 만든 폐곡선 —
 * `npm run racing:seoul` (tests/racing/seoulCourses.ts) 가 shared/racing-tracks/seoul-*.json 으로 굽는다.
 * 서버(4a)도 같은 파일을 읽는다.
 */
export interface SeoulCourse {
  id: string;
  name: string;
  location: string;
  /** 지나가는 실제 도로 이름 (메뉴 · 크레딧). */
  roads: string[];
  km: number;
  roadWidth: number;
  runoff: number;
  theme: string;
  /** 닫힌 중심선 [x, z] (m, x = 동쪽, z = 남쪽), 주행 방향. 0번 = 출발선. */
  points: [number, number][];
  /** 점마다 노면 높이 (m) — 카트 블록 서킷의 8자 교차 다리 (scripts/racing-kart-circuits.mjs). 없으면 평지. */
  heights?: number[];
  /** 맵 카드에 정해 둔 값 (실제 서킷 모양 카트 코스: 축척 코너 수 · 정한 난이도). */
  card?: TrackLayout['card'];
  scenery?: OsmData;
  attribution: string;
}

/** shared/racing-tracks/maps.json — 티어별 맵 목록 · 서울 코스 메뉴 정보. */
export interface RacingMaps {
  _doc?: string;
  tiers: Record<string, string[]>;
  /** 맵 고르기 · 방 · 랭크전에 내놓는 맵 (동글스울 지도 코스). */
  offer?: Record<string, string[]>;
  /** 혼자 연습 · AI 레이스 · 아케이드에서만 더 고르는 맵 (기록 · 랭크전 · 방 없음, world/tracks casualTracks). */
  casual?: Record<string, string[]>;
  seoul: { id: string; name: string; location: string; km: number; roads: string[] }[];
}

export function seoulLayout(c: SeoulCourse): TrackLayout {
  return {
    id: c.id,
    name: c.name,
    points: c.points,
    roadWidth: c.roadWidth,
    runoff: c.runoff,
    sampleSpacing: 2.5,
    // 도심 시가지 코스: 도로 끝에 바로 벽, 둘레는 포장 (모나코처럼).
    street: true,
    theme: c.theme,
    scenery: c.scenery,
    attribution: c.attribution,
    ...(c.heights ? { heights: c.heights } : {}),
    ...(c.card ? { card: c.card } : {}),
  };
}
