import '../racing.css'; // .racing-root 전체 화면 레이어 (세션을 아직 안 불렀어도 센터가 쓰므로 여기서도)
import './center.css';
import type * as THREE from 'three';
import type { RaceResult, RacingSession } from '../core/RacingSession';
import { playerLabel } from '../core/playerName';
import { QUALITY_OPTIONS, readTier, saveTier, type QualityTier } from '../performance/Quality';
import { CARS, customCar, findCar, type CarDefinition } from '../vehicle/cars';
import { casualTracks, isRecordTrack, offeredTracks, tierTracks } from '../world/tracks';
import { dailyTrackId, kstDate, randomTrackId, TRACK_RULES } from '../world/TrackGenerator';
import { DIAMOND_ASSISTS, findTier, TIERS, type AssistProfileId, type TierId } from '../tiers';
import { adjustStat, drivingPreset, DRIVING_PRESETS, loadBuild, mergeBuilds, recommendStats, saveBuild, shapeOfMesh, STAT_DEFS, STAT_RULES, type CarBuild, type DrawnShape, type DrivingPresetId, type StatId, type Stats } from '../stats';
import { loadSeedPool } from '../world/tracks/random';
import { racingLeagueApi } from '../../api/racingLeagueApi.js';
import { npcOnboarding } from '../../game/npcOnboarding.js';
import { randomId } from '../../lib/secureCrypto.js';
import { liveryFromLook, regionAreas, type Livery } from '../vehicle/cars/Livery';
import { drawnArtFromSaved } from '../vehicle/cars/DrawnArt';
import { racingRoomApi } from '../../api/racingRoomApi.js';
import { CircuitBackdrop } from './CircuitBackdrop';
import { CarPreview, CarThumbs, type PreviewView } from './CarPreview';
import { BAR_LABELS, classModels, modelOfCar, type BarId, type VehicleModel } from './vehicleCatalog';
import { PaddockScene, type PaddockView } from './PaddockScene';
import { setTrailerEnabled, trailerEnabled } from './trailerPlan';
import { CLASS_PALETTES, pickNpcs, racingLook, racingNpcRoster } from './islandNpcs';
import type { NpcLookLite } from '../world/npcFigure';
import { loadGtModels } from '../vehicle/cars/GltfGtVisual';
import { loadF1Model } from '../vehicle/cars/GltfF1Visual';
import type { RoomClient, RoomPlayer, RoomView } from '../net/RoomClient';
import { racingFlow, type RacingFlow } from '../flags';
import TRACK_INFO from '../../../../shared/racing-tracks/trackinfo.json';
import REWARD_RULES from '../../../../shared/racing-rewards.json';
import { copyText, roomCodeFrom, roomInvite } from './roomCode';
import { fitUnlockedTier, isTierUnlocked, lockLabel, nextUnlock, unlockLevel, unlockNotice, type UnlockContext } from '../unlocks';
import { withAgentDrivers } from './agentSeats';
import { isCustomRacingLookKey, racingAssetLooks, racingLookKey } from './ownedLooks.js';
import { parseRacingAction } from './racingAction.js';
import { applyVehicleAppearance, instantiateVehicleModel } from '../../game/vehicleAppearance.js';
import { assistProfileFor, buildSetup, classCarIds, classCatalog, classOfTier, flowBack, type PlayType, type RaceSetup } from './raceSetup';

/**
 * 레이싱 센터: 섬에서 들어오는 레이싱 리그 전용 화면 (1단계).
 *
 * 한 번에 한 화면(전체 화면 패널)만 보인다 — 홈 → 모드 → 차 → 맵 → 설정 → 로딩 → 레이스 → 결과 → 홈.
 * Esc 는 한 단계 뒤로(홈에서 Esc = 섬으로). 레이스 중 Esc 는 `RacingSession` 이 받아 `onExit` 로 돌려준다.
 * 고르는 항목은 F1 레포 `ui/Menu.ts` 의 `MenuSelection`(차 · 서킷 · 상대 수 · 랩) 그대로, 앞에 홈 · 모드를 붙였다.
 * 차는 티어(실버 카트 · 골드 세단 · 플래티넘 스포츠카 · 다이아 F1)를 먼저 고르고 그 티어 차 중에서(2a). 맵은 몬차 · 랜덤 맵(시드) · 오늘의 서킷(3a), 서울 코스는 3b.
 * 차고(2b): 외형(기본 색 · 내가 그린 차의 색 · 무늬) + 스탯 200 분배(추천대로 · 직접 조정, 티어 × 차마다 저장 — 회원은 서버에도, 4a).
 * 기록(4a): 회원의 AI 레이스는 출발 티켓 → 결과(구간 시각 · 순위)를 서버에 낸다. 연습 · 풀 밖 랜덤 시드는 기록하지 않는다.
 * 랭크(4b): 랭크전은 내 랭크 티어 차로, 맵 · 3랩 · 친구 7명는 서버가 정한다(티켓을 먼저 받고 그 맵을 불러옴). 순위 · RP 는 서버 응답으로 보여 준다.
 * 랭킹 화면: 티어 RP 순위 · 맵 최고 랩 (전체 · 친구 · 나).
 * 멀티(5단계, 회원): 방 목록 · 방 만들기(랭크방 = 내 티어, 아케이드방 = 모든 티어 · 아이템 · AI 채우기) · 코드로 참가 → 대기실 →
 * 방장 출발 → 모두 불러오면 서버 시계로 초록불 → 결과는 서버 판정(순위 · RP).
 * 공통 흐름(flags.ts unifiedFlow, 기본 켬): 혼자 · 멀티 모두 같은 클래스 → 차 → 내 디자인 → 맵 화면을 지난다 (raceSetup.ts).
 *   혼자 = 모드 → 클래스 → 차 → 디자인 → 맵(+ 레이스 설정) → 출발, 멀티 = 방 목록 → [방 만들기] 클래스 → 차 → 디자인 → 맵(+ 방 설정) → 방 만들기,
 *   방 목록에서 참가 = (방 클래스) 차 → 디자인 → 맵(방 맵 확인) → 참가. 플래그를 끄면(legacy) 예전 화면 그대로.
 */
export interface RaceSelection {
  /** arcade = 모든 클래스 아이템전 (완주 경험치). */
  mode: 'practice' | 'race' | 'ranked' | 'arcade';
  tier: TierId;
  carId: string;
  /** 다이아 주행 보조 (`DIAMOND_ASSISTS` id). */
  diamondAssist: string;
  trackId: string;
  /** 맵 종류: 실제 서킷(`trackId`) · 랜덤 맵(`seed`, 티어 길이) · 오늘의 서킷(티어 · 한국 날짜). */
  map: 'track' | 'random' | 'daily';
  seed: number;
  /** 차고에서 고른 그린 차 (없으면 티어 차 기본 색). */
  drawn: DrawnPick | null;
  /** 기본 차량에 적용한 임의 도장색. */
  baseColor?: number;
  /** 다이아에서 황금 F1 리버리 쓰기 (시즌 1위 보상 · 보상함에서 켬). */
  goldLivery?: boolean;
  /** 랭크전 맵: 서버가 고름(server) · 내가 고른 검증된 실제 맵(pick, trackId). */
  rankedMap?: 'server' | 'pick';
  /** AI 상대 수 (연습은 0). */
  ai: number;
  laps: number;
  quality: QualityTier;
}

export interface RacingCenterOptions {
  /** 섬으로 (센터는 이미 정리된 뒤). */
  onExit: () => void;
  /** 로그인한 회원인지 (기록 · 차고 분배를 서버에). 없으면 손님. */
  member?: () => boolean;
  /** 섬 주민과 같이 달리기 (NPC 7단계): 메뉴 없이 바로 그 주민과 한 판, 끝나면 섬으로. */
  companion?: CompanionRace;
  /** 내 섬 캐릭터 외형 (카트 · 그린 차 운전석에 앉힘). */
  look?: () => unknown;
  /** 내 섬 닉네임 (순위표 · 결과에 'YOU' 대신). 없으면 '나'. */
  nickname?: () => string | null | undefined;
  /** 시연 동행을 아케이드 멀티 대기실에 자동 주자로 한 번 넣는다. */
  scriptedRace?: () => Promise<unknown> | null;
}

/**
 * 섬 주민과 같이 달리기 (설계 npc-life-companion 12장): 실버 카트 · 첫 실버 맵 · 2랩 · 주민 = AI 차 한 대 (주민 이름 · 색).
 * 기록 · 보상 · 랭크 없음. 순간마다 `onEvent` → 섬이 서버에 알려 주민 한마디를 받아 `say` 로 띄운다.
 */
export interface CompanionRace {
  /** 주민 이름 (출발 자리 · 순위표). */
  name: string;
  /** 주민 차 색 (#rrggbb, 이름표 색). */
  color?: string;
  laps?: number;
  onEvent: (e: CompanionEvent) => void;
}

/** start 초록불 · lead 선두가 바뀜 (npcAhead 주민이 선두) · finish 내가 결승 (npcWon 주민이 이김, gapSec 주민과의 시간 차) · quit 결승 전에 나감. */
export type CompanionEvent = { kind: 'start' } | { kind: 'lead'; npcAhead: boolean } | { kind: 'finish'; npcWon: boolean; gapSec?: number | null } | { kind: 'quit' };

/** 이번 판 기록 상태 (결과 화면 한 줄). */
interface RaceRecord {
  raceId: string;
  state: 'starting' | 'ready' | 'saving' | 'saved' | 'error' | 'off';
  message?: string;
  key?: string;
  response?: RaceResponse;
}

/** 출발 티켓의 서버 AI 기록 (빠른 순) · 기준 랩: 화면 속 AI 가 이 시각에 들어오게. */
/** agents = AI 자리에 앉은 에이전트 (서버가 고름 · ai 와 같은 순서): 이름 · 섬 옷 */
interface AiSchedule { ai?: { name: string; time: number | string }[] | null; aiLap?: number | string | null; aiStart?: number | string | null; agents?: { id: string; name: string; look?: unknown }[] | null }

/** 결과 응답 (4a 기록 + 4b 랭크전 rank · standings). */
interface RaceResponse {
  finishRank?: number;
  xp?: XpChange | null;
  records?: { newBestLap?: boolean; newBestFinish?: boolean };
  rank?: RankChange;
  standings?: { name: string; time: number | null; me: boolean }[];
}
interface SeriesView { kind: 'promotion' | 'relegation'; games: number; wins: number; need: number; total: number; topRank: number }
interface RankChange { tierBefore: TierId; rpBefore: number; tier: TierId; rp: number; delta: number; event?: string; series?: SeriesView; rewards?: string[] }
/** 대기실 화면에 보이는 것만 (사람 · 준비 · 차 · 연결 · 부른 주민 · 맵 · 방장 · 단계). 위치 · 시계처럼 대기실에 안 보이는 값은 뺀다 */
export function lobbySignature(r: { phase: string; host: string | null; mapId: string; laps: number; capacity: number;
  players: { id: string | null; nickname: string; ready: boolean; carId: string | null; connected: boolean; left: boolean; ai: boolean }[];
  invited?: { id: string; nickname: string }[]; companions?: { id: string; nickname: string }[] }): string {
  return JSON.stringify([r.phase, r.host, r.mapId, r.laps, r.capacity,
    r.players.map((p) => [p.id, p.nickname, p.ready, p.carId, p.connected, p.left, p.ai]),
    (r.invited ?? []).map((p) => p.id), (r.companions ?? []).map((p) => p.id)]);
}

/** 대기실에서 부를 수 있는 AI 주민 (backend RacingRoomService.agents). */
interface LobbyAgent { playerId: string; name: string; distance: number | null; state: 'available' | 'busy' | 'invited' | 'unavailable'; reason: string | null; withMe: boolean }
interface ProfileView { season: number; tier: TierId; rp: number; rpMax: number; series?: SeriesView; peakTier: TierId; rankedGames: number; rank?: number; seasonEndsAt?: string; demoUnlock?: boolean; xp?: XpView }
/**
 * 레이싱 경험치 (서버 RacingXpService): 랭크전 · AI 레이스 = 순위 점수 (1위 10점 · 한 순위마다 1점씩), 순위 없는 혼자 완주(AI 0 · 아케이드) = 3점,
 * 혼자 하기는 하루 60점까지. unlocked = 지금 탈 수 있는 클래스 (레벨 · 랭크 · F1 성능 모델, unlocks.ts).
 */
interface XpView { xp: number; level: number; races: number; wins: number; levelAt: number; nextLevelAt: number; unlocked?: string[]; mastery?: Mastery | null }
/** 레이싱 영구 숙련 (서버 게임 숙련 kart, 정상 완주만 · 최고 Lv 50) */
interface Mastery { level: number; maxLevel: number; xp: number; levelXp: number; nextLevelXp: number | null }
/** unlocked = 이 판으로 새로 열린 클래스, dailyLeft = 혼자 하기 오늘 남은 경험치. */
interface XpChange { points: number; xpBefore: number; xp: number; levelBefore: number; level: number; nextLevelAt: number; unlocked?: string[]; dailyLeft?: number | null }
/** 보상함 한 줄 (6a, GET /racing/rewards). */
interface RewardRow { code: string; kind: 'item' | 'livery' | 'vehicle' | 'title' | 'badge' | 'coins'; ref?: string; label: string; season?: number; coins: number; expiresAt?: string; grantedAt: string; seen: boolean }
interface RankingRow { rank: number; nickname: string; rp: number; series?: string | null; me: boolean }
interface MapRow { rank: number; nickname: string; bestLap: number; bestFinish: number | null; me: boolean }
type Scope = 'all' | 'friends' | 'me';

type Screen = 'home' | 'mode' | 'class' | 'car' | 'design' | 'map' | 'settings' | 'loading' | 'race' | 'result' | 'garage' | 'ranking' | 'multi' | 'lobby' | 'rewards';

/** 방 만들기 고른 것. */
/** aiCount: 친구 자동 초대 수 (-1 = 정원까지 다) */
interface RoomDraft { kind: 'RANKED' | 'ARCADE'; capacity: number; laps: number; aiFill: boolean; aiCount: number; map: 'server' | 'pick' }

/** 차고에서 고른 그린 차: 색 · 무늬와 옆모습 수치 (추천 분배). */
export interface DrawnPick {
  source?: 'drawn' | 'asset';
  id: string;
  name: string;
  livery: Livery | null;
  shape: DrawnShape | null;
  /** 섬과 같은 그린 탈것 3D 모델 (drawing3d, 못 불러오면 null → 색 · 무늬만). */
  model?: DrawnModel | null;
  assetBody?: THREE.Object3D | null;
  appearance?: unknown;
}
/** drawing3d 모델 (mesh · parts …): 레이싱은 mountBody 로 몸통만 복제해 쓴다. */
type DrawnModel = { mesh: unknown; kept?: boolean };
interface DrawnItem { id: string; name: string; colors: string[]; source?: 'drawn' | 'asset'; glbUrl?: string; thumbnailUrl?: string | null; appearance?: unknown }

/** 뒤로(Esc) 한 단계: 로딩 · 레이스는 직접 처리. */
/** 혼자 하기: 모드 → 차 → 설정 → 맵(랭크전은 서버가 맵을 골라 설정에서 출발). 차고는 들어온 곳으로 (garageReturn). */
const BACK: Partial<Record<Screen, Screen>> = { mode: 'home', car: 'mode', settings: 'car', map: 'settings', result: 'home', garage: 'home', ranking: 'home', multi: 'home', rewards: 'home' };
const CAPACITY_OPTIONS = [2, 4, 6, 8];
/** 고를 수 있는 실제 서킷 (서울 코스는 3b). */
/** 연습 상대 수 (0 = 혼자 자유 주행). 아케이드는 0 을 뺀다. */
const AI_OPTIONS = [0, 3, 5, 7, 9];
const LAP_OPTIONS = [1, 2, 3, 5, 10];
/** 공통 흐름 준비 단계 (단계 표시 · 고른 것 요약). */
const SETUP_STEPS: [Screen, string][] = [['class', '클래스'], ['car', '차'], ['design', '디자인'], ['map', '맵']];

const SCREEN_TITLES: Record<Screen, string> = {
  home: '레이싱 센터', garage: '차고', mode: '모드', class: '클래스', car: '차', design: '내 디자인', map: '맵', settings: '설정', loading: '불러오는 중', race: '', result: '결과', ranking: '랭킹',
  multi: '멀티', lobby: '대기실', rewards: '보상함',
};
/** 보상함 그림 · 어디서 쓰는지 (6a). */
const REWARD_ICON: Record<string, string> = { item: '🎽', livery: '🎨', vehicle: '🏎️', title: '👑', badge: '🎖️', coins: '🪙' };
const REWARD_WHERE: Record<string, string> = { item: '옷장 · 내 집 가구', livery: 'F1', vehicle: '섬 차고 (성능 모델)', title: '섬 이름표', badge: '랭킹 배지', coins: '냥' };
const GOLD_LIVERY: Livery = { color: 0xf2c14e, accent: 0x7a5a12 };
const VEHICLE_COLORS = [0xe8323c, 0xff7a3d, 0xf2c14e, 0x2aa876, 0x2f80ed, 0x6c5ce7, 0xf06292, 0xf2f2f2, 0x22252b] as const;
/** 주행 보조 프로필 → 화면 글 (클래스 카드). */
const ASSIST_LABEL: Record<AssistProfileId, string> = {
  KART_ASSISTED: '강한 자동 보정', GT4_BALANCED: '중간 자동 보정', GT3_LIMITED: '제한적 자동 보정', F1_RAW: '자동 보정 없음',
  F1_PRACTICE_MID: '연습 보조 (중급)', F1_PRACTICE_EASY: '연습 보조 (초보)',
};

/** " · 12일 남음" (시즌 끝 시각을 모르면 빈 글). */
function daysLeft(endsAt?: string): string {
  if (!endsAt) return '';
  const d = Math.ceil((Date.parse(endsAt) - Date.now()) / 86_400_000);
  return d > 0 ? ` · ${d}일 남음` : ' · 곧 시즌 전환';
}

