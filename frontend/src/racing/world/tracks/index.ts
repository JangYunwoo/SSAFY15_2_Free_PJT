import VALIDATED from '../../../../../shared/racing-tracks/validated.json';
import MAPS from '../../../../../shared/racing-tracks/maps.json';
import type { TierId } from '../../tiers';
import type { OsmData } from '../OsmScenery';
import { parseDailyTrackId, parseRandomTrackId, TRACK_RULES } from '../TrackGenerator';
import { applyCircuitSpecifics, DEMO_TRACK, FAMOUS_STANDS, FERRIS_WHEELS, parseTumCsv, PIT_LANE, PIT_SIDE, type TrackLayout } from '../TrackLayout';
import { CIRCUITS } from './circuits';
import { seoulLayout, type RacingMaps, type SeoulCourse } from './seoul';

export interface TrackEntry {
  id: string;
  name: string;
  location: string;
  /** Approximate real lap length, for the menu. */
  lengthKm: number;
  /** Loaded on demand (own chunks), so only the chosen circuit is downloaded. */
  load(): Promise<TrackLayout>;
}

// Lazy loaders for every data file; a missing optional file (e.g. no OSM
// scenery fetched yet) simply means "not available".
const files = import.meta.glob<string>(['./data/*.{csv,json}', '!./data/*_raceline.csv'], { query: '?raw', import: 'default' });
const loadFile = async (name: string): Promise<string | null> => {
  const loader = files[`./data/${name}`];
  return loader ? loader() : null;
};

/** Real circuit from TUMFTM centerline + racing line + OpenStreetMap surroundings. */
function realCircuit(id: string, name: string, location: string, lengthKm: number, file: string): TrackEntry {
  return {
    id,
    name,
    location,
    lengthKm,
    load: async () => {
      // The dataset's racing line is for the real road width; the game computes its own.
      const [csv, osm, mintime, woods, elev, marks, teamLines] = await Promise.all([
        loadFile(`${file}.csv`),
        loadFile(`${file}_osm.json`),
        loadFile(`${file}_mintime.json`),
        loadFile(`${file}_woods.json`),
        loadFile(`${file}_elev.json`),
        file === 'Monaco' ? loadFile(`${file}_landmarks.json`) : Promise.resolve(null),
        loadFile(`${file}_teamlines.json`),
      ]);
      if (!csv) throw new Error(`Missing track data: ${file}.csv`);
      const layout = parseTumCsv(id, name, csv);
      applyCircuitSpecifics(layout);
      layout.pitSide = PIT_SIDE[id];
      layout.pitLane = PIT_LANE[id];
      layout.stands = FAMOUS_STANDS[id];
      layout.ferrisWheel = FERRIS_WHEELS[id];
      if (marks) {
        const m = JSON.parse(marks) as { seaLevel: number | null; sea?: number[]; casino?: [number, number] | null };
        layout.sea = seaFrom(m);
        // The Casino de Monte-Carlo is built by hand (MonacoDressing): keep OSM's box off its square.
        if (m.casino) layout.clearings = [[m.casino[0], m.casino[1], 42]];
      }
      if (elev) layout.heights = (JSON.parse(elev) as { heights: number[] }).heights;
      if (mintime) layout.minTimeLine = (JSON.parse(mintime) as { path: [number, number][] }).path;
      if (teamLines) layout.teamLines = JSON.parse(teamLines) as TrackLayout['teamLines'];
      if (osm) {
        layout.scenery = JSON.parse(osm) as OsmData;
        if (woods) layout.scenery.woods = JSON.parse(woods) as OsmData['woods'];
        layout.attribution += ' · Scenery © OpenStreetMap contributors (ODbL)';
      }
      return layout;
    },
  };
}

function seaFrom(m: { seaLevel: number | null; sea?: number[] }): TrackLayout['sea'] {
  if (m.seaLevel === null || !m.sea) return undefined;
  const polygon: [number, number][] = [];
  for (let i = 0; i + 1 < m.sea.length; i += 2) polygon.push([m.sea[i], m.sea[i + 1]]);
  return { level: m.seaLevel, polygon };
}

export const TRACKS: TrackEntry[] = [
  { id: 'test', name: 'Test Circuit', location: 'web-sim-lab', lengthKm: 1.2, load: async () => DEMO_TRACK },
  ...Object.entries(CIRCUITS).map(([id, c]) => realCircuit(id, c.name, c.location, c.lengthKm, c.file)),
];