const EVENT_TEXT: Record<string, string> = {
  promotion_started: '🔥 RP 1000 — 승급전 시작!',
  promotion_progress: '승급전 진행 중',
  promoted: '🎉 승급!',
  promotion_failed: '승급전 실패 — RP 800 으로',
  relegation_started: '⚠️ 강등 보호전 시작',
  relegation_progress: '강등 보호전 진행 중',
  relegation_saved: '🛡️ 강등 보호 성공 — RP 100',
  relegated: '강등 — 아래 티어 RP 700',
};

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class RacingCenter {
  readonly root: HTMLDivElement;
  /** 화면 내용 (배경은 그대로 두고 이것만 다시 그림). */
  private readonly view = document.createElement('div');
  private readonly backdrop = new CircuitBackdrop();
  /** 공통 흐름: 준비 공간(그리드 · 피트 · 패독 3D) 배경. 예전 흐름은 위 서킷 윤곽 배경. */
  private paddock: PaddockScene | null = null;
  screen: Screen = 'home';
  session: RacingSession | null = null;
  readonly selection: RaceSelection = { mode: 'race', tier: 'silver', carId: 'kart-red', diamondAssist: 'off', trackId: offeredTracks('silver')[0].id, map: 'track', seed: newSeed(), drawn: null, ai: 5, laps: 3, quality: readTier() };
  private result: RaceResult | null = null;
  /** 내 그린 차 목록 (차고에 처음 들어갈 때 받음; null = 아직, 'guest' = 로그인 안 함 · 실패). */
  private drawnList: DrawnItem[] | 'guest' | null = null;
  private garageWhy: string[] = [];
  private loadToken = 0;
  private closed = false;
  private record: RaceRecord | null = null;
  /** 이번 판 결승선을 지났는지 (뒤에 Esc 로 나가도 기권 기록을 내지 않게). */
  private finished = false;
  private buildTimer: ReturnType<typeof setTimeout> | null = null;
  /** 내 랭크 상태 (회원, 서버). */
  private profile: ProfileView | null = null;
  private ranking: { tier: TierId; scope: Scope; mapId: string; rows: RankingRow[] | null; maps: MapRow[] | null; mineRow: RankingRow | null; error: string } =
    { tier: 'silver', scope: 'all', mapId: '', rows: null, maps: null, mineRow: null, error: '' };
  /** 멀티: 방 목록 · 만들기 고른 것. */
  private multi: { tier: TierId; rooms: RoomView[] | null; error: string; draft: RoomDraft } =
    { tier: 'silver', rooms: null, error: '', draft: { kind: 'ARCADE', capacity: 4, laps: 3, aiFill: true, aiCount: -1, map: 'server' } };
  /** 지금 방 연결. */
  private room: RoomClient | null = null;
  /** 대기실을 마지막으로 그린 내용 (AI 주민 목록을 여는 동안 같은 내용이면 다시 그리지 않음) */
  private lobbySign = '';
  /** 대기실 AI 주민 부르기 (방장) */
  private lobbyAgents: { open: boolean; items: LobbyAgent[] | null; picked: Set<string>; busy: boolean } = { open: false, items: null, picked: new Set(), busy: false };
  /** 이번 판이 멀티 판인지 (불러오기를 시작한 방). */
  private netRace = false;
  /** RP 가 바뀐 랭크방 (홈 RP 를 한 번 새로). */
  private rankedRoomSeen: string | null = null;
  /** 같이 달리는 주민의 마지막 한마디 (결과 화면). */
  private companionLine = '';
  /** 같이 달리기를 끝냄 (quit 을 한 번만). */
  private companionEnded = false;
  /** 공통 흐름(unified) · 예전 화면(legacy) — flags.ts. */
  readonly flow: RacingFlow = racingFlow();
  /** 공통 흐름에서 지금 준비하는 판: 혼자 · 멀티(방 만들기 · 참가). */
  private playType: PlayType = 'solo';
  /** 방 목록에서 고른, 참가하려는 방 (클래스 · 맵은 그 방). */
  private joining: RoomView | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly opts: RacingCenterOptions,
  ) {
    const root = (this.root = document.createElement('div'));
    root.className = 'racing-root racing-center';
    root.addEventListener('click', this.onClick);
    root.addEventListener('change', this.onChange);
    this.view.className = 'rc-view';
    root.append(this.backdrop.el, this.view);
    if (this.flow === 'unified') this.ensurePaddock();
    container.append(root);
    if (this.flow === 'unified') this.restoreLast();
    this.fitLocked();
    window.addEventListener('keydown', this.onKeyDown);
    this.show('home');
    if (this.member()) { void this.loadServerBuilds(); void this.loadProfile(); void this.loadNewGifts(); }
    if (opts.companion) void this.startCompanionRace(opts.companion);
  }

  // --- 섬 주민과 같이 달리기 (NPC 7단계) ---------------------------------------

  /** 메뉴 없이 바로: 실버 카트(내 실버 차가 있으면 그 차) · 주민은 앞자리 AI. */
  private async startCompanionRace(c: CompanionRace): Promise<void> {
    this.endSession();
    this.result = null;
    this.record = null;
    this.finished = false;
    this.show('loading');
    const token = ++this.loadToken;
    const s = this.selection;
    const silver = tierCars('silver');
    const mine = s.tier === 'silver' && silver.some((x) => x.id === s.carId);
    const color = /^#[0-9a-f]{6}$/i.test(c.color ?? '') ? parseInt(c.color!.slice(1), 16) : null;
    try {
      const [{ RacingSession }, people] = await Promise.all([import('../core/RacingSession'), this.raceNpcs('silver', 1, 11, [c.name])]);
      if (token !== this.loadToken) return;
      const session = await RacingSession.create(this.container, {
        ...people, // 같이 달리는 주민이 섬 주민이면 그 주민이 카트에 앉는다
        trackId: offeredTracks('silver')[0].id,
        carId: mine ? s.carId : silver[0].id,
        tier: 'silver',
        stats: mine ? this.currentStats() : null,
        livery: mine ? this.activeLivery() : null,
        laps: c.laps ?? 2,
        quality: s.quality,
        grid: [
          { name: c.name, carId: silver[0].id, driver: 'ai', livery: color === null ? null : { color, accent: 0xffffff } },
          { name: playerLabel(this.opts.nickname?.()), carId: mine ? s.carId : silver[0].id, driver: 'me' },
        ],
        onRaceEvent: (e) => {
          if (session === this.session) c.onEvent(e.kind === 'start' ? { kind: 'start' } : { kind: 'lead', npcAhead: !e.player });
        },
        onExit: () => { if (session === this.session) this.endCompanion(); },
        onFinish: (r) => {
          if (session !== this.session) return;
          this.result = r;
          this.finished = true;
          c.onEvent({ kind: 'finish', npcWon: r.position !== 1, gapSec: r.gapSec ?? null });
          this.show('result');
        },
      });
      if (token !== this.loadToken) { session.dispose(); return; }
      session.root.classList.add('in-center');
      this.session = session;
      await session.prepare();
      if (token !== this.loadToken) return;
      session.start();
      this.show('race');
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.endSession();
      this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">레이싱을 시작하지 못했어요: ${esc(err instanceof Error ? err.message : String(err))}</p>
        <div class="rc-actions"><button type="button" class="rc-start" data-act="island">섬으로 돌아가기</button></div>`;
    }
  }

  /** 같이 달리던 주민 한마디: 레이스 중엔 HUD 가운데, 결과 화면이면 결과 아래. */
  say(text: string): void {
    const c = this.opts.companion;
    if (!text || this.closed || !c) return;
    this.companionLine = text;
    if (this.screen === 'result') this.show('result');
    else this.session?.toast(`${c.name}: ${text}`);
  }

  /** 같이 달리기를 끝내고 섬으로 (결승 전이면 quit). */
  private endCompanion(): void {
    if (!this.finished && !this.companionEnded) this.opts.companion?.onEvent({ kind: 'quit' });
    this.companionEnded = true;
    this.close();
    this.opts.onExit();
  }

  /** 결과 화면에서 바로 서울섬으로 돌아간다. 멀티 방도 조용히 퇴장한다. */
  private leaveToIsland(): void {
    this.close();
    this.opts.onExit();
  }

  private companionResultBody(c: CompanionRace): string {
    const r = this.result;
    const head = `<p class="rc-place">${r?.position === 1 ? `${esc(c.name)}을(를) 이겼어요!` : `${esc(c.name)}에게 졌어요`}</p>`;
    const rows = r?.rows.length
      ? `<ol class="rc-standings">${r.rows.map((x, i) => `<li class="${x.isPlayer ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.name)}<span>${x.time}</span></li>`).join('')}</ol>`
      : '';
    const line = this.companionLine ? `<p class="rc-lead">${esc(c.name)}: “${esc(this.companionLine)}”</p>` : '';
    return `${head}${rows}${line}<div class="rc-actions"><button type="button" class="rc-start" data-act="island">섬으로 돌아가기</button></div>`;
  }

  /** 홈 랭킹 패널: 내 티어 상위 3명 + 나 (null = 아직). */
  private homeTop: { rows: RankingRow[]; mine: RankingRow | null } | null = null;
  /** 홈 보상함: 아직 안 본 새 보상 수 (서버가 기억, null = 아직 · 못 받음). */
  private newGifts: number | null = null;

  private async loadHomeTop(tier: TierId): Promise<void> {
    try {
      const page = (await racingLeagueApi.rankings(tier, 'all')) as { items: RankingRow[]; mine?: RankingRow };
      this.homeTop = { rows: page.items.slice(0, 3), mine: page.mine ?? page.items.find((r) => r.me) ?? null };
      if (!this.closed && this.screen === 'home') this.show('home');
    } catch {
      /* 패널엔 내 티어만 */
    }
  }

  private async loadNewGifts(): Promise<void> {
    try {
      const page = (await racingLeagueApi.rewards()) as { items: RewardRow[] };
      this.newGifts = page.items.filter((r) => !r.seen).length;
      if (!this.closed && this.screen === 'home') this.show('home');
    } catch {
      /* 배지 없이 */
    }
  }

  /** 회원: 랭크 상태 (홈 · 랭크전 티어). */
  private async loadProfile(): Promise<void> {
    try {
      this.profile = (await racingLeagueApi.profile()) as ProfileView;
      if (!this.session && !this.room) this.fitLocked(); // 레벨로 안 열린 클래스를 골라 두었으면 열린 클래스로
      void this.loadHomeTop(this.profile.tier);
      if (!this.closed && (this.screen === 'home' || this.screen === 'mode')) this.show(this.screen);
    } catch {
      /* 오프라인: 랭크전만 못 함 */
    }
  }

  private member(): boolean {
    return this.opts.member?.() ?? false;
  }

  // --- 레이싱 레벨로 차 열기 (unlocks.ts · 서버 RacingXpService.unlocked) ----------------

  /** 랭크전 · 랭크방은 내 랭크 티어가 늘 열림. 회원인데 프로필을 아직 못 받았으면 막지 않는다 (출발 때 서버가 확인). */
  private unlockCtx(): UnlockContext {
    const rankedPlay = this.playType === 'multiplayer' ? this.multi.draft.kind === 'RANKED' && !this.joining : this.selection.mode === 'ranked';
    return { rankTier: rankedPlay ? this.profile?.tier ?? null : null, unknown: this.member() && !this.profile };
  }

  private tierOpen(tier: TierId): boolean {
    return isTierUnlocked(tier, this.profile?.xp, this.unlockCtx());
  }

  /** 잠긴 클래스를 골라 두었으면 열린 클래스 중 가장 높은 것으로. */
  private fitLocked(): void {
    const s = this.selection;
    const t = fitUnlockedTier(s.tier, this.profile?.xp, this.unlockCtx());
    if (t === s.tier) return;
    s.tier = t;
    s.carId = tierCars(t)[0].id;
    this.fitTrack();
  }

  /** 센터 위 짧은 알림 (새 차 해금 등). */
  private notify(text: string): void {
    if (this.closed) return;
    const el = document.createElement('div');
    el.className = 'rc-toast';
    el.setAttribute('role', 'status');
    el.textContent = text;
    this.root.append(el);
    setTimeout(() => el.remove(), 4500);
  }

  /** 회원: 서버 분배를 받아 이 브라우저 저장에 덮어씀. */
  private async loadServerBuilds(): Promise<void> {
    try {
      const res = (await racingLeagueApi.builds()) as { items?: CarBuild[] } | null;
      mergeBuilds(res?.items ?? []);
      if (!this.closed && (this.screen === 'home' || this.screen === 'garage' || this.screen === 'car')) this.show(this.screen);
    } catch {
      /* 오프라인 · 서버 오류: 이 브라우저 분배로 */
    }
  }

  /** 분배 저장: 이 브라우저 + 회원은 서버(± 연타는 묶어서 마지막 것만). */
  private storeBuild(build: CarBuild): void {
    saveBuild(build);
    if (!this.member()) return;
    if (this.buildTimer) clearTimeout(this.buildTimer);
    this.buildTimer = setTimeout(() => {
      this.buildTimer = null;
      racingLeagueApi.saveBuild(build).catch(() => {});
    }, 500);
  }

  /** 화면 하나로 바꿈. */
  private ensurePaddock(): void {
    if (this.paddock || this.closed || this.flow !== 'unified') return;
    const paddock = new PaddockScene();
    paddock.frameOf = () => this.paddockFrame();
    this.paddock = paddock;
    this.root.insertBefore(paddock.el, this.view);
  }

  private releasePaddock(): void {
    this.paddock?.dispose();
    this.paddock = null;
  }

  show(screen: Screen): void {
    const previousScreen = this.screen;
    const previousScrollTop = previousScreen === screen
      ? this.view.querySelector<HTMLElement>('.rc-body')?.scrollTop ?? 0
      : 0;
    // 대기실 AI 주민 목록(.rc-residents)은 자기 스크롤이 있다: 다시 그려도 보던 자리 그대로
    const previousListTop = previousScreen === screen ? this.view.querySelector<HTMLElement>('.rc-residents')?.scrollTop ?? 0 : 0;
    this.screen = screen;
    this.root.dataset.screen = screen;
    this.root.dataset.class = this.selection.tier; // 섬 → F1 분위기 (center.css data-class)
    this.root.dataset.flow = this.flow;
    if (this.flow === 'unified') this.markSetup();
    if (this.flow === 'unified') {
      if (screen === 'loading' || screen === 'race' || screen === 'result') this.releasePaddock();
      else this.ensurePaddock();
    }
    this.root.hidden = screen === 'race';
    if (screen === 'race') { this.paddock?.show(null); return; } // 레이스 중에는 준비 공간을 그리지 않는다
    const back = BACK[screen] || screen === 'home' || screen === 'class' || screen === 'design' ? `<button type="button" class="rc-back" data-act="back">← ${screen === 'home' ? '섬으로' : '뒤로'} <small>Esc</small></button>` : '';
    const tier = this.profile?.tier ?? this.selection.tier;
    if (this.paddock) this.showPaddock(screen);
    else this.backdrop.show(screen === 'home' ? dailyTrackId(tier) : null, `오늘의 서킷 · ${findTier(tier).name}`);
    // 공통 흐름 준비 화면(클래스 · 차 · 디자인 · 맵): 제목 대신 단계 표시 + 고른 것 요약 · 차는 오른쪽 패독 장면이 미리보기
    const steps = this.flow === 'unified' && SETUP_STEPS.some(([k]) => k === screen);
    if (!(steps && (screen === 'car' || screen === 'design'))) this.paddock?.setView('default');
    this.view.innerHTML = `<div class="rc-panel">
      <header class="rc-head">${back}${steps ? this.stepsBar(screen) : `<h1>${SCREEN_TITLES[screen]}</h1>`}</header>
      ${steps ? this.pickedLine(screen) : ''}
      <div class="rc-body">${this.body(screen)}</div>
    </div>`;
    if (previousScreen === screen) {
      this.view.querySelector<HTMLElement>('.rc-body')!.scrollTop = previousScrollTop;
      const list = this.view.querySelector<HTMLElement>('.rc-residents');
      if (list) list.scrollTop = previousListTop;
    }
    // 입장 영상 켜고 끄기: 센터 어디서나 오른쪽 위 (끄는 곳은 이 센터 안뿐 — 섬에서는 늘 재생)
    const video = trailerEnabled();
    this.view.insertAdjacentHTML('beforeend', `<button type="button" class="rc-video-toggle${video ? ' on' : ''}" data-act="videoToggle" aria-pressed="${video}" title="레이싱 센터에 들어올 때 나오는 약 3초 영상">🎬 입장 영상 <b>${video ? '켜짐' : '꺼짐'}</b></button>`);
    if (screen === 'garage' || (screen === 'design' && this.flow !== 'unified')) this.mountPreview();
    if (screen === 'car' && this.flow === 'unified') this.fillThumbs();
    if (screen === 'design' && this.drawnList === null) void this.loadDrawnList();
  }

  /** 공통 상태 (혼자 · 멀티 같은 모양, raceSetup.ts). */
  setup(): RaceSetup {
    const s = this.selection;
    const multi = this.playType === 'multiplayer';
    const friendly = multi && (this.joining ? this.joining.kind !== 'RANKED' : this.multi.draft.kind !== 'RANKED');
    const trackId = s.mode === 'ranked' && !multi ? null
      : this.joining ? this.joining.mapId
      : multi && (this.multi.draft.map === 'server' || !friendly) ? null
      : s.map === 'random' ? randomTrackId(s.tier, s.seed) : s.map === 'daily' ? dailyTrackId(s.tier) : s.trackId;
    return buildSetup({ mode: s.mode, tier: s.tier, carId: s.carId, diamondAssist: multi ? 'off' : s.diamondAssist, trackId, drawnId: s.drawn?.source === 'asset' ? null : s.drawn?.id ?? null,
      appearanceKey: carKeyOf(s.drawn), goldLivery: s.goldLivery && this.hasGoldLivery() },
      { playType: this.playType, roomId: this.room?.room.id ?? this.joining?.id ?? null, friendly });
  }

  /** 준비 공간: 메뉴 화면마다 지금 클래스 · 고른 차 (대기실은 방 클래스 · 내 방 차). 레이스 · 불러오기 · 결과에서는 숨김. */
  private showPaddock(screen: Screen): void {
    const p = this.paddock!;
    const on = screen !== 'race' && screen !== 'loading' && screen !== 'result';
    this.root.classList.toggle('rc-stage', on);
    this.root.classList.toggle('rc-dock', on && screen !== 'home');
    if (!on) { p.show(null); return; }
    const s = this.selection;
    const room = screen === 'lobby' ? this.room?.room : null;
    const me = room?.players.find((x) => x.id === room.me);
    const tier = (room?.tier as TierId | undefined) ?? s.tier;
    const carId = me?.carId && classCarIds(tier).includes(me.carId) ? me.carId : classCarIds(tier).includes(s.carId) ? s.carId : tierCars(tier)[0].id;
    const livery = tier === s.tier ? this.activeLivery() : null;
    const look = tier === s.tier ? s.drawn : null;
    p.show({ tier, carId, livery, quality: s.quality, drawnModel: look?.model ?? null,
      appearanceKey: carKeyOf(look), bodyFactory: look?.assetBody ? assetBodyFactory(look) : null });
  }

  /** 패널을 피해 차를 보일 자리: 넓은 화면 = 왼쪽 패널 · 오른쪽 차, 홈 = 아래 가운데, 좁은 화면 = 위 가운데. */
  private paddockFrame(): { x: number; y: number } {
    const dock = this.root.classList.contains('rc-dock') && matchMedia('(min-width: 960px) and (min-aspect-ratio: 6/5)').matches;
    if (dock) return { x: 0.74, y: 0.52 };
    return this.screen === 'home' ? { x: 0.5, y: 0.7 } : { x: 0.5, y: 0.24 };
  }

  /** 스모크: 준비 공간 상태 (차 · 사람 수 · 배치). */
  paddockInfo() {
    return this.paddock?.snapshot() ?? null;
  }

  /** 스모크 · 화면 비교용: 지금 공통 상태를 root data-* 에. */
  private markSetup(): void {
    const x = this.setup();
    const d = this.root.dataset;
    d.playType = x.playType;
    d.vehicleClass = x.vehicleClass;
    d.performanceModel = x.performanceModelId;
    d.assistProfile = x.assistProfile;
    d.appearance = x.appearanceSource.kind;
  }

  /** 차고 외형 미리보기 (3D, 화면을 다시 그려도 같은 캔버스를 자리에 다시 꽂음). */
  private preview: CarPreview | null = null;

  private mountPreview(): void {
    const slot = this.view.querySelector('.rc-preview-slot');
    if (!slot) return;
    const preview = (this.preview ??= new CarPreview());
    slot.append(preview.canvas);
    const s = this.selection;
    const drawn = s.drawn;
    const look = this.opts.look?.();
    preview.show(`${s.carId}|${drawn?.id ?? 'default'}|${s.baseColor ?? 'stock'}|${drawn?.model ? 'model' : 'paint'}|${look ? 'me' : ''}`, async () => {
      const body = await bodyOf(drawn);
      const base = findCar(s.carId);
      // GT4 · GT3 · F1 미리보기도 실제 모델 차체로 (못 받으면 코드 모양으로 바꾸지 않고 없음)
      if (!body && !(await ensureModels(base.id))) return null;
      const def = customCar(base, null, this.activeLivery(), body);
      const seated = !!look && (def.spec.body === 'kart' || !!body);
      const visual = def.createVisual(undefined, 0, seated);
      if (seated) {
        const { seatedAvatar, seatDriver } = await import('../core/RacingSession');
        const avatar = await seatedAvatar(look, def.spec.body === 'kart' ? 1.15 : 1.1);
        if (avatar) seatDriver(visual as { root: THREE.Object3D; seatPoint?: THREE.Vector3 }, avatar);
      }
      return visual;
    });
  }

  /** 레이스 중이면 끝내고, 센터 DOM · 리스너를 전부 정리. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.loadToken++;
    void this.leaveRoom(true);
    this.endSession();
    this.dropDrawnModel();
    this.preview?.dispose();
    this.thumbs?.dispose();
    this.releasePaddock();
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  // --------------------------------------------------------------------

  private body(screen: Screen): string {
    const s = this.selection;
    switch (screen) {
      case 'home':
        return this.homeBody();
      case 'mode':
        return `<div class="rc-modes">
            ${card('mode:race', '🏁 기본 레이스', '클래스 · 차 · 맵을 골라 친구들과 레이스 · 기록과 경험치', s.mode === 'race' ? 'selected' : '')}
            ${card('mode:arcade', '🎮 아케이드', '모든 클래스 · 공격 아이템 · 수리 · 완주 경험치', s.mode === 'arcade' ? 'selected' : '')}
          </div><p class="rc-note">완주하면 레이싱 경험치 (순위 점수 · 아케이드 완주 3점, 혼자 하기는 하루 60점까지). 레벨이 오르면 더 빠른 클래스가 열려요.</p>${s.mode === 'arcade' ? '<p class="rc-note">코너를 빠져나온 직선에 아이템 상자 줄 (약 8초마다). E로 사용, 빈손일 때 Shift로 펑크 수리. 미사일 · 스파이크 · 박격포를 피하세요.</p>' : ''}${next(this.flow === 'unified' ? 'class' : 'car')}`;
      case 'class':
        return this.classBody();
      case 'design':
        return this.designBody();
      case 'car':
        if (this.flow === 'unified') return this.vehicleBody();
        return `<h2>티어</h2><div class="rc-chips">${(s.mode === 'ranked' && !this.profile?.demoUnlock ? TIERS.filter((t) => t.id === s.tier) : TIERS).map((t) => chip(`tier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name}${this.tierOpen(t.id) ? '' : ' 🔒'}`, t.id === s.tier, this.tierOpen(t.id) ? `${t.car} · 최고 약 ${t.topSpeedKmh} km/h` : lockLabel(t.id))).join('')}</div>
          ${s.mode === 'ranked' ? `<p class="rc-note">${this.profile?.demoUnlock ? '데모: 모든 클래스 차를 고를 수 있어요. 내 클래스가 아닌 차로 달리면 RP 는 그대로예요.' : '랭크전은 내 클래스 차로만 달려요.'}</p>` : ''}
          <p class="rc-note">${tierNote(s.tier)}</p>
          <div class="rc-grid">${tierCars(s.tier).map((c) => carCard(c, c.id === s.carId)).join('')}</div>
          <p class="rc-note">내 차: ${s.drawn ? `🎨 ${esc(s.drawn.name)}` : '기본 차량'} · 스탯 ${this.statLine()} <button type="button" class="rc-chip" data-act="go-garage">🔧 차고에서 바꾸기</button></p>${next('settings')}`;
      case 'map':
        if (this.flow === 'unified') return this.playType === 'multiplayer' ? this.roomMapBody() : this.soloMapBody();
        return `${this.mapChoices()}
          <button type="button" class="rc-start" data-act="start">출발 ▶ <small>Enter</small></button>`;
      case 'settings':
        return `${this.raceSettings()}
          ${s.mode === 'ranked' ? '<button type="button" class="rc-start" data-act="start">출발 ▶ <small>Enter</small></button>' : next('map')}`;
      case 'loading':
        return `<p class="rc-loading">서킷 · 차를 불러오는 중…</p>`;
      case 'result':
        return this.resultBody();
      case 'garage':
        return this.garageBody();
      case 'ranking':
        return this.rankingBody();
      case 'multi':
        return this.multiBody();
      case 'lobby':
        return this.lobbyBody();
      case 'rewards':
        return this.rewardsBody();
      default:
        return '';
    }
  }

  /** 맵 고르기 (실제 맵 · 랜덤 · 오늘의 서킷). 예전 맵 화면 · 공통 흐름 혼자 맵 화면이 같이 쓴다. */
  /** 맵 고르기: 탭(동글서울 코스 · 랜덤 맵 · 오늘의 서킷) + 그 탭 내용. 예전 맵 화면 · 공통 흐름 혼자 맵 화면이 같이 쓴다. */
  private mapChoices(): string {
    const s = this.selection;
    const tab = (to: RaceSelection['map'], label: string) => chip(`map:${to}`, label, s.map === to);
    const body = s.map === 'track' ? this.courseCards('track', true)
      : s.map === 'random' ? `<div class="rc-chips rc-seedrow"><span class="rc-note">시드</span><input class="rc-seed" type="number" inputmode="numeric" min="1" max="999999999" value="${s.seed}" aria-label="시드"><button type="button" class="rc-chip" data-act="reroll">🎲 다시 뽑기</button></div>
          <p class="rc-note">같은 시드 = 같은 맵. 친구에게 시드를 알려 주면 같은 맵에서 달릴 수 있어요.</p>`
      : `<p class="rc-note">📅 ${kstDate()} · 오늘 하루 동안 모두 같은 맵이에요.</p>`;
    return `<div class="rc-tabs" role="tablist">${tab('track', '🏝️ 동글서울 코스')}${tab('random', '🎲 랜덤 맵')}${tab('daily', '📅 오늘의 서킷')}</div>${body}`;
  }

  /**
   * 고른 맵 상세 (맵 화면 오른쪽, 패독 장면 위): 코스 모양을 크게 + 거리 · 코너 · 예상 랩 · 특징 태그 · 추천 스탯.
   * 랜덤 · 오늘의 서킷은 모양을 미리 알 수 없어 이름 · 길이 범위만. 좁은 화면은 패널 안 위쪽 (center.css).
   */
  private mapFocus(): string {
    const s = this.selection;
    const t = findTier(s.tier);
    if (s.mode === 'ranked' && s.rankedMap !== 'pick') return `<aside class="rc-map-focus rc-map-plain" aria-live="polite"><div><small>${esc(t.name)} 랭크전</small><h2>🎲 서버가 고름</h2><p>실제 맵 · 시드 풀에서 · 친구 7명</p></div></aside>`;
    if (s.map !== 'track') {
      const [lo, hi] = TRACK_RULES[s.tier].km;
      return `<aside class="rc-map-focus rc-map-plain" aria-live="polite"><div><small>${s.map === 'random' ? `시드 ${s.seed}` : kstDate()}</small><h2>${s.map === 'random' ? '🎲 랜덤 맵' : '📅 오늘의 서킷'}</h2>
        <p>${lo}~${hi} km · 출발하면 코스가 만들어져요</p><p class="rc-tags"><span>${esc(t.name)} 맞춤</span></p></div></aside>`;
    }
    const track = casualTracks(s.tier).find((x) => x.id === s.trackId);
    const info = track ? INFO[track.id] : null;
    if (!track || !info) return '';
    const pts = info.outline.map(([x, z]) => `${(8 + x * 84).toFixed(1)},${(8 + z * 84).toFixed(1)}`).join(' ');
    const lap = info.refLap[s.tier];
    const preset: DrivingPresetId = info.character === 'high' ? 'speed' : info.character === 'low' ? 'cornering' : info.corners >= 12 ? 'control' : 'acceleration';
    const presetName = DRIVING_PRESETS.find((p) => p.id === preset)!.name;
    const rev = track.id.endsWith('-rev');
    // 방향 표시는 거꾸로 도는 짝이 있는 코스만 (카트 블록 서킷은 역방향 없음)
    const paired = rev || offeredTracks(s.tier).some((x) => x.id === `${track.id}-rev`);
    const dirTag = paired ? ` <span class="rc-dir-tag">${rev ? '역방향' : '정방향'}</span>` : '';
    return `<aside class="rc-map-focus" aria-live="polite">
      <svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${pts}"/><circle cx="${(8 + info.outline[0][0] * 84).toFixed(1)}" cy="${(8 + info.outline[0][1] * 84).toFixed(1)}" r="3"/></svg>
      <div><small>${esc(track.location)}</small><h2>${esc(track.name.replace(/\s*역방향$/, ''))}${dirTag}</h2>
      <p class="rc-facts"><span><b>${info.km}</b> km</span><span>코너 <b>${info.corners}</b></span><span>예상 랩 <b>${lap ? formatTime(lap) : '—'}</b></span></p>
      <p class="rc-tags"><span>${CHARACTER[info.character]}</span><span>${OVERTAKE[info.overtaking]}</span><span>난이도 ${'★'.repeat(info.difficulty)}${'☆'.repeat(5 - info.difficulty)}</span>${isRecordTrack(s.tier, track.id) ? '' : '<span>연습 · 아케이드 전용 (기록 없음)</span>'}</p>
      <button type="button" class="rc-chip" data-act="preset:${preset}">추천 스탯 «${presetName}» 바로 적용</button></div>
    </aside>`;
  }

  private lobbyMapPreview(tier: TierId, mapId: string): string {
    const track = offeredTracks(tier).find((t) => t.id === mapId);
    const info = track ? INFO[track.id] : null;
    if (!track || !info) return '';
    const pts = info.outline.map(([x, z]) => `${(7 + x * 86).toFixed(1)},${(7 + z * 86).toFixed(1)}`).join(' ');
    return `<div class="rc-lobby-map"><svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${pts}"/><circle cx="${(7 + info.outline[0][0] * 86).toFixed(1)}" cy="${(7 + info.outline[0][1] * 86).toFixed(1)}" r="3"/></svg>
      <div><small>이번 코스</small><strong>${esc(track.name)}</strong><span>${info.km} km · 코너 ${info.corners} · 직선 ${info.longestStraightM} m · ${CHARACTER[info.character]}</span></div></div>`;
  }

  /** 레이스 설정 (상대 수 · 랩 · 다이아 보조 · 그래픽 · 입장 영상 · 조작). 예전 설정 화면 · 공통 흐름 맵 화면이 같이 쓴다. */
  private raceSettings(): string {
    const s = this.selection;
    return `${s.mode === 'race' || s.mode === 'arcade'
            ? `<h2>상대 수</h2><div class="rc-chips">${AI_OPTIONS.filter((n) => n > 0).map((n) => chip(`ai:${n}`, `친구 ${n}명`, n === s.ai)).join('')}</div>
               <h2>랩 수</h2><div class="rc-chips">${LAP_OPTIONS.map((n) => chip(`laps:${n}`, `${n}랩`, n === s.laps)).join('')}</div>`
            : ''}
          ${findTier(s.tier).assistOptional && s.mode !== 'ranked' ? `<h2>주행 보조 (기본 · 아케이드)</h2><div class="rc-chips">${DIAMOND_ASSISTS.map((a) => chip(`assist:${a.id}`, a.name, a.id === s.diamondAssist)).join('')}</div>` : ''}
          ${findTier(s.tier).assistOptional && s.mode === 'ranked' ? '<p class="rc-note">랭크전 F1 은 주행 보조가 없어요.</p>' : ''}
          <h2>그래픽</h2><div class="rc-chips">${QUALITY_OPTIONS.map(([t, name, note]) => chip(`quality:${t}`, name, t === s.quality, note)).join('')}</div>
          <h2>입장 영상</h2><div class="rc-chips">${chip('trailer:on', '켬', trailerEnabled(), '레이싱 센터에 들어갈 때 약 3초 트레일러')}${chip('trailer:off', '끔', !trailerEnabled())}</div>`;
  }

  // --- 공통 흐름 (혼자 · 멀티 같은 화면) -----------------------------------------

  /** 이 판에서 고를 수 있는 클래스 (랭크전 · 랭크방 = 내 랭크 티어, 아케이드 = 카트, 참가 = 방 클래스). */
  private classChoices(): TierId[] {
    const s = this.selection;
    if (this.joining) return [this.joining.tier as TierId];
    // 시연(demoUnlock): 랭크방도 모든 클래스 (내 클래스가 아닌 방은 RP 그대로)
    if (this.playType === 'multiplayer') return this.multi.draft.kind === 'RANKED' && !this.profile?.demoUnlock ? [this.profile?.tier ?? s.tier] : TIERS.map((t) => t.id);
    if (s.mode === 'ranked' && !this.profile?.demoUnlock) return [this.profile?.tier ?? s.tier];
    return TIERS.map((t) => t.id);
  }

  /** 클래스 화면 (1단계): 카드 4개 2×2 · 카드마다 차 종류 · 최고 속도 · 보조 정도 한 줄 (보조 수치는 보이지 않음). */
  private classBody(): string {
    const s = this.selection;
    const open = new Set(this.classChoices());
    const cards = classCatalog().map((c) => {
      const locked = open.has(c.tier) && !this.tierOpen(c.tier);
      const info = `${esc(c.car)} · 최고 ${c.topSpeedKmh} km/h · ${ASSIST_LABEL[c.assistProfile]}${findTier(c.tier).drift ? ' · 드리프트' : ''}`;
      return card(open.has(c.tier) && !locked ? `tier:${c.tier}` : '', `<i class="rc-swatch" style="background:${c.color}"></i>${esc(c.name)}`,
        locked ? `<b class="rc-lock">${lockLabel(c.tier)}</b> · ${info}` : info,
        locked ? 'disabled locked' : !open.has(c.tier) ? 'disabled' : c.tier === s.tier ? 'selected' : '');
    }).join('');
    const why = open.size === TIERS.length ? '' : this.playType === 'multiplayer' ? '랭크방은 내 랭크 클래스로만 만들어요.'
      : '랭크전은 내 클래스 차로만 달려요.';
    const up = [...open].some((t) => !this.tierOpen(t)) ? this.levelHint() : '';
    return `<div class="rc-grid rc-classes">${cards}</div>${why ? `<p class="rc-note">${why}</p>` : ''}${up ? `<p class="rc-note">${up}</p>` : ''}${this.tierOpen(s.tier) ? next('car') : ''}`;
  }

  /**
   * 차 화면 (2단계): 모델 카드 · 성능 막대 · 장단점만. 고른 차는 오른쪽 패독 장면(PaddockScene)이 미리보기 —
   * 자동 회전 · 정면 · 측면 · 후면 · 확대 · 축소 버튼은 그 차 아래 (viewDock). 색 · 무늬는 다음 화면(내 디자인).
   */
  private vehicleBody(): string {
    const s = this.selection;
    const models = classModels(s.tier);
    const cur = modelOfCar(s.carId) ?? models[0];
    const bars = (Object.keys(BAR_LABELS) as BarId[]).map((id) => `<div class="rc-vbar"><span>${BAR_LABELS[id]}</span><i class="rc-bar"><b style="width:${cur.bars[id] * 10}%"></b></i></div>`).join('');
    const stars = '★'.repeat(cur.difficulty) + '☆'.repeat(5 - cur.difficulty);
    return `<div class="rc-grid rc-models${models.length > 6 ? ' rc-models-many' : ''}">${models.map((m) => modelCard(m, m.key === cur.key)).join('')}</div>
      <div class="rc-vsel-info">
        <h3>${esc(cur.name)} <b class="rc-stars" aria-label="난이도 ${cur.difficulty} / 5">${stars}</b></h3>
        <div class="rc-vbars">${bars}</div>
        <div class="rc-procon"><ul class="rc-pro">${cur.pros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><ul class="rc-con">${cur.cons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>
      ${this.viewDock()}${next('design')}`;
  }

  /** 단계 표시: ① 클래스 · ② 차 · ③ 디자인 · ④ 맵 — 지금 단계 강조, 지난 단계는 눌러서 돌아감 (참가 중이면 클래스는 못 바꿈). */
  private stepsBar(screen: Screen): string {
    const at = SETUP_STEPS.findIndex(([k]) => k === screen);
    return `<ol class="rc-steps" aria-label="준비 단계">${SETUP_STEPS.map(([k, label], i) => {
      const cls = i === at ? 'now' : i < at ? 'done' : '';
      const go = i < at && !(k === 'class' && this.joining) ? ` data-act="next:${k}"` : '';
      return `<li class="${cls}"${i === at ? ' aria-current="step"' : ''}><button type="button"${go}${go ? '' : ' tabindex="-1"'}><b>${i + 1}</b>${label}</button></li>`;
    }).join('')}</ol>`;
  }

  /** 단계 표시 아래 한 줄: 이 단계 전까지 고른 것 (예: Z 카트 · 레드 카트 · 기본 디자인). */
  private pickedLine(screen: Screen): string {
    const s = this.selection;
    const at = SETUP_STEPS.findIndex(([k]) => k === screen);
    const parts = [findTier(s.tier).name, (modelOfCar(s.carId) ?? classModels(s.tier)[0])?.name ?? '', s.drawn ? `🎨 ${lookDisplayName(s.drawn)}` : '기본 디자인'].slice(0, Math.max(0, at));
    const uniq = parts.filter((p, i) => p && parts.indexOf(p) === i); // 카트처럼 클래스 이름 = 모델 이름이면 한 번만
    return uniq.length ? `<p class="rc-picked">${uniq.map(esc).join(' · ')}</p>` : '';
  }

  /** 오른쪽 차 아래 보기 버튼 줄 (패독 장면 카메라 · PaddockScene.setView). */
  private viewDock(): string {
    const v = this.paddock?.viewState() ?? { mode: 'default', zoom: 1 };
    return `<div class="rc-view-dock" role="toolbar" aria-label="차 보기">${chip('pview:auto', '⟳ 자동 회전', v.mode === 'auto')}${chip('pview:front', '정면', v.mode === 'front')}${chip('pview:side', '측면', v.mode === 'side')}${chip('pview:rear', '후면', v.mode === 'rear')}${chip('pzoom:in', '＋', false, '확대')}${chip('pzoom:out', '－', false, '축소')}</div>`;
  }

  /** 모델 카드 사진: 모델마다 3D 로 한 장 찍어 카드 그림에 (찍는 동안은 빈 칸). */
  private thumbs: CarThumbs | null = null;

  private fillThumbs(): void {
    const imgs = [...this.view.querySelectorAll<HTMLImageElement>('img[data-thumb]')];
    if (!imgs.length) return;
    const thumbs = (this.thumbs ??= new CarThumbs());
    for (const img of imgs) {
      const carId = img.dataset.thumb!;
      void thumbs.get(carId, async () => {
        if (!(await ensureModels(carId))) return null;
        return findCar(carId).createVisual(undefined, 0, true);
      }).then((url) => { if (url && img.isConnected) { img.src = url; img.classList.add('ready'); } });
    }
  }

  private designBody(): string {
    const s = this.selection;
    const list = this.drawnList;
    const looks = [
      card('look:default', '기본 디자인', '클래스 차 기본 색', s.drawn ? '' : 'selected'),
      ...(Array.isArray(list) ? list.map((d) => card(`look:${d.source === 'asset' ? 'asset' : 'drawn'}:${d.id}`, `${d.thumbnailUrl ? `<img class="rc-look-thumb" src="${esc(d.thumbnailUrl)}" alt="">` : swatches(d.colors)}${esc(lookDisplayName(d))}`, d.source === 'asset' ? '내 커스텀 차량' : '내가 그린 차 · 외형만', `${d.thumbnailUrl ? 'rc-look-with-thumb ' : ''}${carKeyOf(s.drawn) === racingLookKey(d) ? 'selected' : ''}`)) : []),
    ].join('');
    const listNote = list === null ? '내 디자인을 불러오는 중…' : list === 'guest' ? '로그인하면 내 차량 디자인을 입힐 수 있어요.' : list.length ? '' : '아직 커스텀 차량이 없어요.';
    return `<div class="rc-grid">${looks}</div>${s.drawn ? this.hideDriverChip() : ''}${listNote ? `<p class="rc-note">${listNote}</p>` : ''}
      <p class="rc-note">디자인은 겉모습만 바꿔요.</p>
      ${this.viewDock()}${next('map')}`;
  }

  /**
   * 혼자 맵 화면 (4단계): 레이스 설정 한 줄씩 + 탭(동글서울 코스 · 랜덤 맵 · 오늘의 서킷) + 그 탭 내용 + 출발.
   * 고른 맵의 모양 · 거리 · 코너 · 예상 랩 · 특징은 오른쪽(mapFocus)에 한 번만. 랭크전은 서버가 고름 / 코스 고르기.
   */
  private soloMapBody(): string {
    const s = this.selection;
    const pickRanked = s.rankedMap === 'pick';
    const maps = s.mode === 'ranked'
      ? `<h2>랩 수</h2><div class="rc-chips">${LAP_OPTIONS.map((n) => chip(`laps:${n}`, `${n}랩`, n === s.laps)).join('')}</div>
        <div class="rc-tabs">${chip('rmap:server', '🎲 서버가 고름', !pickRanked)}${chip(`rpick:${pickRanked ? s.trackId : offeredTracks(s.tier)[0].id}`, '🏝️ 코스 고르기', pickRanked)}</div>
        ${pickRanked ? this.courseCards('rpick', true) : '<p class="rc-note">실제 맵 · 시드 풀에서 서버가 골라요 · 친구 7명.</p>'}`
      : this.mapChoices();
    return `${this.raceSettings()}${maps}${this.mapFocus()}
      <button type="button" class="rc-start" data-act="start">출발 ▶ <small>Enter</small></button>`;
  }

  /**
   * 코스 카드: 같은 코스의 정방향 · 역방향(`…-rev`)을 카드 하나로 · 카드 안 정방향 | 역방향 토글.
   * 카드에는 코스 모양 · 이름 · 난이도 별만 (나머지는 오른쪽 상세). act = 'track'(맵 고르기) · 'rpick'(랭크전 코스).
   */
  private courseCards(act: 'track' | 'rpick', chosen: boolean): string {
    const s = this.selection;
    const tracks = act === 'rpick' ? offeredTracks(s.tier) : this.soloTracks();
    const groups: { base: string; fwd?: (typeof tracks)[number]; rev?: (typeof tracks)[number] }[] = [];
    for (const t of tracks) {
      const base = t.id.replace(/-rev$/, '');
      let g = groups.find((x) => x.base === base);
      if (!g) groups.push((g = { base }));
      if (t.id.endsWith('-rev')) g.rev = t; else g.fwd = t;
    }
    return `<div class="rc-grid rc-courses">${groups.map((g) => {
      const main = g.fwd ?? g.rev!;
      const on = chosen && (g.fwd?.id === s.trackId || g.rev?.id === s.trackId);
      const pick = on ? s.trackId : main.id;
      const i = INFO[main.id];
      const name = main.name.replace(/\s*역방향$/, '');
      const shape = i ? `<svg class="rc-minimap" viewBox="0 0 60 60" aria-hidden="true"><polygon points="${i.outline.map(([x, z]) => `${(4 + x * 52).toFixed(1)},${(4 + z * 52).toFixed(1)}`).join(' ')}"/></svg>` : '';
      const stars = i ? `<span class="rc-stars" aria-label="난이도 ${i.difficulty} / 5">${'★'.repeat(i.difficulty)}${'☆'.repeat(5 - i.difficulty)}</span>` : '';
      const dir = g.fwd && g.rev
        ? `<span class="rc-dir">${chip(`${act}:${g.fwd.id}`, '정방향', on && s.trackId === g.fwd.id)}${chip(`${act}:${g.rev.id}`, '역방향', on && s.trackId === g.rev.id)}</span>` : '';
      return `<div class="rc-card rc-course ${on ? 'selected' : ''}" data-act="${act}:${pick}" role="button" tabindex="0">${shape}<strong>${esc(name)}</strong>${stars}${dir}</div>`;
    }).join('')}</div>`;
  }

  /** 멀티 맵 화면: 방 만들기(방 설정 · 맵) 또는 참가할 방 맵 확인. */
  private roomMapBody(): string {
    const s = this.selection;
    const err = this.multi.error ? `<p class="rc-note rc-record">${esc(this.multi.error)}</p>` : '';
    const j = this.joining;
    if (j) {
      return `${err}<div class="rc-grid">${card('', `${j.kind === 'RANKED' ? '🎖️' : '🤝'} ${esc(j.name)}`, `${mapName(j.tier as TierId, j.mapId)} · ${j.laps}랩 · ${j.capacity}명${j.aiFill ? ' · 친구 자동 초대' : ''}`, 'selected')}</div>
        <p class="rc-note">맵 · 랩은 방장이 정했어요. 차 · 디자인 · 스탯은 참가할 때 잠겨요.</p>
        <button type="button" class="rc-start" data-act="mjoin-go">참가 ▶ <small>Enter</small></button>`;
    }
    const d = this.multi.draft;
    const ranked = d.kind === 'RANKED';
    // 방장이 맵 고르기 (랭크방은 검증된 실제 맵만, 아케이드방은 오늘의 서킷도) · 안 고르면 서버가
    const maps = `<div class="rc-grid rc-tracks">${card('mmap:server', '🎲 서버가 고름', `${findTier(s.tier).name} 맵 중에서`, d.map === 'server' ? 'selected' : '')}
          ${offeredTracks(s.tier).map((t) => trackCard(t, s.tier, d.map === 'pick' && s.map === 'track' && t.id === s.trackId)).join('')}
          ${ranked ? '' : card('map:daily', '📅 오늘의 서킷', `${kstDate()} · ${findTier(s.tier).name}`, d.map === 'pick' && s.map === 'daily' ? 'selected' : '')}</div>`;
    return `${err}${maps}
      <h2>방 설정</h2><p class="rc-note">${ranked ? '🎖️ 랭크방 · 같은 클래스만 · 자동 초대 없이 4명 이상 · 순위로 RP · 경험치' : '🎮 아케이드방 · 모든 클래스 · 아이템 · 경험치 · RP 없음'}</p>
      <div class="rc-chips">${CAPACITY_OPTIONS.filter((n) => !ranked || n >= 4).map((n) => chip(`mcap:${n}`, `${n}명`, n === d.capacity)).join('')}</div>
      <div class="rc-chips">${LAP_OPTIONS.map((n) => chip(`mlaps:${n}`, `${n}랩`, n === d.laps)).join('')}${ranked ? '' : chip('mai', '친구 초대하기', d.aiFill)}</div>${ranked ? '' : this.aiCountChips()}
      <button type="button" class="rc-start" data-act="mcreate">방 만들기 ▶ <small>Enter</small></button>`;
  }

  /**
   * 이번 판 사람들 = 동글서울 주민: AI 선수(이름 · 레이싱 슈트 · 헬멧, 카트는 자리에 앉음)와 관중 외형 6가지.
   * names 가 있으면(랭크전 서버 AI · 같이 달리는 주민) 그 이름의 주민을, 없으면 시드로 고른다. 주민을 못 불러오면 예전 그대로.
   */
  private async raceNpcs(tier: TierId, count: number, seed: number, names?: string[]): Promise<{ aiDrivers?: { name: string; look?: unknown }[]; crowdLooks?: NpcLookLite[] }> {
    try {
      const roster = await racingNpcRoster();
      const palette = CLASS_PALETTES[classOfTier(tier)];
      const picked = names?.length
        ? names.map((n) => roster.find((x) => x.name === n) ?? { code: '', name: n, tag: '', look: null as unknown as Record<string, unknown> })
        : pickNpcs(roster, count, seed);
      const aiDrivers = picked.slice(0, Math.max(count, names?.length ?? 0)).map((n, i) => ({ name: n.name, look: n.look ? racingLook(n.look, seed + i, { palette, number: i + 2 }) : undefined }));
      const crowdLooks = pickNpcs(roster, 6, seed + 99).map((n) => n.look as NpcLookLite);
      return { aiDrivers, crowdLooks };
    } catch (e) {
      console.warn('island residents for race failed', e);
      return {};
    }
  }

  /** 마지막 고른 것 (클래스 · 차 · 맵 · 랩 · 상대 수 · F1 보조) — 이 브라우저에만, 다음에 센터를 열면 그대로. */
  private saveLast(): void {
    const s = this.selection;
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ tier: s.tier, carId: s.carId, trackId: s.trackId, map: s.map === 'random' ? 'track' : s.map, laps: s.laps, ai: s.ai, diamondAssist: s.diamondAssist, rankedMap: s.rankedMap }));
    } catch { /* 저장 못 함: 다음에 기본값 */ }
  }

  /** 되살리기: 없어진 클래스 · 차 · 맵(검증 목록에서 빠짐)은 그 클래스 첫 것으로. */
  private restoreLast(): void {
    let v: Partial<RaceSelection> | null = null;
    try { v = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as Partial<RaceSelection> | null; } catch { v = null; }
    if (!v || typeof v !== 'object') return;
    const s = this.selection;
    if (v.tier && TIERS.some((t) => t.id === v.tier)) s.tier = v.tier;
    s.carId = typeof v.carId === 'string' && classCarIds(s.tier).includes(v.carId) ? v.carId : tierCars(s.tier)[0].id;
    // 예전 카트 블록 서킷 (정방향 · 역방향 · 1.0~1.4 km v2)은 같은 구의 새 코스로 (2026-11-22 0.5 km 로 줄이며 id 가 …-v3)
    const saved = typeof v.trackId === 'string' ? v.trackId.replace(/^(seoul-isl-kart-[a-z]+)(-rev|-v2)?$/, '$1-v3') : null;
    s.trackId = saved && casualTracks(s.tier).some((t) => t.id === saved) ? saved : offeredTracks(s.tier)[0].id;
    if (v.map === 'track' || v.map === 'daily') s.map = v.map;
    if (typeof v.laps === 'number' && LAP_OPTIONS.includes(v.laps)) s.laps = v.laps;
    if (typeof v.ai === 'number' && AI_OPTIONS.includes(v.ai)) s.ai = v.ai;
    if (typeof v.diamondAssist === 'string' && DIAMOND_ASSISTS.some((a) => a.id === v.diamondAssist)) s.diamondAssist = v.diamondAssist;
    if (v.rankedMap === 'pick' || v.rankedMap === 'server') s.rankedMap = v.rankedMap;
  }

  /** 공통 흐름 시작: 혼자(모드 화면) · 멀티 방 만들기 · 방 참가. */
  private beginSolo(): void {
    this.playType = 'solo';
    this.joining = null;
    if (this.selection.mode === 'practice' || this.selection.mode === 'ranked') this.selection.mode = 'race';
    this.show('mode');
  }

  private beginRoom(kind: RoomDraft['kind']): void {
    const s = this.selection;
    this.playType = 'multiplayer';
    this.joining = null;
    this.multi.error = '';
    this.multi.draft.kind = kind;
    if (kind === 'RANKED' && this.multi.draft.capacity < 4) this.multi.draft.capacity = 4;
    const tiers = this.classChoices();
    if (!tiers.includes(s.tier)) this.pickTier(tiers[0]);
    if (s.map === 'random') s.map = 'track'; // 방은 랜덤 시드 맵 없음
    this.show('class');
  }

  private beginJoin(room: RoomView): void {
    this.playType = 'multiplayer';
    this.joining = room;
    this.multi.error = '';
    if (this.selection.tier !== room.tier) this.pickTier(room.tier as TierId);
    this.show('car');
  }

  /** 레이스 설정(상대 수 · 랩 · 보조 · 그래픽)이 있는 화면: 공통 흐름은 맵 화면, 예전 흐름은 설정 화면. */
  private settingsScreen(): Screen {
    return this.flow === 'unified' ? 'map' : 'settings';
  }

  /** 방 만들기 맵 화면에서 맵을 누르면 '고른 맵' 방 (서버가 고름 → 고른 맵). */
  private pickRoomMap(): void {
    if (this.flow === 'unified' && this.playType === 'multiplayer' && !this.joining) this.multi.draft.map = 'pick';
  }

  /** 클래스 바꾸기: 그 클래스 차 · 맵으로 맞춤. */
  private pickTier(tier: TierId): void {
    const s = this.selection;
    s.tier = tier;
    if (!classCarIds(tier).includes(s.carId)) s.carId = tierCars(tier)[0].id;
    this.fitTrack();
  }

  /** 다음 해금 안내 한 줄 (지금 레벨 · 다음 클래스). */
  private levelHint(): string {
    const xp = this.profile?.xp;
    const n = nextUnlock(xp);
    if (!n) return '';
    const lv = xp?.level ?? 1;
    return `레이싱 레벨 ${lv}${this.member() ? '' : ' (로그인하면 경험치가 쌓여요)'} · 레벨 ${n.level}이 되면 ${esc(n.name)}이(가) 열려요.`;
  }

  /** 랭크전 카드: 티어가 오를수록 카트 → 투어링카 → GT3 → F1 (지금 내 티어를 표시). */
  private rankedCard(): string {
    const s = this.selection;
    if (!this.member()) return card('', '🎖️ 랭크전', '로그인하면 할 수 있어요 · 카트에서 시작해 F1 까지', 'rc-ranked disabled');
    const mine = this.profile?.tier;
    const ladder = TIERS.map((t) => `<i class="${t.id === mine ? 'on' : ''}">${t.name}</i>`).join('<b>›</b>');
    const sub = mine ? `${findTier(mine).name} · 친구 7명 · 3랩 · 맵은 서버가 · 순위로 RP` : '랭크 정보를 불러오는 중…';
    return `<button type="button" class="rc-card rc-ranked ${!mine ? 'disabled' : s.mode === 'ranked' ? 'selected' : ''}" ${mine ? 'data-act="mode:ranked"' : 'disabled'}>
      <strong>🎖️ 랭크전</strong><span>${sub}</span><span class="rc-ladder">${ladder}</span></button>`;
  }

  /** 홈: 왼쪽 = 달리기(바로 출발 크게 · 혼자 · 멀티), 오른쪽 = 랭킹 · 차고, 왼쪽 아래 = 보상함. */
  private homeBody(): string {
    const s = this.selection;
    const m = this.member();
    const login = (what: string) => `<span class="rc-tile-sub">로그인하면 ${what}</span>`;
    return `<p class="rc-collab"><span>동글 <em>서울</em></span><i aria-hidden="true">♥</i><b>×</b><strong>F1 RACING</strong></p>
      <p class="rc-lead">카트에서 F1까지, 티어로 올라가는 섬 레이싱 리그</p>
      <div class="rc-home">
        <section class="rc-play">
          <button type="button" class="rc-primary" data-act="go-mode"><b>🏁 혼자 하기</b>
            <span>랭크전 · 기본 레이스 · 아케이드</span><small>›</small></button>
          <div class="rc-links">
            ${m ? '<button type="button" class="rc-link" data-act="go-multi">👥 멀티 <small>방 만들기 · 코드로 참가</small> ›</button>'
              : '<button type="button" class="rc-link" disabled>👥 멀티 <small>로그인하면 할 수 있어요</small></button>'}
          </div>
        </section>
        <aside class="rc-side">
          <button type="button" class="rc-tile" ${m ? 'data-act="go-ranking"' : 'disabled'}><h3>🏆 랭킹 <small>›</small></h3>${m ? this.profileLine() + this.homeTopList() : login('볼 수 있어요')}</button>
          <button type="button" class="rc-tile rc-garage" data-act="go-garage"><h3>🔧 차고 <small>›</small></h3>${this.garagePreview()}</button>
        </aside>
        <button type="button" class="rc-gift${this.newGifts ? ' new' : ''}" ${m ? 'data-act="go-rewards"' : 'disabled'}>🎁 보상함 ${this.newGifts ? `<b class="rc-badge">${this.newGifts}</b><small>새 보상이 있어요</small>` : `<small>${m ? '승급 · 시즌 · 오늘의 서킷 보상' : '로그인하면 받을 수 있어요'}</small>`}</button>
      </div>`;
  }

  /** 홈 랭킹 패널: 상위 3명 (내가 밖이면 내 줄을 덧붙임). */
  private homeTopList(): string {
    const t = this.homeTop;
    if (!t) return '';
    if (!t.rows.length) return '<span class="rc-tile-sub">아직 순위가 없어요 — 첫 1위를 노려 보세요</span>';
    const row = (r: RankingRow) => `<li class="${r.me ? 'me' : ''}"><b>${r.rank}</b>${esc(r.nickname)}<span>${r.rp} RP</span></li>`;
    const mine = t.mine && !t.rows.some((r) => r.me) ? `<li class="gap">⋯</li>${row(t.mine)}` : '';
    return `<ol class="rc-top">${t.rows.map(row).join('')}${mine}</ol>`;
  }

  /** 홈 차고 패널: 차 그림(몸 색) · 이름 · 스탯 막대. */
  private garagePreview(): string {
    const s = this.selection;
    const car = tierCars(s.tier).find((c) => c.id === s.carId) ?? tierCars(s.tier)[0];
    const body = hex(this.activeLivery()?.color ?? car.spec.color);
    const st = this.currentStats();
    const bars = STAT_DEFS.map((d) => `<span class="rc-mini"><em>${d.name}</em><i class="rc-bar"><b style="width:${(st[d.id] / STAT_RULES.max) * 100}%"></b></i></span>`).join('');
    return `<div class="rc-car-row"><svg class="rc-car rc-garage-icon" viewBox="0 0 120 64" aria-hidden="true"><path d="M10 29 60 7l50 22v29H10Z" fill="${body}"/><path d="M17 31 60 13l43 18" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M29 31h62v27H29Z" fill="var(--rc-card)" stroke="var(--rc-ink)" stroke-width="3"/><path d="M32 38h56M32 45h56M32 52h56" stroke="var(--rc-line)" stroke-width="2"/><path d="M12 58h96" stroke="var(--rc-ink)" stroke-width="4" stroke-linecap="round"/></svg>
      <span><strong>${s.drawn ? `🎨 ${esc(s.drawn.name)}` : esc(`${car.spec.brand} ${car.spec.model}`)}</strong><span class="rc-tile-sub">${findTier(s.tier).name} · 스탯 ${STAT_RULES.total} 분배</span></span></div>
      <div class="rc-minis">${bars}</div>`;
  }

  private resultBody(): string {
    if (this.opts.companion) return this.companionResultBody(this.opts.companion);
    if (this.netRace) return this.netResultBody();
    if (this.selection.mode === 'ranked') return this.rankedResultBody();
    const r = this.result;
    const head = !r ? '<p class="rc-lead">기록 없음</p>'
      : r.position ? `<p class="rc-place">${this.record?.response?.finishRank ?? r.position}위로 완주!</p>`
      : '<p class="rc-place">연습 끝</p>';
    const rows = r?.rows.length
      ? `<ol class="rc-standings">${r.rows.map((x, i) => `<li class="${x.isPlayer ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.name)}<span>${x.time}</span></li>`).join('')}</ol>`
      : '';
    return `${head}${rows}<p class="rc-note">최고 랩 ${r?.bestLap ?? '—'}</p>${this.recordLine()}
      <div class="rc-actions"><button type="button" class="rc-start" data-act="again">다시 달리기</button><button type="button" class="rc-secondary" data-act="island">서울섬으로 돌아가기</button></div>`;
  }

  private readonly onClick = (e: MouseEvent): void => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || el.hasAttribute('disabled')) return;
    const [act, value] = parseRacingAction(el.dataset.act!);
    const s = this.selection;
    if (act === 'back') this.back();
    else if (act === 'island') { if (this.opts.companion) this.endCompanion(); else this.leaveToIsland(); }
    else if (act === 'go-mode') this.beginSolo();
    else if (act === 'go-garage') this.openGarage();
    else if (act === 'go-ranking') this.openRanking();
    else if (act === 'go-rewards') void this.openRewards();
    else if (act === 'gold-livery') { s.goldLivery = !s.goldLivery; this.show('rewards'); }
    else if (act === 'go-multi') void this.openMulti();
    else if (act === 'mtier') { this.multi.tier = value as TierId; void this.loadRooms(); }
    else if (act === 'mrefresh') void this.loadRooms();
    else if (act === 'mkind') { this.multi.draft.kind = value as RoomDraft['kind']; if (value === 'RANKED' && this.multi.draft.capacity < 4) this.multi.draft.capacity = 4; this.show('multi'); }
    else if (act === 'mcap') { this.multi.draft.capacity = Number(value); this.show(this.flow === 'unified' ? 'map' : 'multi'); }
    else if (act === 'mlaps') { this.multi.draft.laps = Number(value); this.show(this.flow === 'unified' ? 'map' : 'multi'); }
    else if (act === 'mai') { this.multi.draft.aiFill = !this.multi.draft.aiFill; this.show(this.flow === 'unified' ? 'map' : 'multi'); }
    else if (act === 'maicount') { this.multi.draft.aiCount = Number(value); this.show(this.flow === 'unified' ? 'map' : 'multi'); }
    else if (act === 'mmap') { this.multi.draft.map = value as RoomDraft['map']; this.show(this.flow === 'unified' ? 'map' : 'multi'); }
    else if (act === 'mnew') this.beginRoom(value as RoomDraft['kind']);
    else if (act === 'mcreate') void this.enterRoom(() => racingRoomApi.create(this.createBody()));
    else if (act === 'mjoin' && this.flow === 'unified') { const room = this.multi.rooms?.find((r) => r.id === value); if (room) this.beginJoin(room); }
    else if (act === 'mjoin-go') { const room = this.joining; if (room) void this.enterRoom(() => racingRoomApi.join(room.id, this.carBody(room.tier as TierId))); }
    else if (act === 'mjoin') void this.enterRoom(() => racingRoomApi.join(value, this.carBody((this.multi.rooms?.find((r) => r.id === value)?.tier ?? null) as TierId | null)));
    else if (act === 'mcode') {
      // 초대 문구를 통째로 붙여 넣어도 코드만 골라 냄
      const code = roomCodeFrom(this.root.querySelector<HTMLInputElement>('.rc-code')?.value ?? '');
      if (code) void this.enterRoom(() => racingRoomApi.joinByCode(code, this.carBody(null)));
    }
    else if (act === 'lcopy') void this.copyRoomCode();
    else if (act === 'lcar') { s.carId = value; this.room?.setCar(this.carBody((this.room?.room.tier ?? s.tier) as TierId)); this.show('lobby'); }
    else if (act === 'lready') this.room?.ready(!this.myRoomPlayer()?.ready);
    else if (act === 'lstart') this.room?.start();
    else if (act === 'lleave') { this.lobbyAgents = { open: false, items: null, picked: new Set(), busy: false }; void this.leaveRoom(); }
    else if (act === 'hidedriver') this.toggleHideDriver();
    else if (act === 'lagents') void this.loadLobbyAgents();
    else if (act === 'lagents-close') { this.lobbyAgents = { open: false, items: null, picked: new Set(), busy: false }; this.show('lobby'); }
    else if (act === 'lagents-go') void this.inviteLobbyAgents();
    else if (act === 'lagent') { const p = this.lobbyAgents.picked; if (p.has(value)) p.delete(value); else p.add(value); this.show('lobby'); }
    else if (act === 'rtier') { this.ranking.tier = value as TierId; this.ranking.mapId = ''; void this.loadRanking(); }
    else if (act === 'rscope') { this.ranking.scope = value as Scope; void this.loadRanking(); }
    else if (act === 'rmap') { this.ranking.mapId = value; void this.loadRanking(); }
    else if (act === 'gtier') { s.tier = value as TierId; s.carId = tierCars(s.tier)[0].id; this.fitTrack(); this.garageWhy = recommendStats(s.drawn?.shape ?? null).why; this.show('garage'); }
    else if (act === 'look') void this.pickLook(value);
    else if (act === 'random-color') this.randomizeBaseColor();
    else if (act === 'stat') this.changeStat(value as StatId, Number(el.dataset.d));
    else if (act === 'preset') this.applyPreset(value as DrivingPresetId);
    else if (act === 'next') this.show(value as Screen);
    // 연습 카드 = 혼자(practice) 또는 AI 레이스(race): 지금 고른 상대 수로 정함
    else if (act === 'mode') { s.mode = value as RaceSelection['mode']; if (s.mode === 'ranked') this.fitRankedTier(); this.show('mode'); }
    else if (act === 'tier' && this.flow === 'unified') { if (this.classChoices().includes(value as TierId) && this.tierOpen(value as TierId)) this.pickTier(value as TierId); this.show('class'); }
    else if (act === 'tier') { if (this.tierOpen(value as TierId)) { s.tier = value as TierId; s.carId = tierCars(s.tier)[0].id; this.fitTrack(); } else this.notify(`${findTier(value as TierId).name}: ${lockLabel(value as TierId)}`); this.show('car'); }
    else if (act === 'car') { s.carId = value; this.show('car'); }
    else if (act === 'model') { const m = classModels(s.tier).find((x) => x.key === value); if (m && !m.carIds.includes(s.carId)) s.carId = m.carId; this.show('car'); }
    // 보기 버튼: 공통 흐름은 오른쪽 패독 장면 카메라 (같은 버튼 다시 = 패독 시점으로), 예전 흐름 · 차고는 패널 안 미리보기
    else if (act === 'pview' && this.flow === 'unified' && this.paddock) { this.paddock.setView(this.paddock.viewState().mode === value ? 'default' : value as PaddockView); this.show(this.screen); }
    else if (act === 'pzoom' && this.flow === 'unified' && this.paddock) { this.paddock.zoomBy(value === 'in' ? 1 / 1.2 : 1.2); this.show(this.screen); }
    else if (act === 'pview') { if (value === 'auto') this.preview?.setAutoRotate(true); else this.preview?.setView(value as PreviewView); this.show(this.screen); }
    else if (act === 'pzoom') { const z = this.preview?.state().zoom ?? 1; this.preview?.setZoom(value === 'in' ? z / 1.2 : z * 1.2); }
    else if (act === 'assist') { s.diamondAssist = value; this.show(this.settingsScreen()); }
    else if (act === 'track') { s.trackId = value; s.map = 'track'; this.pickRoomMap(); this.show('map'); }
    else if (act === 'rmap') { s.rankedMap = 'server'; this.show('map'); }
    else if (act === 'rpick') { s.rankedMap = 'pick'; s.trackId = value; s.map = 'track'; this.show('map'); }
    else if (act === 'lmap') { this.room?.setMap(value); }
    else if (act === 'map') { s.map = value as RaceSelection['map']; this.pickRoomMap(); this.show('map'); }
    else if (act === 'reroll') { s.seed = newSeed(); this.show('map'); }
    else if (act === 'ai') { const n = Number(value); if (s.mode === 'arcade') s.ai = n; else { s.mode = n ? 'race' : 'practice'; if (n) s.ai = n; } this.show(this.settingsScreen()); }
    else if (act === 'laps') { s.laps = Number(value); this.saveLast(); this.show(this.settingsScreen()); }
    else if (act === 'quality') { s.quality = value as QualityTier; saveTier(s.quality); this.show(this.settingsScreen()); }
    else if (act === 'trailer') { setTrailerEnabled(value === 'on'); this.show(this.settingsScreen()); }
    else if (act === 'videoToggle') { setTrailerEnabled(!trailerEnabled()); this.show(this.screen); }
    else if (act === 'start' || act === 'again') void this.startRace();
    else if (act === 'home') { this.endSession(); this.show('home'); }
  };

  private readonly onChange = (e: Event): void => {
    const el = e.target as HTMLInputElement;
    if (!el.classList.contains('rc-seed')) return;
    const seed = Math.floor(Number(el.value));
    if (Number.isFinite(seed) && seed >= 1 && seed <= 999_999_999) this.selection.seed = seed;
    el.value = String(this.selection.seed);
    // 다시 그리지 않는다: 입력칸을 벗어나며 누른 버튼(다음)의 클릭이 사라지지 않게.
    const sub = this.root.querySelector('[data-act="map:random"] span');
    if (sub) sub.textContent = sub.textContent!.replace(/시드 \d+/, `시드 ${this.selection.seed}`);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.session && this.screen === 'race') return; // 레이스 중 키는 세션이
    if (e.repeat) return;
    if (e.code === 'Escape') { e.preventDefault(); this.back(); }
    else if (e.code === 'Enter' && this.flow === 'unified' && this.screen === 'map') {
      e.preventDefault();
      this.root.querySelector<HTMLElement>('.rc-start[data-act]')?.click(); // 출발 · 방 만들기 · 참가 (화면 버튼 그대로)
    }
    else if (e.code === 'Enter' && (this.screen === 'map' || (this.screen === 'settings' && this.selection.mode === 'ranked'))) { e.preventDefault(); void this.startRace(); }
  };

  private back(): void {
    if (this.opts.companion) { this.endCompanion(); return; } // 같이 달리기는 메뉴가 없다 → 섬으로
    if (this.screen === 'home') { this.close(); this.opts.onExit(); return; }
    if (this.screen === 'lobby' || (this.screen === 'result' && this.netRace)) { void this.leaveRoom(); return; }
    if (this.screen === 'loading') { this.loadToken++; this.endSession(); this.show(this.flow === 'unified' || this.selection.mode !== 'ranked' ? 'map' : 'settings'); return; }
    if (this.screen === 'result') { this.endSession(); this.show('home'); return; }
    if (this.screen === 'garage') { this.show(this.garageReturn); return; }
    const flowTo = this.flow === 'unified' ? flowBack(this.screen, this.playType, !!this.joining) : null;
    if (flowTo) { if (flowTo === 'multi') void this.openMulti(); else this.show(flowTo as Screen); return; }
    const to = BACK[this.screen];
    if (to) this.show(to);
  }

  // --- 차고 ---------------------------------------------------------------

  /** 디자인과 독립적인 클래스 주행 수치 (저장한 것, 없으면 기본 배분). */
  currentStats(): Stats {
    const s = this.selection;
    return loadBuild(s.tier, 'default')?.stats ?? drivingPreset(s.tier, 'balanced');
  }

  /** 현재 기본 도장 · 그린 차 · 황금 도장을 하나의 외형으로 합친다. */
  private activeLivery(): Livery | null {
    const s = this.selection;
    if (s.goldLivery && s.tier === 'diamond' && this.hasGoldLivery()) return GOLD_LIVERY;
    if (s.drawn?.livery) return s.drawn.livery;
    if (s.baseColor != null) return { color: s.baseColor, accent: findCar(s.carId).spec.accent };
    return null;
  }

  /** 티어를 바꾸면 그 티어 실제 맵 목록 안의 맵으로 (실버 · 골드 서울, 플래티넘 · 다이아 F1). */
  private fitTrack(): void {
    const list = casualTracks(this.selection.tier);
    if (!list.some((t) => t.id === this.selection.trackId)) this.selection.trackId = list[0].id;
  }

  /** 혼자 맵 고르기 목록: 연습 · AI 레이스 · 아케이드 = casual 포함, 랭크전 = 서버 맵(offer)만. */
  private soloTracks(): ReturnType<typeof offeredTracks> {
    return this.selection.mode === 'ranked' ? offeredTracks(this.selection.tier) : casualTracks(this.selection.tier);
  }

  private statLine(): string {
    const st = this.currentStats();
    return STAT_DEFS.map((d) => st[d.id]).join(' · ');
  }

  /** 차고에서 뒤로 · 다음: 차 화면에서 왔으면 차(다음 = 설정), 홈에서 왔으면 홈. */
  private garageReturn: Screen = 'home';

  private openGarage(): void {
    this.garageReturn = this.screen === 'car' || this.screen === 'design' ? this.screen : 'home';
    this.garageWhy = recommendStats(this.selection.drawn?.shape ?? null).why;
    this.show(this.screen);
    if (this.drawnList === null) void this.loadDrawnList();
  }

  private async loadDrawnList(): Promise<void> {
    try {
      const [{ listDrawnVehicles }, { myVehicles }] = await Promise.all([
        import('../../api/drawnVehicleApi.js'), import('../../api/vehicleApi.js'),
      ]);
      const [drawn, assets] = await Promise.allSettled([listDrawnVehicles(), myVehicles()]);
      if (drawn.status === 'rejected' && assets.status === 'rejected') throw drawn.reason;
      const { market } = await import('../../game/market.js');
      this.drawnList = [
        ...(drawn.status === 'fulfilled' ? ((drawn.value as { items?: DrawnItem[] } | null)?.items ?? []).map((item) => ({ ...item, source: 'drawn' as const })) : []),
        ...(assets.status === 'fulfilled' ? racingAssetLooks(assets.value).map((item) => ({ ...item, name: market.carName(item.id) || item.name })) as DrawnItem[] : []),
      ];
    } catch {
      this.drawnList = 'guest';
    }
    if (!this.closed && (this.screen === 'garage' || this.screen === 'design')) this.show(this.screen);
  }

  /** 고른 그린 차 3D 모델을 버림 (다른 외형 · 센터 닫기). */
  private dropDrawnModel(): void {
    const m = this.selection.drawn?.model;
    if (m) void disposeDrawn(m);
    if (this.selection.drawn) this.selection.drawn.model = null;
  }

  private async pickLook(key: string): Promise<void> {
    const s = this.selection;
    const from: Screen = this.screen === 'design' ? 'design' : 'garage';
    if (key === 'default') {
      this.dropDrawnModel();
      s.drawn = null;
    } else if (key.startsWith('asset:')) {
      const id = key.slice(6);
      try {
        const { myVehicles } = await import('../../api/vehicleApi.js');
        const item = racingAssetLooks(await myVehicles()).find((look) => look.id === id);
        if (!item) return;
        const { loadVehicleGlb } = await import('../../game/myVehicle.js');
        const assetBody = await loadVehicleGlb(id, item.glbUrl);
        if (this.closed) return;
        this.dropDrawnModel();
        s.drawn = { source: 'asset', id, name: item.name, livery: null, shape: null, assetBody, appearance: item.appearance };
      } catch { return; }
    } else {
      try {
        const id = key.startsWith('drawn:') ? key.slice(6) : key;
        const { getDrawnVehicle } = await import('../../api/drawnVehicleApi.js');
        const v = (await getDrawnVehicle(id)) as { id: string; name?: string; mesh?: { aspect?: number; parts?: { polygon: [number, number][] }[]; paint?: { labels?: number[] } }; look?: Parameters<typeof liveryFromLook>[0] };
        // 6b: 색 · 무늬 + 옆면 그림(실루엣)을 티어 틀 옆면에
        const livery = liveryFromLook(v.look, regionAreas(v.mesh?.paint?.labels));
        const art = drawnArtFromSaved(v as Parameters<typeof drawnArtFromSaved>[0]);
        // 그린 차 모양 그대로 타기: 섬과 같은 3D 모델 (못 만들면 예전처럼 색 · 무늬만 클래스 틀에)
        const model = await import('../../vehicle/drawing3d/savedModel.js').then((m) => m.loadSavedModel(v, { symmetric: true })).then((r) => r.model as DrawnModel).catch(() => null);
        if (this.closed) { if (model) void disposeDrawn(model); return; }
        this.dropDrawnModel();
        s.drawn = { source: 'drawn', id: v.id, name: v.name || '내 그림 차', livery: livery && art ? { ...livery, art } : livery, shape: shapeOfMesh(v.mesh), model };
      } catch {
        return;
      }
    }
    if (this.closed) return;
    this.garageWhy = recommendStats(s.drawn?.shape ?? null).why;
    if (this.screen === from) this.show(from); // 불러오는 동안 다른 화면으로 갔으면 그대로
  }

  private changeStat(id: StatId, delta: number): void {
    const s = this.selection;
    this.storeBuild({ tier: s.tier, carKey: 'default', stats: adjustStat(this.currentStats(), id, delta), source: 'manual', updatedAt: new Date().toISOString() });
    this.show('garage');
  }

  private applyPreset(id: DrivingPresetId): void {
    const s = this.selection;
    this.garageWhy = [];
    this.storeBuild({ tier: s.tier, carKey: 'default', stats: drivingPreset(s.tier, id), source: 'recommend', updatedAt: new Date().toISOString() });
    this.show(this.screen);
  }

  private randomizeBaseColor(): void {
    const current = this.selection.baseColor ?? findCar(this.selection.carId).spec.color;
    const choices = VEHICLE_COLORS.filter((c) => c !== current);
    this.selection.baseColor = choices[Math.floor(Math.random() * choices.length)];
    this.show(this.screen);
  }

  private garageBody(): string {
    const s = this.selection;
    const st = this.currentStats();
    const build = loadBuild(s.tier, 'default');
    const list = this.drawnList;
    const looks = [
      card('look:default', '기본 차량', '티어 기본 차량 · 색상 변경 가능', s.drawn ? '' : 'selected'),
      ...(Array.isArray(list) ? list.map((d) => card(`look:${d.source === 'asset' ? 'asset' : 'drawn'}:${d.id}`, `${swatches(d.colors)}${esc(lookDisplayName(d))}`, d.source === 'asset' ? '내 커스텀 차량' : '내가 그린 차 · 색 · 무늬', carKeyOf(s.drawn) === racingLookKey(d) ? 'selected' : '')) : []),
    ].join('');
    const listNote = list === null ? '내 차량을 불러오는 중…' : list === 'guest' ? '로그인하면 내 차량 디자인을 입힐 수 있어요.' : list.length ? '' : '아직 커스텀 차량이 없어요.';
    const { min, max, total } = STAT_RULES;
    const activePreset = DRIVING_PRESETS.find((p) => {
      const preset = drivingPreset(s.tier, p.id);
      return STAT_DEFS.every((d) => preset[d.id] === st[d.id]);
    });
    const presets = DRIVING_PRESETS.map((p) => chip(`preset:${p.id}`, p.name, activePreset?.id === p.id, p.note)).join('');
    const bars = STAT_DEFS.map((d) => {
      const v = st[d.id];
      return `<div class="rc-stat"><span class="rc-stat-name" title="${esc(d.physics)}">${d.name}</span>
        <button type="button" class="rc-chip" data-act="stat:${d.id}" data-d="-2"${v <= min ? ' disabled' : ''}>−</button>
        <i class="rc-bar"><b style="width:${((v - min) / (max - min)) * 100}%"></b></i>
        <button type="button" class="rc-chip" data-act="stat:${d.id}" data-d="2"${v >= max ? ' disabled' : ''}>+</button>
        <strong>${v}</strong></div>`;
    }).join('');
    const paint = s.baseColor ?? findCar(s.carId).spec.color;
    const paintControl = s.drawn ? this.hideDriverChip() : `<div class="rc-chips"><button type="button" class="rc-chip" data-act="random-color"><i class="rc-swatch" style="background:${hex(paint)}"></i> 랜덤 색상</button><span class="rc-note">누를 때마다 새 색</span></div>`;
    const allocation = build?.source === 'manual' ? '직접 조정한 분배' : activePreset ? `${findTier(s.tier).name} ${activePreset.name} 자동 배분` : '자동 배분';
    return `<h2>티어</h2><div class="rc-chips">${TIERS.map((t) => chip(`gtier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name}${this.tierOpen(t.id) ? '' : ' 🔒'}`, t.id === s.tier, this.tierOpen(t.id) ? '' : `${lockLabel(t.id)} · 스탯은 미리 맞춰 둘 수 있어요`)).join('')}</div>
      <h2>외형</h2><div class="rc-preview-slot" aria-label="고른 외형 미리보기"></div><div class="rc-grid">${looks}</div>${paintControl}${listNote ? `<p class="rc-note">${listNote}</p>` : ''}
      <p class="rc-note">기본 차량도 색을 바꿀 수 있어요. 내가 그린 차는 모양 그대로 달려요. 부딪히는 크기 · 무게는 클래스 기본.</p>
      <h2>자동 배분</h2><div class="rc-chips">${presets}</div>
      <p class="rc-note">클래스별 특성을 반영해 한 번에 배분해요. F1은 최고속 배분 한도가 가장 높아요.</p>
      <h2>스탯 (합계 ${total} · 한 스탯 ${min}~${max})</h2>${bars}
      <p class="rc-note">${allocation} · 끝까지 올려도 ±8% 라 실력이 더 커요. 이 클래스에 저장돼요.</p>
      <div class="rc-actions">${this.garageReturn === 'design' ? next('map') : this.garageReturn === 'car' ? next(this.flow === 'unified' ? 'design' : 'settings') : '<button type="button" class="rc-start" data-act="go-mode">혼자 하기 ▶</button>'}</div>`;
  }

  private async startRace(): Promise<void> {
    this.endSession();
    this.result = null;
    this.show('loading');
    const token = ++this.loadToken;
    const s = this.selection;
    if (s.mode === 'ranked') this.fitRankedTier(); // 승급 · 강등 뒤 다음 판은 새 티어
    if (!this.tierOpen(s.tier)) {
      this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">${esc(findTier(s.tier).name)}은(는) 레이싱 레벨 ${unlockLevel(s.tier)}부터 탈 수 있어요.</p>`;
      return;
    }
    this.saveLast();
    const stats = this.currentStats();
    this.record = null;
    let trackId = s.map === 'random' ? randomTrackId(s.tier, s.seed) : s.map === 'daily' ? dailyTrackId(s.tier) : s.trackId;
    let ai = s.mode === 'race' ? s.ai : s.mode === 'arcade' ? Math.max(1, s.ai) : 0;
    let laps = s.laps;
    let ticket: Promise<AiSchedule | null> = Promise.resolve(null);
    let aiNames: string[] | undefined;
    let schedule: AiSchedule | null = null;
    if (s.mode === 'ranked') {
      // 랭크전: 서버가 맵 · 랩 · AI 수를 정한다 → 티켓을 먼저 받고 그 맵을 불러옴
      try {
        const t = await this.startRankedTicket(stats);
        if (token !== this.loadToken) return;
        trackId = t.mapId;
        ai = t.aiCount;
        laps = t.laps;
        aiNames = t.ai?.map((x) => x.name); // 화면 속 AI 도 서버 순위표와 같은 주민
        schedule = t;
      } catch (err) {
        if (token !== this.loadToken) return;
        this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">랭크전을 시작하지 못했어요: ${esc(errorMessage(err))}</p>`;
        return;
      }
    } else {
      ticket = this.startTicket(trackId, stats);
    }
    try {
      // AI 자리 = 서버가 앉힌 에이전트 (이름 · 섬 옷): 티켓을 먼저 받아 차에 앉힌다 (티켓이 경기 시계보다 먼저인 것은 그대로)
      const seated = (schedule ?? (await ticket))?.agents ?? [];
      if (token !== this.loadToken) return;
      const [{ RacingSession }, npcs] = await Promise.all([import('../core/RacingSession'), this.raceNpcs(s.tier, ai, s.seed + trackId.length, aiNames)]);
      if (token !== this.loadToken) return;
      const people = withAgentDrivers(npcs, seated);
      const session = await RacingSession.create(this.container, {
        ...people,
        trackId,
        carId: s.carId,
        tier: s.tier,
        // 랭크전은 클래스 기본 보조만 (F1 = 자동 보정 없음), 연습 · AI 레이스는 F1 연습 보조를 고를 수 있음
        assist: findTier(s.tier).assistOptional && s.mode !== 'ranked' ? DIAMOND_ASSISTS.find((a) => a.id === s.diamondAssist)?.assist : undefined,
        assistProfile: assistProfileFor(s.tier, s.mode === 'ranked' ? 'off' : s.diamondAssist),
        stats,
        livery: this.activeLivery(),
        // 그린 차는 모든 클래스(카트 · GT4 · GT3 · F1)에서 그린 몸통 그대로 (성능 · 충돌은 클래스 틀)
        drawnBody: await bodyOf(s.drawn),
        hideDriver: this.hideDriver,
        driverLook: this.opts.look?.(),
        playerName: this.opts.nickname?.() ?? undefined,
        ai,
        laps,
        items: s.mode === 'arcade',
        itemSeed: s.seed,
        quality: s.quality,
        onExit: () => this.onSessionExit(session),
        onFinish: (r) => this.onSessionFinish(session, r),
      });
      if (token !== this.loadToken) { session.dispose(); return; }
      session.root.classList.add('in-center');
      this.session = session;
      await session.prepare();
      const fromTicket = await ticket; // 출발 티켓이 경기 시계보다 먼저 (서버: 경기 시간 ≤ 티켓 뒤 지난 시간)
      if (token !== this.loadToken) return;
      // 서버 AI 기록대로 화면 속 AI 가 들어오게 (눈으로 본 순위 = 서버 순위 · 경험치)
      const sched = schedule ?? fromTicket;
      const num = (x: number | string | null | undefined) => (x == null ? null : Number(x));
      if (sched?.ai?.length) session.setAiSchedule(sched.ai.map((x) => Number(x.time)), num(sched.aiLap), num(sched.aiStart));
      session.start();
      this.show('race');
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.endSession();
      this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">레이싱을 시작하지 못했어요: ${esc(err instanceof Error ? err.message : String(err))}</p>`;
    }
  }

  /** 레이스 중 Esc: 연습은 결과(최고 랩), 레이스는 기권하고 홈. */
  private onSessionExit(session: RacingSession): void {
    if (session !== this.session) return;
    const practice = this.selection.mode === 'practice';
    const ranked = this.selection.mode === 'ranked';
    this.result = practice || ranked ? session.result() : null;
    if (!practice && !this.finished) this.submitRecord(session.result(), true); // AI 레이스 · 랭크전 기권 = 미완주 기록
    this.endSession();
    this.show(practice || ranked ? 'result' : 'home'); // 랭크전 기권도 RP 변화를 보여 줌
  }

  /** 결승선: 차들은 계속 달리고 그 위에 결과 패널 (다시 달리기 · 홈으로에서 세션 정리). */
  private onSessionFinish(session: RacingSession, r: RaceResult): void {
    if (session !== this.session) return;
    this.result = r;
    this.finished = true;
    this.submitRecord(r, false);
    this.show('result');
  }

  // --- 기록 (4a) -----------------------------------------------------------

  /** 회원 · AI 레이스 · 기록하는 맵이면 출발 티켓. 실패해도 경기는 그대로 (기록만 안 함). */
  private async startTicket(mapId: string, stats: Stats): Promise<AiSchedule | null> {
    const s = this.selection;
    this.finished = false;
    // 기본 레이스 · 아케이드 (아케이드는 서버 AI 기록 없이 완주 경험치만, 기록 · 랭킹에는 안 들어감)
    if ((s.mode !== 'race' && s.mode !== 'arcade') || !this.member()) return null;
    // 다른 클래스 코스(maps.json casual): 서버 기준 랩이 없어 기록하지 않음 (AI 는 화면 속 실력 그대로)
    if (s.map === 'track' && !isRecordTrack(s.tier, mapId)) {
      this.record = { raceId: randomId(), state: 'off', message: '연습 · 아케이드 전용 맵' };
      return null;
    }
    if (s.map === 'random') {
      try {
        if (!(await loadSeedPool(s.tier)).seeds.some((x) => x.seed === s.seed)) return null; // 풀 밖 시드: 연습 · 친선만
      } catch {
        return null;
      }
    }
    const rec: RaceRecord = (this.record = { raceId: randomId(), state: 'starting' });
    try {
      const res = (await racingLeagueApi.start({ ...(s.mode === 'arcade' ? { mode: 'arcade' } : {}), raceId: rec.raceId, tier: s.tier, carId: s.carId, carKey: carKeyOf(s.drawn), stats, mapId, laps: s.laps, aiCount: s.ai, assistProfile: assistProfileFor(s.tier, s.diamondAssist) })) as AiSchedule;
      rec.state = 'ready';
      return res;
    } catch (e) {
      rec.state = 'off';
      rec.message = errorMessage(e);
      return null;
    }
  }

  /** 랭크전 티켓: 내 랭크 티어로, 맵 · 랩 · AI 는 서버가. */
  private async startRankedTicket(stats: Stats): Promise<{ mapId: string; laps: number; aiCount: number } & AiSchedule> {
    const s = this.selection;
    this.finished = false;
    const rec: RaceRecord = (this.record = { raceId: randomId(), state: 'starting' });
    const res = (await racingLeagueApi.start({ mode: 'ranked', raceId: rec.raceId, tier: s.tier, carId: s.carId, carKey: carKeyOf(s.drawn), stats, assistProfile: assistProfileFor(s.tier),
      laps: s.laps, ...(s.rankedMap === 'pick' && offeredTracks(s.tier).some((t) => t.id === s.trackId) ? { mapId: s.trackId } : {}) })) as
      { mapId: string; laps: number; aiCount: number } & AiSchedule;
    rec.state = 'ready';
    return res;
  }

  /** 랭크전은 내 랭크 티어 차로. */
  private fitRankedTier(): void {
    const s = this.selection;
    const tier = this.profile?.tier;
    if (!tier || s.tier === tier || this.profile?.demoUnlock) return; // 데모: 고른 클래스 그대로
    s.tier = tier;
    s.carId = tierCars(tier)[0].id;
    this.fitTrack();
  }

  /** 결과 한 번: 구간 시각(경기 시계, 지난 순서) · 순위. 같은 key 재전송은 서버가 같은 응답. */
  private submitRecord(r: RaceResult, dnf: boolean): void {
    const rec = this.record;
    if (!rec || rec.state !== 'ready') return;
    const round = (t: number) => Math.round(t * 1000) / 1000;
    const splits = r.sectorTimes.map((t, i) => ({ lap: Math.floor(i / SECTORS) + 1, sector: i % SECTORS, t: round(t) }));
    const body = !dnf && r.finished && r.finishTime !== null
      ? { raceId: rec.raceId, dnf: false, finishRank: r.position, finishTime: round(r.finishTime), splits }
      : { raceId: rec.raceId, dnf: true, splits };
    rec.state = 'saving';
    rec.key ??= randomId();
    const refresh = () => { if (!this.closed && this.screen === 'result' && this.record === rec) this.show('result'); };
    racingLeagueApi.submit(body, rec.key).then((res: RaceRecord['response']) => {
      rec.state = 'saved';
      rec.response = res;
      void npcOnboarding.refresh();
      void this.loadProfile(); // 랭킹 카드 레벨 · 경험치 (혼자 하기도)
      const note = unlockNotice(res?.xp?.unlocked);
      if (note) { this.notify(note); this.session?.toast(note); }
      refresh();
    }, (e: unknown) => {
      rec.state = 'error';
      rec.message = errorMessage(e);
      refresh();
    });
  }

  private recordLine(): string {
    const rec = this.record;
    if (!rec) return (this.selection.mode === 'race' || this.selection.mode === 'arcade') && !this.member() ? '<p class="rc-note">로그인하면 기록 · 경험치가 저장돼요.</p>' : '';
    if (rec.state === 'saving' || rec.state === 'ready' || rec.state === 'starting') return '<p class="rc-note rc-record">기록 저장 중…</p>';
    if (rec.state === 'saved') {
      const best = rec.response?.records;
      const tags = [best?.newBestFinish ? '🏆 최고 기록' : '', best?.newBestLap ? '⏱️ 최고 랩' : ''].filter(Boolean).join(' · ');
      return `<p class="rc-note rc-record">✅ 기록 저장됨${tags ? ` — ${tags}` : ''}</p>${xpLine(rec.response?.xp)}`;
    }
    return `<p class="rc-note rc-record">기록하지 않았어요${rec.message ? `: ${esc(rec.message)}` : ''}</p>`;
  }

  // --- 랭크 (4b) ------------------------------------------------------------

  private profileLine(): string {
    if (!this.member()) return '<p class="rc-note">로그인하면 랭크전 · 랭킹을 할 수 있어요.</p>';
    const p = this.profile;
    if (!p) return '<p class="rc-note">랭크 정보를 불러오는 중…</p>';
    const t = findTier(p.tier);
    return `<div class="rc-rank"><i class="rc-swatch" style="background:${t.color}"></i><strong>${t.name} ${p.rp} RP</strong>
      <i class="rc-bar"><b style="width:${(p.rp / p.rpMax) * 100}%"></b></i>
      <span>${p.series ? seriesText(p.series) : p.rank ? `티어 ${p.rank}위` : '첫 랭크전을 달려 보세요'} · 시즌 ${p.season}${daysLeft(p.seasonEndsAt)}</span>
      ${p.xp ? `<span class="rc-xp">레벨 ${p.xp.level} · 경험치 ${p.xp.xp} <i class="rc-bar"><b style="width:${((p.xp.xp - p.xp.levelAt) / Math.max(1, p.xp.nextLevelAt - p.xp.levelAt)) * 100}%"></b></i></span>` : ''}
      ${p.xp?.mastery ? `<span class="rc-tile-sub">🏁 영구 숙련 Lv ${p.xp.mastery.level}/${p.xp.mastery.maxLevel}${p.xp.mastery.nextLevelXp == null ? ' · 최고 숙련 달성' : ` · 다음 레벨까지 ${p.xp.mastery.nextLevelXp - p.xp.mastery.xp}`}</span>` : ''}
      ${p.xp && nextUnlock(p.xp) ? `<span class="rc-tile-sub">🔒 레벨 ${nextUnlock(p.xp)!.level}: ${esc(nextUnlock(p.xp)!.name)}</span>` : ''}</div>`;
  }

  // --- 보상함 (6a) ----------------------------------------------------------

  private rewards: { rows: RewardRow[] | null; error: string } = { rows: null, error: '' };

  private hasGoldLivery(): boolean {
    return !!this.rewards.rows?.some((r) => r.kind === 'livery' && r.ref === 'gold');
  }

  private async openRewards(): Promise<void> {
    this.rewards = { rows: null, error: '' };
    this.newGifts = 0;
    this.show('rewards');
    try {
      const page = (await racingLeagueApi.rewards()) as { items: RewardRow[] };
      this.rewards.rows = page.items;
      racingLeagueApi.rewardsSeen().catch(() => {}); // 목록에는 이번 신규 상태를 남기고, 다음 입장부터 읽음 처리
    } catch (e) {
      this.rewards.error = errorMessage(e) || '보상함을 불러오지 못했어요.';
    }
    if (!this.closed && this.screen === 'rewards') this.show('rewards');
  }

  private rewardsBody(): string {
    const r = this.rewards;
    const promotion = REWARD_RULES.promotion as Record<string, { label: string; emoji: string; coins?: number }>;
    const roadmap = TIERS.slice(1).map((t, i) => {
      const reward = promotion[t.id];
      const from = TIERS[i];
      return `<div><small>${from.name} → ${t.name}</small><strong>${reward.emoji} ${esc(reward.label)}</strong><span>+${reward.coins ?? 0}냥</span></div>`;
    }).join('');
    const guide = `<div class="rc-reward-roadmap">${roadmap}</div><p class="rc-note">승급 전리품은 처음 오를 때 한 번 · 강등돼도 유지. 시즌 F1 클래스 1~3위 헬멧·칭호, 상위 10명 트로피, 티어 상위 10% 배지. 오늘의 서킷 1위는 칭호 + 500냥.</p>`;
    if (r.error) return `${guide}<p class="rc-note">${esc(r.error)}</p>`;
    if (!r.rows) return `${guide}<p class="rc-loading">불러오는 중…</p>`;
    const now = Date.now();
    const row = (x: RewardRow) => {
      const where = REWARD_WHERE[x.kind] ?? '';
      const live = x.kind === 'title' && x.expiresAt ? (Date.parse(x.expiresAt) > now ? ` · ${new Date(x.expiresAt).toLocaleDateString('ko-KR')}까지 이름표 위` : ' · 기간 끝남') : '';
      return `<li class="${x.seen ? '' : 'new'}"><b>${REWARD_ICON[x.kind] ?? '🎁'}</b> ${esc(x.label)}${x.seen ? '' : '<em>NEW</em>'}<span>${where}${live}${x.coins ? ` · +${x.coins}냥` : ''}</span></li>`;
    };
    const fresh = r.rows.filter((x) => !x.seen);
    const rows = r.rows.map(row).join('');
    const gold = this.hasGoldLivery()
      ? `<div class="rc-actions"><button type="button" class="${this.selection.goldLivery ? 'rc-start' : 'rc-secondary'}" data-act="gold-livery">황금 F1 리버리 ${this.selection.goldLivery ? '켜짐' : '꺼짐'} (F1 클래스)</button></div>` : '';
    return `${guide}${fresh.length ? `<h2>새로 얻은 전리품</h2><ol class="rc-standings rc-loot">${fresh.map(row).join('')}</ol>` : ''}
      <h2>내가 받은 보상</h2>${rows ? `<ol class="rc-standings rc-loot">${rows}</ol>` : '<p class="rc-note">아직 받은 보상이 없어요. 랭크전으로 승급해 보세요!</p>'}${gold}`;
  }

  private rankedResultBody(): string {
    const rec = this.record;
    const res = rec?.state === 'saved' ? rec.response : undefined;
    if (!res) {
      const pending = rec && (rec.state === 'saving' || rec.state === 'ready' || rec.state === 'starting');
      return `<p class="rc-lead">${pending ? '서버가 순위를 계산하는 중…' : `랭크전 기록을 내지 못했어요${rec?.message ? `: ${esc(rec.message)}` : ''}`}</p>
        <div class="rc-actions"><button type="button" class="rc-secondary" data-act="island">서울섬으로 돌아가기</button></div>`;
    }
    const fmt = (t: number | null) => (t === null ? '미완주' : formatTime(t));
    const rows = (res.standings ?? []).map((x, i) => `<li class="${x.me ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.name)}<span>${fmt(x.time)}</span></li>`).join('');
    const c = res.rank;
    if (!c) // 데모: 내 클래스가 아닌 차로 달린 판 → 순위만
      return `<p class="rc-place">${res.finishRank}위</p><p class="rc-note">데모 판: 내 클래스가 아닌 차라 RP 는 그대로예요.</p><ol class="rc-standings">${rows}</ol>
        ${xpLine(res.xp)}
        <div class="rc-actions"><button type="button" class="rc-start" data-act="again">다시 달리기</button><button type="button" class="rc-secondary" data-act="island">서울섬으로 돌아가기</button></div>`;
    const sign = c.delta > 0 ? `+${c.delta}` : String(c.delta);
    const tierText = c.tier !== c.tierBefore ? `${findTier(c.tierBefore).name} → ${findTier(c.tier).name}` : findTier(c.tier).name;
    const dnf = res.standings?.find((x) => x.me)?.time == null;
    const tierIndex = TIERS.findIndex((t) => t.id === c.tier);
    const nextTier = TIERS[tierIndex + 1];
    const rpMax = this.profile?.rpMax ?? 1000;
    const remainingRp = nextTier ? Math.max(0, rpMax - c.rp) : 0;
    const xp = res.xp;
    const remainingXp = xp ? Math.max(0, xp.nextLevelAt - xp.xp) : null;
    return `<p class="rc-place">${res.finishRank}위${dnf ? ' (미완주)' : ''}</p>
      <p class="rc-lead">${tierText} ${c.rpBefore} → <strong>${c.rp} RP</strong>${c.delta && !c.event?.startsWith('relegation_started') ? ` (${sign})` : ''}</p>
      <div class="rc-result-progress">
        <div><small>이번 경기</small><strong>${c.delta >= 0 ? '+' : ''}${c.delta} RP</strong></div>
        <div><small>현재 포인트</small><strong>${c.rp} RP</strong></div>
        <div><small>${nextTier ? `다음 ${nextTier.name}까지` : '최고 클래스'}</small><strong>${nextTier ? `${remainingRp} RP` : 'F1 달성'}</strong></div>
        ${xp ? `<div><small>경험치 획득</small><strong>+${xp.points} XP</strong><span>레벨 ${xp.level + 1}까지 ${remainingXp} XP</span></div>` : ''}
      </div>
      ${c.event ? `<p class="rc-note rc-record">${EVENT_TEXT[c.event] ?? c.event}${c.series ? ` · ${seriesText(c.series)}` : ''}</p>` : c.series ? `<p class="rc-note">${seriesText(c.series)}</p>` : ''}
      ${c.rewards?.length ? `<p class="rc-note rc-record">🎁 승급 보상: ${c.rewards.map(esc).join(' · ')} — 보상함에서 확인</p>` : ''}
      ${xpLine(res.xp)}
      <ol class="rc-standings">${rows}</ol>
      <p class="rc-note">순위는 참가자들의 경기 기록과 내 완주 시간으로 정해요.</p>
      <div class="rc-actions"><button type="button" class="rc-start" data-act="again">다음 랭크전</button><button type="button" class="rc-secondary" data-act="island">서울섬으로 돌아가기</button></div>`;
  }

  private openRanking(): void {
    this.ranking.tier = this.profile?.tier ?? this.selection.tier;
    this.ranking.mapId = '';
    void this.loadRanking();
  }

  private async loadRanking(): Promise<void> {
    const r = this.ranking;
    r.rows = null;
    r.maps = null;
    r.error = '';
    this.show('ranking');
    const want = `${r.tier}|${r.scope}|${r.mapId}`;
    try {
      if (r.mapId) {
        const page = (await racingLeagueApi.mapRankings(r.tier, r.mapId, r.scope)) as { items: MapRow[] };
        if (want !== `${r.tier}|${r.scope}|${r.mapId}`) return;
        r.maps = page.items;
      } else {
        const page = (await racingLeagueApi.rankings(r.tier, r.scope)) as { items: RankingRow[]; mine?: RankingRow };
        if (want !== `${r.tier}|${r.scope}|${r.mapId}`) return;
        r.rows = page.items;
        r.mineRow = page.mine ?? null;
      }
    } catch (e) {
      r.error = errorMessage(e) || '랭킹을 불러오지 못했어요.';
    }
    if (!this.closed && this.screen === 'ranking') this.show('ranking');
  }

  private rankingBody(): string {
    const r = this.ranking;
    const maps = [...tierTracks(r.tier).map((t) => ({ id: t.id, name: t.name })), { id: dailyTrackId(r.tier), name: '📅 오늘의 서킷' }];
    const scopes: [Scope, string][] = [['all', '전체'], ['friends', '친구'], ['me', '나']];
    let list: string;
    if (r.error) list = `<p class="rc-note">${esc(r.error)}</p>`;
    else if (r.mapId ? !r.maps : !r.rows) list = '<p class="rc-loading">불러오는 중…</p>';
    else if (r.mapId) list = r.maps!.length
      ? `<ol class="rc-standings">${r.maps!.map((x) => `<li class="${x.me ? 'me' : ''}"><b>${x.rank}</b> ${esc(x.nickname)}<span>랩 ${formatTime(x.bestLap)}${x.bestFinish ? ` · 완주 ${formatTime(x.bestFinish)}` : ''}</span></li>`).join('')}</ol>`
      : '<p class="rc-note">아직 이 맵 기록이 없어요.</p>';
    else list = r.rows!.length
      ? `<ol class="rc-standings">${r.rows!.map((x) => `<li class="${x.me ? 'me' : ''}"><b>${x.rank}</b> ${esc(x.nickname)}<span>${x.rp} RP${x.series === 'promotion' ? ' 🔥' : x.series === 'relegation' ? ' ⚠️' : ''}</span></li>`).join('')}</ol>
        ${r.mineRow && !r.rows!.some((x) => x.me) ? `<p class="rc-note">내 순위 ${r.mineRow.rank}위 · ${r.mineRow.rp} RP</p>` : ''}`
      : '<p class="rc-note">아직 이 티어에서 랭크전을 달린 사람이 없어요.</p>';
    return `<h2>티어</h2><div class="rc-chips">${TIERS.map((t) => chip(`rtier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name}`, t.id === r.tier)).join('')}</div>
      <h2>보기</h2><div class="rc-chips">${scopes.map(([id, name]) => chip(`rscope:${id}`, name, id === r.scope)).join('')}</div>
      <h2>순위</h2><div class="rc-chips">${chip('rmap:', '🎖️ RP 순위 (시즌)', !r.mapId)}${maps.map((m) => chip(`rmap:${m.id}`, esc(m.name), m.id === r.mapId)).join('')}</div>
      ${list}`;
  }

  private endSession(): void {
    this.session?.dispose();
    this.session = null;
  }

  // --- 멀티 (5단계) ------------------------------------------------------------

  /** 멀티 화면: 참가 중인 대기 방이 있으면 그 대기실로. */
  private async openMulti(): Promise<void> {
    this.joining = null;
    this.multi.tier = this.profile?.tier ?? this.selection.tier;
    this.multi.error = '';
    this.show('multi');
    try {
      const mine = (await racingRoomApi.mine()) as RoomView | null;
      if (mine?.id && mine.phase === 'waiting' && !this.closed) { await this.connectRoom(mine); return; }
    } catch {
      /* 없음 */
    }
    await this.loadRooms();
  }

  private async loadRooms(): Promise<void> {
    const m = this.multi;
    m.rooms = null;
    if (this.screen === 'multi') this.show('multi');
    const want = m.tier;
    try {
      const res = (await racingRoomApi.list(m.tier)) as { items: RoomView[] };
      if (want !== m.tier) return;
      m.rooms = res.items;
    } catch (e) {
      m.rooms = [];
      m.error = errorMessage(e) || '방 목록을 불러오지 못했어요.';
    }
    if (!this.closed && this.screen === 'multi') this.show('multi');
  }

  /** 방 티어의 차 · 스탯 (참가할 때 잠김). 같은 티어면 고른 차 · 그린 차, 아니면 그 티어 첫 차 기본 색. */
  private carBody(tier: TierId | null): { carId: string; carKey: string; stats: Stats; assistProfile: AssistProfileId; livery?: Pick<Livery, 'color' | 'accent' | 'pattern'> } {
    const s = this.selection;
    const t = tier ?? s.tier;
    const same = t === s.tier;
    const carKey = same ? carKeyOf(s.drawn) : 'default';
    return {
      carId: same ? s.carId : tierCars(t)[0].id,
      carKey,
      stats: loadBuild(t, 'default')?.stats ?? drivingPreset(t, 'balanced'),
      assistProfile: assistProfileFor(t), // 방 판은 클래스 기본 보조 (다이아 보조 고르기는 혼자만)
      // 내 디자인 색 · 무늬: 다른 참가자 화면에도 같은 외형 (서버가 검사, 성능과 무관)
      ...(same && this.activeLivery() ? { livery: { color: this.activeLivery()!.color, accent: this.activeLivery()!.accent, pattern: this.activeLivery()!.pattern ?? null } } : {}),
      // 그린 차 얼굴 숨기기: 다른 참가자 화면에도 같이
      ...(same && s.drawn && this.hideDriver ? { hideDriver: true } : {}),
    };
  }

  /** 그린 차에서 내 얼굴(운전자) 숨기기 — 뚜껑 있는 차를 그렸을 때. 이 브라우저에 기억. 기본은 보이기. */
  private hideDriver = readHideDriver();

  private hideDriverChip(): string {
    return `<div class="rc-chips"><button type="button" class="rc-chip${this.hideDriver ? ' selected' : ''}" data-act="hidedriver" aria-pressed="${this.hideDriver}">${this.hideDriver ? '🙈 얼굴 안 보이기 켜짐' : '🙂 얼굴 보이기'}</button><span class="rc-note">뚜껑 있는 커스텀 차량이면 얼굴을 숨겨요 (멀티에서 다른 사람 화면도)</span></div>`;
  }

  private toggleHideDriver(): void {
    this.hideDriver = !this.hideDriver;
    try { localStorage.setItem(HIDE_DRIVER_KEY, this.hideDriver ? '1' : '0'); } catch { /* 기억 못 함: 이번만 */ }
    const r = this.room?.room;
    if (r && r.phase === 'waiting') this.room!.setCar(this.carBody(r.tier as TierId));
    this.show(this.screen);
  }

  /** 친구 자동 초대 수 (친구 자동 초대 를 켰을 때): 빈자리 전부 · 1 ~ 정원-1 대. 친구 자동 초대 = 쉬는 에이전트 (모자라면 이름만 있는 AI) */
  private aiCountChips(): string {
    const d = this.multi.draft;
    if (d.kind === 'RANKED' || !d.aiFill) return '';
    const counts = Array.from({ length: Math.max(0, d.capacity - 1) }, (_, i) => i + 1);
    const current = d.aiCount >= 0 ? Math.min(d.aiCount, d.capacity - 1) : -1;
    return `<div class="rc-chips">${chip('maicount:-1', '빈자리 전부', current < 0)}${counts.map((n) => chip(`maicount:${n}`, `친구 ${n}명`, n === current)).join('')}</div>`;
  }

  private createBody(): Record<string, unknown> {
    const d = this.multi.draft;
    const ranked = d.kind === 'RANKED';
    // 공통 흐름: 클래스 화면에서 고른 클래스 (랭크방은 classChoices 가 내 랭크 티어로 잠금)
    const tier = ranked && !this.profile?.demoUnlock ? this.profile?.tier ?? this.selection.tier : this.flow === 'unified' || ranked ? this.selection.tier : this.multi.tier;
    const s = this.selection;
    const mapId = d.map === 'pick' && s.tier === tier ? (s.map === 'daily' && !ranked ? dailyTrackId(tier) : s.map === 'track' && offeredTracks(tier).some((t) => t.id === s.trackId) ? s.trackId : undefined) : undefined; // 혼자 전용 맵(casual)은 방에 못 씀
    const aiCount = !ranked && d.aiFill && d.aiCount >= 0 ? Math.min(d.aiCount, d.capacity - 1) : undefined;
    return { kind: d.kind, tier, capacity: d.capacity, laps: d.laps, aiFill: !ranked && d.aiFill, ...(aiCount !== undefined ? { aiCount } : {}), mapId, ...this.carBody(tier) };
  }

  private async enterRoom(request: () => Promise<unknown>): Promise<void> {
    this.multi.error = '';
    try {
      const room = (await request()) as RoomView;
      if (this.closed) { racingRoomApi.leave(room.id).catch(() => {}); return; }
      await this.connectRoom(room);
    } catch (e) {
      this.multi.error = errorMessage(e) || '방에 들어가지 못했어요.';
      if (this.screen === 'multi' || this.screen === 'map') this.show(this.screen); // 공통 흐름: 방 만들기 · 참가는 맵 화면에서
    }
  }

  private async connectRoom(room: RoomView): Promise<void> {
    const { RoomClient } = await import('../net/RoomClient');
    if (this.closed) return;
    this.room?.close();
    const client = (this.room = new RoomClient(room));
    this.netRace = false;
    client.onRoom = (r) => this.onRoomUpdate(client, r);
    client.onError = (message) => {
      if (client !== this.room) return;
      this.multi.error = message;
      if (this.screen === 'lobby') this.show('lobby');
    };
    // 대기실 참가 뒤에만 호출한다. 일반 NPC 동행이나 로그인하지 않은 사용자는 아무 일도 일어나지 않는다.
    await this.opts.scriptedRace?.().catch(() => null);
    this.show('lobby');
  }

  /** 대기실 코드 복사 결과 (버튼 글자 2.5초). */
  private copied: { at: number; ok: boolean } | null = null;

  /** 대기실 코드 복사: 친구에게 보낼 초대 문구째 클립보드로, 버튼에 결과 잠깐 (방 갱신으로 다시 그려도 유지). */
  private async copyRoomCode(): Promise<void> {
    const r = this.room?.room;
    if (!r) return;
    const ok = await copyText(roomInvite(r.code, findTier(r.tier as TierId).name, mapName(r.tier as TierId, r.mapId)));
    this.copied = { at: Date.now(), ok };
    if (this.screen === 'lobby') this.show('lobby');
    setTimeout(() => { if (this.screen === 'lobby') this.show('lobby'); }, 2600);
  }

  private onRoomUpdate(client: RoomClient, r: RoomView): void {
    if (client !== this.room || this.closed) return;
    if (r.phase === 'loading' && !this.netRace) { void this.startNetRace(client); return; }
    if (r.results && this.rankedRoomSeen !== r.id) {
      this.rankedRoomSeen = r.id;
      void this.loadProfile(); // RP · 레벨 · 경험치
      const note = unlockNotice((r.results.find((x) => x.key === r.me) as { xp?: XpChange | null } | undefined)?.xp?.unlocked);
      if (note) this.notify(note);
    }
    if (this.screen === 'lobby' && this.lobbyAgents.open) {
      // AI 주민 고르기 목록을 보는 동안에는 대기실에 보이는 것이 바뀔 때만 다시 그린다 (목록 스크롤 · 체크가 튀지 않게)
      const sign = lobbySignature(r);
      if (sign === this.lobbySign) return;
      this.lobbySign = sign;
    }
    if (this.screen === 'lobby' || (this.screen === 'result' && this.netRace)) this.show(this.screen);
  }

  private myRoomPlayer() {
    const r = this.room?.room;
    return r?.players.find((p) => p.id === r.me);
  }

  /** 방을 나감 (소켓 + REST). quiet = 센터를 닫는 중 (화면 안 바꿈). */
  private async leaveRoom(quiet = false): Promise<void> {
    const client = this.room;
    this.room = null;
    if (this.netRace) { this.netRace = false; this.loadToken++; this.endSession(); }
    if (client) {
      client.close();
      racingRoomApi.leave(client.room.id).catch(() => {});
    }
    if (!quiet && !this.closed) await this.openMulti();
  }

  private multiBody(): string {
    const m = this.multi;
    const d = m.draft;
    const ranked = d.kind === 'RANKED';
    const rankTier = this.profile?.tier;
    const list = m.rooms === null ? '<p class="rc-loading">방 목록을 불러오는 중…</p>'
      : m.rooms.length ? `<div class="rc-grid">${m.rooms.map((r) => card(`mjoin:${r.id}`, `${r.kind === 'RANKED' ? '🎖️' : '🎮'} ${esc(r.name)}`,
          `${mapName(r.tier as TierId, r.mapId)} · ${r.laps}랩 · ${r.players as unknown as number}/${r.capacity}명${r.aiFill ? ' · 친구 자동 초대' : ''}`,
          r.kind === 'RANKED' && r.tier !== rankTier && !this.profile?.demoUnlock ? 'disabled' : '')).join('')}</div>`
      : '<p class="rc-note">이 티어에 열린 방이 없어요. 방을 만들어 보세요.</p>';
    const s = this.selection;
    if (this.flow === 'unified') {
      // 방 만들기 · 참가 모두 혼자 하기와 같은 클래스 → 차 → 디자인 → 맵 화면으로
      return `${m.error ? `<p class="rc-note rc-record">${esc(m.error)}</p>` : ''}
        <h2>모드</h2><div class="rc-modes">
          ${card(rankTier ? 'mnew:RANKED' : '', '🎖️ 랭크 멀티', rankTier ? `${findTier(rankTier).name} · 사람 순위로 RP · 완주 경험치` : '랭크 정보를 불러오는 중…', rankTier ? '' : 'disabled')}
          ${card('mnew:ARCADE', '🎮 아케이드 멀티', '모든 클래스 · 아이템 · 친구 자동 초대 · 완주 경험치')}
        </div>
        <h2>방 목록</h2><div class="rc-chips">${TIERS.map((t) => chip(`mtier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name}`, t.id === m.tier)).join('')}<button type="button" class="rc-chip" data-act="mrefresh">↻ 새로 고침</button></div>
        ${list}
        <h2>코드로 참가</h2><div class="rc-chips"><input class="rc-code" maxlength="200" autocapitalize="characters" placeholder="방 코드 (초대 문구 붙여 넣기도 돼요)" aria-label="방 코드"><button type="button" class="rc-chip" data-act="mcode">참가</button></div>
        <p class="rc-note">코드로 참가하면 지금 고른 ${esc(findTier(s.tier).name)} 차로 들어가요 (방 클래스가 다르면 방 목록에서 참가하세요).</p>`;
    }
    const pickNote = s.tier === m.tier && s.map !== 'random' ? `📍 고른 맵 (${mapName(m.tier, s.map === 'daily' ? dailyTrackId(m.tier) : s.trackId)})` : '📍 고른 맵 (맵 화면에서 이 티어 실제 맵 · 오늘의 서킷을 고르면)';
    return `${m.error ? `<p class="rc-note rc-record">${esc(m.error)}</p>` : ''}
      <h2>코드로 참가</h2><div class="rc-chips"><input class="rc-code" maxlength="200" autocapitalize="characters" placeholder="방 코드 (초대 문구 붙여 넣기도 돼요)" aria-label="방 코드"><button type="button" class="rc-chip" data-act="mcode">참가</button></div>
      <h2>방 목록</h2><div class="rc-chips">${TIERS.map((t) => chip(`mtier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name}`, t.id === m.tier)).join('')}<button type="button" class="rc-chip" data-act="mrefresh">↻ 새로 고침</button></div>
      ${list}
      <h2>방 만들기</h2><div class="rc-chips">${chip('mkind:RANKED', '🎖️ 랭크', ranked, '사람 순위로 RP · 경험치')}${chip('mkind:ARCADE', '🎮 아케이드', !ranked, '모든 클래스 · 아이템 · 경험치')}</div>
      <p class="rc-note">${ranked ? `랭크 멀티: ${rankTier ? findTier(rankTier).name : '내 티어'} · 맵은 서버가 · 사람 4명 이상` : `아케이드 멀티: ${findTier(m.tier).name} · 아이템 · 기록과 완주 경험치`}</p>
      <h2>정원</h2><div class="rc-chips">${CAPACITY_OPTIONS.filter((n) => !ranked || n >= 4).map((n) => chip(`mcap:${n}`, `${n}명`, n === d.capacity)).join('')}</div>
      ${ranked ? '' : `<h2>랩 · 맵</h2><div class="rc-chips">${LAP_OPTIONS.map((n) => chip(`mlaps:${n}`, `${n}랩`, n === d.laps)).join('')}${chip('mai', '친구 초대하기', d.aiFill)}</div>${this.aiCountChips()}
        <div class="rc-chips">${chip('mmap:server', '🎲 서버가 고름', d.map === 'server')}${chip('mmap:pick', pickNote, d.map === 'pick')}</div>`}
      <p class="rc-note">내 차: ${findTier(ranked ? rankTier ?? s.tier : m.tier).name} 차 · 대기실에서 모두 고를 수 있어요.</p>
      <button type="button" class="rc-start" data-act="mcreate">방 만들기 ▶</button>`;
  }

  private lobbyBody(): string {
    const r = this.room?.room;
    if (!r) return '<p class="rc-loading">방에 연결하는 중…</p>';
    const me = this.myRoomPlayer();
    const host = r.host === r.me;
    const humans = r.players.filter((p) => !p.ai);
    const invited = r.invited ?? [];
    // 시연 동행은 서버 자동 주자(ai)이지만 대기실 한 자리와 출발 조건에는 포함된다.
    const active = r.players.filter((p) => !p.left);
    const seated = active.length + invited.length;
    const canStart = seated >= r.minPlayers && humans.every((p) => p.ready || p.id === r.host);
    const rows = [...r.players.map((p) => `<li class="${p.id === r.me ? 'me' : ''}"><b>${p.slot + 1}</b> ${esc(p.nickname)}${p.id === r.host ? ' 👑' : ''}
      <span>${p.carId ? esc(findCar(p.carId).spec.model) : p.ai ? '기본 차량' : '차 선택 중'} · ${p.ai ? '준비 완료' : p.id === r.host ? '방장' : p.ready ? '✅ 준비' : '대기'}${p.connected ? '' : ' · 연결 끊김'}</span></li>`),
      // 부른 주민 번호는 앉은 사람 · 서버 선수 다음부터 (예전엔 사람 수만 세서 나현 · 현민이 있으면 번호가 겹침)
      ...invited.map((p, i) => `<li><b>${active.length + i + 1}</b> ${esc(p.nickname)}<span>기본 차량 · ✅ 준비</span></li>`),
      ...(r.companions ?? []).map((p) => `<li><b>·</b> ${esc(p.nickname)}<span>준비 완료</span></li>`)].join('');
    const hint = seated < r.minPlayers ? `${r.minPlayers}명 이상 모여야 출발해요. 코드를 친구에게 알려 주세요.`
      : host ? (canStart ? '모두 준비됐어요.' : '모두 준비하면 출발할 수 있어요.') : '방장이 출발시키면 시작해요.';
    return `${this.multi.error ? `<p class="rc-note rc-record">${esc(this.multi.error)}</p>` : ''}
      <p class="rc-lead">${r.kind === 'RANKED' ? '🎖️ 랭크 멀티' : '🎮 아케이드 멀티'} · ${esc(r.name)}</p>
      <div class="rc-rank"><strong>코드 <span class="rc-room-code">${esc(r.code)}</span></strong><button type="button" class="rc-chip rc-copy" data-act="lcopy">${this.copied && Date.now() - this.copied.at < 2500 ? (this.copied.ok ? '✅ 복사됨 — 친구에게 붙여 넣기' : '복사가 막혔어요 — 코드를 직접 알려 주세요') : '📋 코드 복사'}</button><span>${findTier(r.tier as TierId).name} · ${mapName(r.tier as TierId, r.mapId)} · ${r.laps}랩 · ${seated}/${r.capacity}명${r.aiFill ? ' · 친구 자동 초대' : ''}</span></div>
      ${this.lobbyMapPreview(r.tier as TierId, r.mapId)}
      <ol class="rc-standings">${rows}</ol>
      ${host && r.phase === 'waiting' && seated < r.capacity ? this.lobbyResidents(r.capacity - seated) : ''}
      <h2>내 차량 고르기</h2><div class="rc-chips">${tierCars(r.tier as TierId).map((c) => chip(`lcar:${c.id}`, esc(`${c.spec.brand} ${c.spec.model}`), c.id === me?.carId)).join('')}</div>
      ${isCustomRacingLookKey(me?.carKey) ? this.hideDriverChip() : ''}
      <p class="rc-note">모두 대기실에서 차를 고른 뒤 준비해요. 차량을 바꾸면 준비가 풀려요.</p>
      ${host && r.phase === 'waiting' ? `<h2>맵 바꾸기 (방장)</h2><div class="rc-chips">${offeredTracks(r.tier as TierId).map((t) => chip(`lmap:${t.id}`, esc(t.name), t.id === r.mapId)).join('')}</div>
        <p class="rc-note">맵을 바꾸면 다른 사람 준비가 풀려요 — 바뀐 맵을 보고 다시 준비해요.</p>` : ''}
      <p class="rc-note">${hint}</p>
      <div class="rc-actions">${host ? `<button type="button" class="rc-start" data-act="lstart"${canStart ? '' : ' disabled'}>출발 ▶</button>` : `<button type="button" class="rc-start" data-act="lready">${me?.ready ? '준비 취소' : '준비'}</button>`}
      <button type="button" class="rc-secondary" data-act="lleave">나가기</button></div>`;
  }

  /** 대기실 AI 주민 부르기 (방장, 63빌딩 "AI 주민 고르기"와 같은 모양): 가까운 순 · 바쁜 주민은 이유와 함께 못 고름. */
  private lobbyResidents(free: number): string {
    const a = this.lobbyAgents;
    if (!a.open) return `<div class="rc-chips"><button type="button" class="rc-chip" data-act="lagents">AI 주민 부르기</button></div>`;
    const list = a.items === null ? '<p class="rc-loading">주민을 찾는 중…</p>' : a.items.length ? a.items.map((c) => {
      const off = c.state !== 'available';
      const label = [esc(c.name), c.distance == null ? '' : `${c.distance}m`, c.withMe ? '나와 대화 중' : '', off && c.reason ? `바쁨: ${esc(c.reason)}` : ''].filter(Boolean).join(' · ');
      return `<label class="rc-resident${off ? ' off' : ''}"><input type="checkbox" data-act="lagent:${esc(c.playerId)}"${a.picked.has(c.playerId) ? ' checked' : ''}${off ? ' disabled' : ''}> ${label}</label>`;
    }).join('') : '<p class="rc-note">부를 수 있는 AI 주민이 없어요.</p>';
    return `<fieldset class="rc-residents"><legend>AI 주민 고르기</legend>${list}</fieldset>
      <p class="rc-note">함께 달릴 AI 주민을 골라 주세요. 빈자리 ${free}개 · 가까운 순이에요.</p>
      <div class="rc-chips"><button type="button" class="rc-chip" data-act="lagents-go"${a.picked.size && a.picked.size <= free && !a.busy ? '' : ' disabled'}>부르기 (${a.picked.size}명)</button><button type="button" class="rc-chip" data-act="lagents-close">닫기</button></div>
      ${this.multi.error ? `<p class="rc-note rc-record" role="alert">${esc(this.multi.error)}</p>` : ''}`; // 못 부른 이유 (예: 랭크방엔 시연 주민 안 됨) — 맨 위 문구는 스크롤에 가려 안 보임
  }

  private async loadLobbyAgents(): Promise<void> {
    const id = this.room?.room.id;
    if (!id) return;
    this.lobbyAgents = { open: true, items: null, picked: new Set(), busy: false };
    this.lobbySign = this.room ? lobbySignature(this.room.room) : '';
    this.show('lobby');
    try {
      const res = (await racingRoomApi.agents(id)) as { items: LobbyAgent[] };
      if (this.room?.room.id === id && this.lobbyAgents.open) this.lobbyAgents.items = res.items;
    } catch (e) { this.multi.error = (e as Error).message; this.lobbyAgents.items = []; }
    this.show('lobby');
  }

  private async inviteLobbyAgents(): Promise<void> {
    const id = this.room?.room.id, a = this.lobbyAgents;
    if (!id || !a.picked.size || a.busy) return;
    a.busy = true;
    try {
      await racingRoomApi.inviteAgents(id, [...a.picked]);
      this.multi.error = '';
      this.lobbyAgents = { open: false, items: null, picked: new Set(), busy: false };
    } catch (e) { this.multi.error = (e as Error).message; a.busy = false; }
    this.show('lobby');
  }

  /** 같은 방 참가자의 그린 차 3D 모델 (섬 remoteCars 와 같은 방식, 4초 안에 못 받으면 null → 기본 차). */
  private async remoteDrawnModel(roomId: string, playerId: string): Promise<DrawnModel | null> {
    try {
      const saved = await Promise.race([racingRoomApi.drawn(roomId, playerId), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))]);
      const { loadSavedModel } = await import('../../vehicle/drawing3d/savedModel.js');
      return ((await loadSavedModel(saved, { symmetric: true })).model as DrawnModel) ?? null;
    } catch (e) {
      console.warn('remote drawn car failed', e);
      return null;
    }
  }

  /** The selected GLB is fetched by a fellow racer, not from their own garage. */
  private async remoteAssetBody(roomId: string, playerId: string): Promise<(() => THREE.Object3D) | null> {
    try {
      const asset = await Promise.race([
        racingRoomApi.asset(roomId, playerId),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
      ]) as { id: string; glbUrl: string; appearance?: unknown };
      const { loadVehicleGlb } = await import('../../game/myVehicle.js');
      const assetBody = await loadVehicleGlb(asset.id, asset.glbUrl);
      return assetBodyFactory({ assetBody, appearance: asset.appearance });
    } catch (e) {
      console.warn('remote AI vehicle failed', e);
      return null;
    }
  }

  /** 방장이 출발 → 서버 loading: 맵 · 차를 불러오고 loaded, 초록불은 서버 시계 (NetRace). */
  private async startNetRace(client: RoomClient): Promise<void> {
    const r = client.room;
    const me = r.players.find((p) => p.id === r.me);
    if (!me) return;
    this.netRace = true;
    this.endSession();
    this.result = null;
    this.finished = false;
    this.record = null;
    this.show('loading');
    const token = ++this.loadToken;
    const tier = r.tier as TierId;
    const cars = tierCars(tier);
    const host = r.host === r.me;
    const grid = [...r.players].sort((a, b) => a.slot - b.slot).map((p) => ({
      name: p.nickname,
      carId: p.carId ?? cars[p.slot % cars.length].id,
      stats: (p.stats as Stats | null) ?? null,
      livery: (p.livery as Livery | null | undefined) ?? null, // 원격 참가자도 그 사람 디자인 색 · 무늬
      driver: (p.id === r.me ? 'me' : p.ai && host ? 'ai' : 'remote') as 'me' | 'ai' | 'remote',
      look: p.look ?? (p.ai ? fallbackLook(p.nickname, p.slot) : undefined), // 운전석에 앉는 그 사람 섬 캐릭터 (서버 선수 = 그 주민 외형, 없으면 같은 이름 · 아무 섬 주민)
      hideDriver: !!p.hideDriver,
      drawnBody: null as (() => THREE.Object3D) | null,
    }));
    // Other racers' selected bodies. If unavailable, keep the class car as a fallback.
    const mount = await mountBodyFn();
    await Promise.all([...r.players].sort((a, b) => a.slot - b.slot).map(async (p, i) => {
      if (p.id === r.me || !p.id) return;
      if (p.carKey?.startsWith('asset:')) {
        grid[i].drawnBody = await this.remoteAssetBody(r.id, p.id);
      } else if (p.carKey?.startsWith('drawn:')) {
        const model = await this.remoteDrawnModel(r.id, p.id);
        if (model) grid[i].drawnBody = drawnBodyOf(model, mount);
      }
    }));
    const owned = new Set(grid.flatMap((g, slot) => (g.driver === 'remote' ? [] : [slot])));
    // 서버가 외형을 못 준 서버 선수(예: 현민 외형 원본 플레이어를 못 찾음) → 빈 운전석 대신 섬 주민 외형
    if (grid.some((g) => g.look === FALLBACK)) {
      const roster = await racingNpcRoster().catch(() => []);
      for (const [i, g] of grid.entries()) if (g.look === FALLBACK) g.look = (roster.find((n) => n.name === g.name) ?? roster[(i * 7 + 3) % Math.max(1, roster.length)])?.look ?? undefined;
    }
    const s = this.selection;
    try {
      const [{ RacingSession }, { NetRace }, people] = await Promise.all([import('../core/RacingSession'), import('../net/NetRace'), this.raceNpcs(tier, 0, r.laps * 7 + r.code.length)]);
      if (token !== this.loadToken || client !== this.room) return;
      const session = await RacingSession.create(this.container, {
        crowdLooks: people.crowdLooks, // 관중 = 섬 주민 (모두 같은 화면: 멀티도 혼자와 같은 품질)
        trackId: r.mapId,
        assistProfile: assistProfileFor(tier), // 방 = 클래스 기본 보조 (모두 같은 물리)
        carId: me.carId ?? cars[0].id,
        tier,
        stats: (me.stats as Stats | null) ?? null,
        livery: (me.livery as Livery | null | undefined) ?? (me.carKey === carKeyOf(s.drawn) ? this.activeLivery() : null),
        // 서버가 확정한 내 차와 선택 모델이 같을 때만 몸통 적용 (기본 차 · 다른 선택에는 섞이지 않게).
        drawnBody: await bodyOf(me.carKey === carKeyOf(s.drawn) ? s.drawn : null),
        hideDriver: this.hideDriver,
        driverLook: this.opts.look?.(),
        items: r.kind === 'ARCADE',
        laps: r.laps,
        grid,
        net: new NetRace(client, owned),
        quality: s.quality,
        onExit: () => { if (session === this.session) void this.leaveRoom(); },
        onFinish: (res) => { if (session === this.session) { this.result = res; this.finished = true; this.show('result'); } },
      });
      if (token !== this.loadToken || client !== this.room) { session.dispose(); return; }
      session.root.classList.add('in-center');
      this.session = session;
      await session.prepare();
      if (token !== this.loadToken || client !== this.room) return;
      client.loaded();
      session.start();
      this.show('race');
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.endSession();
      this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">레이싱을 시작하지 못했어요: ${esc(err instanceof Error ? err.message : String(err))}</p>`;
    }
  }

  /** 멀티 결과: 서버 결과(순위 · 완주 시간 · RP)가 오면 그것, 그 전에는 서버 진행 순위 + 기다리는 중. */
  /**
   * 멀티 결과 (2026-11-22 시연): 마리오 카트처럼 가운데에 전체 순위 — 순위 · 이름 · 통과 시간만 (RP · 경험치 · 안내 문구 없음), 나가기 버튼.
   * 서버 results 는 사람만이라 방 출발 명단(players = grid, 서버 선수 포함)으로 그린다. 아직 달리는 차는 아래에 '주행 중'.
   */
  private netResultBody(): string {
    const r = this.room?.room;
    const actions = '<div class="rc-actions"><button type="button" class="rc-secondary" data-act="island">서울섬으로 돌아가기</button></div>';
    if (!r) return `<p class="rc-place">경기 끝</p>${actions}`;
    const done = (p: RoomPlayer) => p.finished && p.rank > 0;
    const rows = [...r.players].filter((p) => p.slot >= 0)
      .sort((a, b) => (done(a) === done(b) ? (done(a) ? a.rank - b.rank : a.slot - b.slot) : done(a) ? -1 : 1))
      .map((p) => `<li class="${p.id === r.me ? 'me' : ''}"><b>${done(p) ? p.rank : '–'}</b><em>${esc(p.nickname)}</em><span>${done(p) && p.finishTime !== null ? formatTime(p.finishTime) : p.dnf ? '미완주' : '주행 중'}</span></li>`).join('');
    return `<p class="rc-place">${r.results ? '최종 순위' : '순위'}</p><ol class="rc-standings rc-final">${rows}</ol>${actions}`;
  }

}

/** 맵 id → 이름 (실제 맵 목록 · 랜덤 · 오늘의 서킷). */
function mapName(tier: TierId, mapId: string): string {
  const t = tierTracks(tier).find((x) => x.id === mapId);
  if (t) return esc(t.name);
  if (mapId.startsWith('random-')) return `🎲 랜덤 ${esc(mapId.split('-').pop() ?? '')}`;
  if (mapId.startsWith('daily-')) return '📅 오늘의 서킷';
  return esc(mapId);
}

/** 한 바퀴 구간 수 (RaceManager · 맵 기준 기록 refs · 시드 풀과 같음). */
const SECTORS = 8;

function seriesText(x: SeriesView): string {
  const name = x.kind === 'promotion' ? '승급전' : '강등 보호전';
  return `${name} ${x.games}/${x.total}판 · ${x.topRank}위 안 ${x.wins}/${x.need}`;
}

/** 초 → m:ss.mmm */
function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${m}:${sec.toFixed(3).padStart(6, '0')}`;
}

function errorMessage(e: unknown): string {
  const m = (e as { message?: string } | null)?.message;
  return typeof m === 'string' ? m : '';
}

/** 스탯을 저장하는 차 키 (서버 racing_car_builds.car_key 와 같게). */
function carKeyOf(drawn: DrawnPick | null): string {
  return racingLookKey(drawn);
}
function lookDisplayName(look: Pick<DrawnItem, 'source' | 'name'>): string {
  return look.source === 'asset' && look.name?.trim().toLowerCase() === 'open-common'
    ? '내 차량' : look.name || '내 차량';
}
function swatches(colors: string[] | undefined): string {
  return (colors ?? []).slice(0, 3).map((c) => `<i class="rc-swatch" style="background:${/^#[0-9a-f]{6}$/i.test(c) ? c : '#888'}"></i>`).join('');
}

/** 티어 차 목록: 차체가 같은 차 (연습용 차 제외). */
function tierCars(tier: TierId): CarDefinition[] {
  const t = findTier(tier);
  return CARS.filter((c) => c.spec.body === t.body && c.cls === t.cls);
}
function tierNote(tier: TierId): string {
  const t = findTier(tier);
  const a = t.assist;
  const assist = t.assistOptional ? '주행 보조는 설정에서 (기본 끔)' : `주행 보조 — 코너 ${a.corner} · 스핀 방지 ${a.stability} · 견인력 ${a.traction}`;
  return `${t.name}: ${t.car} · 최고 약 ${t.topSpeedKmh} km/h · ${assist}${t.drift ? ' · 드리프트 부스트' : ''}`;
}

/** 새 랜덤 시드 (6자리). */
function newSeed(): number {
  return 100000 + Math.floor(Math.random() * 900000);
}

/** drawing3d 는 섬 쪽 JS (레이싱 청크와 따로): 쓸 때만 불러온다. */
async function mountBodyFn(): Promise<(model: DrawnModel) => THREE.Object3D> {
  const m = await import('../../vehicle/drawing3d/chassis.js');
  return (model) => m.mountBody(model) as THREE.Object3D;
}
function drawnBodyOf(model: DrawnModel | null, mount: (model: DrawnModel) => THREE.Object3D): (() => THREE.Object3D) | null {
  return model ? () => mount(model) : null;
}
async function bodyOf(look: DrawnPick | null): Promise<(() => THREE.Object3D) | null> {
  if (look?.assetBody) {
    return assetBodyFactory(look);
  }
  return look?.model ? drawnBodyOf(look.model, await mountBodyFn()) : null;
}
function assetBodyFactory(look: Pick<DrawnPick, 'assetBody' | 'appearance'>): () => THREE.Object3D {
  return () => {
    // The owned asset is cached; each visual gets its own paint materials.
    const body = instantiateVehicleModel(look.assetBody!);
    applyVehicleAppearance(body, look.appearance);
    return body;
  };
}
async function disposeDrawn(model: DrawnModel): Promise<void> {
  const { disposeModel } = await import('../../vehicle/drawing3d/generate.js');
  disposeModel(model);
}
const LAST_KEY = 'seoulisland.racing.last';
const HIDE_DRIVER_KEY = 'seoulisland.racing.hideDriver';
/** 외형 없는 서버 선수 표시 (startNetRace 가 섬 주민 외형으로 바꿈). */
const FALLBACK = Symbol('fallback-look');
function fallbackLook(_name: string, _slot: number): unknown { return FALLBACK; }
function readHideDriver(): boolean {
  try { return localStorage.getItem(HIDE_DRIVER_KEY) === '1'; } catch { return false; }
}
type TrackInfoRow = { km: number; corners: number; longestStraightM: number; difficulty: number; character: 'high' | 'low' | 'balanced'; overtaking: 'easy' | 'normal' | 'hard'; refLap: Record<string, number>; outline: [number, number][] };
const INFO = (TRACK_INFO as { tracks: Record<string, TrackInfoRow> }).tracks;
const CHARACTER: Record<string, string> = { high: '고속', low: '저속 · 테크니컬', balanced: '균형' };
const OVERTAKE: Record<string, string> = { easy: '추월 쉬움', normal: '추월 보통', hard: '추월 어려움' };

/** 맵 카드: 미니맵 · 지역 · 길이 · 코너 수 · 예상 랩(그 클래스 기준) · 난이도 · 고속/저속 · 추월 난이도. */
function trackCard(t: { id: string; name: string; location: string; lengthKm: number }, tier: TierId, selected: boolean, act = `track:${t.id}`): string {
  const i = INFO[t.id];
  const island = t.id.startsWith('seoul-isl-');
  const icon = island ? '🏝️ ' : t.id.startsWith('seoul-') ? '🏙️ ' : '🏁 ';
  if (!i) return card(act, `${icon}${esc(t.name)}`, `${esc(t.location)} · ${t.lengthKm} km`, selected ? 'selected' : '');
  const pts = i.outline.map(([x, z]) => `${(4 + x * 52).toFixed(1)},${(4 + z * 52).toFixed(1)}`).join(' ');
  const lap = i.refLap[tier];
  return `<button type="button" class="rc-card rc-track ${selected ? 'selected' : ''}" data-act="${act}">
    <svg class="rc-minimap" viewBox="0 0 60 60" aria-hidden="true"><polygon points="${pts}"/><circle cx="${(4 + i.outline[0][0] * 52).toFixed(1)}" cy="${(4 + i.outline[0][1] * 52).toFixed(1)}" r="3"/></svg>
    <strong>${icon}${esc(t.name)}</strong>
    <span>${esc(t.location)}${island ? ' · 동글서울 지도' : ''}</span>
    <span>${i.km} km · 코너 ${i.corners} · ${lap ? `예상 랩 ${formatTime(lap)}` : ''}</span>
    <span>난이도 ${'★'.repeat(i.difficulty)}${'☆'.repeat(5 - i.difficulty)} · ${CHARACTER[i.character]} · ${OVERTAKE[i.overtaking]}</span></button>`;
}

/** 이번 판 경험치 한 줄 (1위 10점 · 한 순위마다 1점씩). */
function xpLine(x: XpChange | null | undefined): string {
  if (!x) return '';
  const up = x.level > x.levelBefore ? ` · 🎉 레벨 ${x.level}!` : '';
  const cap = x.dailyLeft === 0 ? ' · 오늘 혼자 하기 경험치를 다 받았어요' : '';
  const unlock = unlockNotice(x.unlocked);
  return `<p class="rc-note rc-record">⭐ 경험치 +${x.points} (${x.xp} · 레벨 ${x.level})${up}${cap}</p>${unlock ? `<p class="rc-note rc-record rc-unlock">${unlock} — 클래스 화면에서 골라 보세요</p>` : ''}`;
}

/** 실제 모델 차체(GLB)를 받아 둠: F1 · GT4 · GT3. 못 받으면 false (코드로 만든 대충 모양은 쓰지 않는다). 카트는 섬 카트 차체라 바로. */
async function ensureModels(carId: string): Promise<boolean> {
  const spec = findCar(carId).spec;
  const base = `${import.meta.env.BASE_URL}racing/`;
  try {
    if (spec.body === 'f1') await loadF1Model(base);
    if (spec.glb) await loadGtModels(base, [spec.glb]);
    return true;
  } catch (e) {
    console.warn('car model failed', e);
    return false;
  }
}

/** 모델 카드: 3D 사진 · 이름 (성능은 아래 막대 · 장단점). */
function modelCard(m: VehicleModel, selected: boolean): string {
  return `<button type="button" class="rc-card rc-model ${selected ? 'selected' : ''}" data-act="model:${m.key}">
    <img class="rc-thumb" data-thumb="${m.carId}" alt="${esc(m.name)} 3D" width="384" height="216">
    <strong>${esc(m.name)}${selected ? ' ✔' : ''}</strong></button>`;
}

function card(act: string, title: string, sub: string, cls = ''): string {
  const disabled = cls.split(' ').includes('disabled') ? ' disabled aria-disabled="true"' : '';
  return `<button type="button" class="rc-card ${cls}"${act ? ` data-act="${act}"` : ''}${disabled}><strong>${title}</strong><span>${sub}</span></button>`;
}
function carCard(c: CarDefinition, selected: boolean): string {
  return `<button type="button" class="rc-card ${selected ? 'selected' : ''}" data-act="car:${c.id}">
    <strong><i class="rc-swatch" style="background:${hex(c.spec.color)}"></i>${esc(c.spec.brand)}</strong><span>${esc(c.spec.model)} · ${c.spec.top} km/h</span></button>`;
}
function chip(act: string, label: string, on: boolean, title = ''): string {
  return `<button type="button" class="rc-chip ${on ? 'on' : ''}" data-act="${act}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}
function next(to: Screen): string {
  return `<button type="button" class="rc-start" data-act="next:${to}">다음: ${SCREEN_TITLES[to]} ▶</button>`;
}

/** 섬 엔진이 부르는 입구: 레이싱 센터를 열고 핸들을 돌려준다. */
export function openRacingCenter(container: HTMLElement, opts: RacingCenterOptions): RacingCenter {
  return new RacingCenter(container, opts);
}