/** 3b 서울 실제 코스 (shared/racing-tracks/seoul-*.json, 코스마다 따로 받는다). */
const seoulFiles = import.meta.glob<SeoulCourse>('../../../../../shared/racing-tracks/seoul-*.json', { import: 'default' });
export const SEOUL_TRACKS: TrackEntry[] = (MAPS as RacingMaps).seoul.map((c) => ({
  id: c.id,
  name: c.name,
  location: c.location,
  lengthKm: c.km,
  load: async () => {
    const loader = Object.entries(seoulFiles).find(([path]) => path.endsWith(`/${c.id}.json`))?.[1];
    if (!loader) throw new Error(`Missing Seoul course: ${c.id}`);
    return seoulLayout(await loader());
  },
}));

/** 티어별 실제 맵 (설계 3장): 실버 · 골드 = 서울 코스, 플래티넘 = 짧은 F1 서킷 8, 다이아 = F1 서킷 전부. */
/**
 * 그 티어(클래스) 실제 맵: maps.json 목록 중 노출 검증(shared/racing-tracks/validated.json — 화면 없이 그 클래스 차가
 * 불러오기 · 출발 · 체크포인트 · 랩 완주)을 통과한 맵만. 서버(RacingLeagueData)도 같은 표로 기록 맵을 정한다.
 */
export function tierTracks(tier: TierId): TrackEntry[] {
  const ok = new Set((VALIDATED as { tiers: Record<string, string[]> }).tiers[tier] ?? []);
  const ids = ((MAPS as RacingMaps).tiers[tier] ?? []).filter((id) => ok.has(id));
  return ids.map((id) => SEOUL_TRACKS.find((t) => t.id === id) ?? TRACKS.find((t) => t.id === id)).filter((t): t is TrackEntry => !!t);
}

/** 맵 고르기 · 방 맵 · 랭크전에 내놓는 맵 (maps.json offer: 동글서울 지도 코스, 검증 통과분). 지난 기록 맵은 tierTracks. */
export function offeredTracks(tier: TierId): TrackEntry[] {
  const offer = new Set((MAPS as RacingMaps).offer?.[tier] ?? []);
  const list = tierTracks(tier).filter((t) => offer.has(t.id));
  return list.length ? list : tierTracks(tier);
}

/**
 * 혼자 연습 · AI 레이스 · 아케이드에서 고를 수 있는 맵 = offer + maps.json casual (다른 클래스 코스, 예: 카트 블록 서킷을 투어링 · GT3 · F1 로).
 * casual 은 기록 · 랭크전 · 방 맵이 아니다 (서버 refs 가 없어 기록하지 않음).
 */
export function casualTracks(tier: TierId): TrackEntry[] {
  const list = offeredTracks(tier);
  const extra = ((MAPS as RacingMaps).casual?.[tier] ?? []).filter((id) => !list.some((t) => t.id === id));
  return [...list, ...extra.map((id) => SEOUL_TRACKS.find((t) => t.id === id)).filter((t): t is TrackEntry => !!t)];
}

/** 그 클래스로 기록하는 맵인지 (tierTracks · 서버 RacingLeagueData 와 같은 표). */
export function isRecordTrack(tier: TierId, id: string): boolean {
  return tierTracks(tier).some((t) => t.id === id);
}

/** Circuits offered in the menu: every real circuit, in calendar order (the test track stays reachable by URL, ?track=test). */
export const FEATURED_TRACKS: TrackEntry[] = TRACKS.filter((t) => t.id !== 'test');

export function findTrack(id: string | null | undefined): TrackEntry {
  return (id && generatedTrack(id)) || (SEOUL_TRACKS.find((t) => t.id === id) ?? TRACKS.find((t) => t.id === id) ?? TRACKS[0]);
}

/** 3a 랜덤 맵 `random-<tier>-<seed>` · 오늘의 서킷 `daily-<tier>-<YYYY-MM-DD>` (시드로 만든다, world/TrackGenerator). */
function generatedTrack(id: string): TrackEntry | null {
  const random = parseRandomTrackId(id);
  const daily = random ? null : parseDailyTrackId(id);
  const tier = random?.tier ?? daily?.tier;
  if (!tier) return null;
  const [lo, hi] = TRACK_RULES[tier].km;
  return {
    id,
    name: random ? `랜덤 서킷 #${random.seed}` : '오늘의 서킷',
    location: random ? '랜덤 맵' : daily!.date,
    lengthKm: (lo + hi) / 2,
    load: async () => (await import('./random')).loadGeneratedLayout(id).then((l) => l!),
  };
}

/** 메뉴 배경용 중심선만 (실제 서킷은 CSV 하나만 받고 주변 건물 · 숲은 안 받음). */
export async function loadOutline(id: string): Promise<[number, number][]> {
  const c = CIRCUITS[id];
  if (c) {
    const csv = await loadFile(`${c.file}.csv`);
    if (csv) return parseTumCsv(id, c.name, csv).points;
  }
  return (await findTrack(id).load()).points;
}
