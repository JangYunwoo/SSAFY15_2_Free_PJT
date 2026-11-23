import { renderOffWorld, U, WORLD_ONLY } from '../../game/toon.js';
import * as THREE from 'three';
import '../racing.css';
import { AudioSystem } from '../audio/AudioSystem';
import { CarAudio, EngineVoice } from '../audio/EngineSound';
import { CAMERA_LABELS, CAMERA_MODES, FollowCamera, type CameraMode } from '../camera/FollowCamera';
import { GamepadInput } from '../input/GamepadInput';
import { InputManager } from '../input/InputManager';
import { KeyboardInput } from '../input/KeyboardInput';
import type { VehicleInput } from '../input/VehicleInput';
import { DynamicResolution } from '../performance/DynamicResolution';
import { PerformanceMonitor } from '../performance/PerformanceMonitor';
import { detectTier, QUALITY, setQuality, TIER_DEFAULTS, type QualityTier } from '../performance/Quality';
import { QualityGovernor } from '../performance/QualityGovernor';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { isTouchDevice } from '../platform';
import { AIDriver } from '../race/AIDriver';
import { formatLapTime, LapTimer } from '../race/LapTimer';
import { RaceManager, type Racer } from '../race/RaceManager';
import { PostFx } from '../render/PostFx';
import { driveSettings } from '../ui/DriveSettings';
import { HUD } from '../ui/HUD';
import { Minimap } from '../ui/Minimap';
import { mountAudioControls } from '../ui/AudioControls';
import type { TouchControls } from '../ui/TouchControls';
import { customCar, findCar, gridCarVisual, opponentsFor, type CarDefinition } from '../vehicle/cars';
import type { Livery } from '../vehicle/cars/Livery';
import type { Stats } from '../stats';
import { liveryFor } from '../vehicle/cars/F1Livery';
import type { NpcLookLite } from '../world/npcFigure';
import { seatDriver } from './seat';
import { AiDecor } from './AiDecor';
import RANK_RULES from '../../../../shared/racing-rank.json';
import { AiSchedule } from '../race/AiSchedule';

/** 화면 속 AI 실력 기준 (클래스마다). */
const CLIENT_PACE = (RANK_RULES as { ai: { clientPace: Record<string, number> } }).ai.clientPace;
/** 셰이더 미리 컴파일을 기다리는 최대 시간 (ms): 넘으면 첫 프레임에 마저 컴파일. */
const COMPILE_WAIT_MS = 8000;
/** 출발 손실 기본값 (s, shared/racing-rank.json ai.startLoss): 티켓에 맵 값(aiStart)이 없을 때. 시간표 = 출발 손실 + 나머지를 거리에 고르게. */
const START_LOSS = (RANK_RULES as { ai: { startLoss: number } }).ai.startLoss;
import { F1_MODEL_CREDIT, f1ModelReady, GltfF1Visual, loadF1Model } from '../vehicle/cars/GltfF1Visual';
import { GltfGtVisual, gtModelCredit, loadGtModels } from '../vehicle/cars/GltfGtVisual';
import { CAR_SPECS } from '../vehicle/catalog/specs';
import { Vehicle } from '../vehicle/Vehicle';
import { Environment } from '../world/Environment';
import { applyIslandStyle } from '../world/islandStyle';
import { islandLook, islandLookFor } from '../islandLook';
import { islandThemeFor } from '../world/islandTheme';
import { RacingLine } from '../world/RacingLine';
import { racingLineFor } from '../world/RacingLineOptimizer';
import { themeFor } from '../world/themes';
import { ProceduralTrack, type Surface } from '../world/Track';
import type { TrackLayout } from '../world/TrackLayout';
import { findTrack } from '../world/tracks';
import { GameLoop } from './GameLoop';
import { settleGrid } from './gridPreparation';
import { cornerHoldShare, findAssistProfile, findTier, tierForBody, type AssistProfile, type AssistProfileId, type Tier, type TierAssist, type TierId } from '../tiers';
import { DriftBoost } from '../vehicle/DriftBoost';
import { ArcadeMode } from './ArcadeMode';
import type { NetRace } from '../net/NetRace';
import { playerLabel } from './playerName';

/**
 * 레이싱 리그 화면 한 판: F1 레포 `core/Game.ts` 를 동글서울용으로 줄인 것.
 *
 * - 렌더러 · 캔버스 · HUD · 입력 · 소리를 스스로 만들고 `dispose()` 에서 전부 정리한다
 *   (전역 키 리스너는 세션이 살아 있을 때만, `location.href` 이동 없음 — 나가기는 `onExit`).
 * - 모든 DOM 은 `container` 안의 `.racing-root` 하나에 들어간다(섬 CSS 와 안 섞임).
 * - 아직 없는 것: 피트 · 세이프티카 · 페널티 · 날씨 · 파편 · 포디움 · 시즌(F1 레포 기능, 필요하면 나중 단계에서).
 */
export interface RacingSessionOptions {
  /** 서킷 id (`world/tracks`), 예: 'monza'. */
  trackId: string;
  carId?: string;
  /** 레이싱 리그 티어 (없으면 차체로). 주행 보조 · 드리프트 부스트를 정한다. */
  tier?: TierId;
  /** 티어 보조 대신 (다이아처럼 고를 수 있는 티어). */
  assist?: TierAssist;
  /** 주행 보조 프로필 (트랙 복귀 · 손 조작 보조, shared/racing-tiers.json assistProfiles). 없으면 티어 기본. */
  assistProfile?: AssistProfileId;
  /** 내 차 스탯 200 분배 (2b, 없으면 기본 40 씩). 상대 AI 는 기본. */
  stats?: Stats | null;
  /** 내 차 색 · 무늬 (그린 차에서). */
  livery?: Livery | null;
  /** 내 섬 캐릭터 외형 (있으면 카트 · 그린 차 자리에 앉힘, game/character.js Avatar). */
  driverLook?: unknown;
  /** 순위표 · 결과에 보일 내 이름 (섬 닉네임). 없으면 '나'. 멀티 방은 grid 이름을 쓴다. */
  playerName?: string;
  /** create() 가 driverLook 으로 만든 앉은 캐릭터 (밖에서 넘기지 않음). */
  driverAvatar?: THREE.Object3D | null;
  /** 내가 그린 차 몸통 (있으면 틀 대신 이 모양으로, 부를 때마다 새 복제). */
  drawnBody?: (() => THREE.Object3D) | null;
  /** 그린 차에서 내 얼굴(운전자) 숨기기 — 뚜껑 있는 차를 그렸을 때 (레이싱 센터 차고 버튼). */
  hideDriver?: boolean;
  /** create() 가 grid 의 다른 참가자 외형(look)으로 만든 앉은 캐릭터, 자리(slot) 순 (밖에서 넘기지 않음). */
  gridAvatars?: (THREE.Object3D | null)[];
  /** AI 상대 수 (0 = 혼자 연습). */
  ai?: number;
  /** AI 선수 = 동글서울 주민 (racing/center/islandNpcs): 이름 · 레이싱 차림 외형. 카트는 그 주민이 자리에 앉는다. */
  aiDrivers?: { name: string; look?: unknown }[];
  /** create() 가 aiDrivers 로 만든 앉은 주민 (밖에서 넘기지 않음). */
  aiAvatars?: (THREE.Object3D | null)[];
  /** 관중 = 동글서울 주민 외형 몇 가지. */
  crowdLooks?: NpcLookLite[];
  laps?: number;
  /** 그래픽 수준 (없으면 `?quality=` · 저장한 값). */
  quality?: QualityTier;
  /** Esc · 일시정지 메뉴 "나가기". */
  onExit?: () => void;
  /** 내 차가 결승선을 지났을 때 한 번 (레이싱 센터 결과 화면). */
  onFinish?: (result: RaceResult) => void;
  /** 멀티 방 (5단계): 출발 자리 순서대로 차 (`ai` · `laps` 대신). 내 자리 하나 · 이 브라우저가 운전하는 AI · 다른 사람(서버 위치로 보간). */
  grid?: GridSlot[];
  /** 멀티 방 연결 (위치 보내기 · 다른 차 보간 · 출발 신호 · snap). */
  net?: NetRace;
  /** 전 클래스 아케이드 아이템전. 멀티는 NetRace가 아이템 사용을 중계한다. */
  items?: boolean;
  /** 아이템 순서 시드. */
  itemSeed?: number;
  /** 레이스 순간 (섬 주민과 같이 달리기의 한마디 훅): 초록불 · 선두가 바뀜. 결승은 `onFinish`. */
  onRaceEvent?: (e: RaceEvent) => void;
}

/** 레이스 순간: start 초록불 · lead 선두가 바뀜 (leader 새 선두 이름 · player 내가 선두). */
export type RaceEvent = { kind: 'start' } | { kind: 'lead'; leader: string; player: boolean };

/** 멀티 방 출발 자리 하나. */
export interface GridSlot {
  name: string;
  carId: string;
  stats?: Stats | null;
  driver: 'me' | 'ai' | 'remote';
  /** 차 색 (섬 주민 차는 그 주민 색). */
  livery?: Livery | null;
  /** 그 사람 섬 캐릭터 외형 (운전석에 앉는 얼굴 · 옷). 없으면 빈 운전석. */
  look?: unknown;
  /** 그 사람이 그린 차 몸통 (없으면 클래스 기본 차). */
  drawnBody?: (() => THREE.Object3D) | null;
  /** 그린 차에서 얼굴 숨기기 (그 사람 설정). */
  hideDriver?: boolean;
}

/** 한 판 결과 (레이싱 센터 결과 화면 · 나중에 기록 서버). */
export interface RaceResult {
  /** 내 순위 (연습은 0). */
  position: number;
  rows: { name: string; time: string; isPlayer: boolean }[];
  bestLap: string | null;
  /** 기록 서버(4a)용: 내 차가 결승선을 지났는지 · 경기 시간(s) · 구간을 지난 경기 시각(지난 순서). 연습은 비어 있음. */
  finished: boolean;
  finishTime: number | null;
  sectorTimes: number[];
  /** 바로 앞 (1등이면 바로 뒤) 차와의 시간 차(s): 둘 다 완주면 기록 차, 아니면 마지막 계측 지점 차. 모르면 null (같이 달린 주민 소감용). */
  gapSec?: number | null;
}

/** Input used while cars wait on the grid. */
/** 출발 전 · 멈춤: 사이드 브레이크만. 브레이크 페달은 멈춘 차에선 후진이 되어(VehicleController) 출발선에서 뒤로 굴러갔다. */
const HOLD: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: 1 };
const FLIP_RESET_DELAY = 2.5;
const OUT_OF_BOUNDS_DELAY = 0.5;
const PLAYER_DOT = 0xffd23f;
const PHYSICS_DT = 1 / 60;

/** Arcade surface model: grip multiplier and extra deceleration (m/s²). (F1 레포 Game.ts 와 같음) */
const SURFACES: Record<Surface, { grip: number; drag: number }> = {
  asphalt: { grip: 1, drag: 0 },
  kerb: { grip: 0.95, drag: 0.3 },
  grass: { grip: 0.32, drag: 1.2 },
  gravel: { grip: 0.4, drag: 6.5 },
};

/** 휴대폰 손 조작(브레이크 없음)은 코너 보조를 이 이상으로 (F1 레포 HAND_CORNER_ASSIST). */
const HAND_CORNER_HOLD = 0.9;
/** 코너 보조가 앞을 보는 시간 (s): 페달 반응만큼. */
const ASSIST_LOOKAHEAD = 0.5;
/** 드리프트 중 스핀 방지를 이만큼만 (미끄러지게). */
const DRIFT_STABILITY = 0.25;

/** Racing assets live under public/racing/ (models, audio, hdri). */
const assetBase = (): string => `${import.meta.env.BASE_URL}racing/`;

export class RacingSession {
  readonly root: HTMLDivElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly perf = new PerformanceMonitor();
  readonly input = new InputManager();
  readonly followCamera: FollowCamera;
  readonly environment: Environment;
  /** 맵 재질을 동글서울 툰 재질로 바꾼 것 (world/islandStyle) — 세션을 닫을 때 정리 */
  private readonly islandStyle: { dispose(): void };
  readonly player: Vehicle;
  readonly vehicles: Vehicle[] = [];
  readonly race: RaceManager | null = null;
  readonly lapTimer: LapTimer;
  readonly racingLine: RacingLine;
  readonly loop: GameLoop;
  readonly tier: Tier;
  readonly assist: TierAssist;
  /** AI 차 이름표 · 운전자 LOD (6단계). */
  readonly aiDecor = new AiDecor();
  /** 이 판 보조 프로필 (테스트 · 스모크도 읽음). */
  readonly profile: AssistProfile;
  /** 잔디 · 모래에서 느리게 있은 시간 (카트 트랙 복귀 보조). */
  private slowOffTime = 0;
  /** 실버 드리프트 부스트 (다른 티어는 null). */
  readonly drift: DriftBoost | null;
  /** 아케이드 아이템전 (아니면 null). */
  readonly arcade: ArcadeMode | null = null;
  private readonly cornerHold: number;
  private assistIndex = -1;
  private readonly assisted: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  private readonly driftGauge: HTMLDivElement | null = null;

  private readonly hud: HUD;
  private readonly minimap: Minimap;
  /** Racing line per physics config (내 차는 스탯으로 물리가 달라서 같은 id 의 AI 와 따로). */
  private readonly lines = new Map<object, RacingLine>();
  private readonly carOf = new Map<Vehicle, CarDefinition>();
  private readonly dynamicResolution: DynamicResolution | null;
  private readonly qualityGovernor: QualityGovernor | null = null;
  private postFx: PostFx | null = null;
  private readonly audio: AudioSystem;
  private readonly disposeAudioControls: () => void;
  private carAudio: CarAudio | null = null;
  private readonly voices = new Map<Vehicle, EngineVoice>();
  private touch: TouchControls | null = null;
  private readonly aiTimers = new Map<Vehicle, { flip: number; out: number }>();
  private flippedTime = 0;
  private outTime = 0;
  private lapEvent: 'lap' | 'best' | null = null;
  private readonly unwatchDrive: () => void;
  private readonly resizeObserver: ResizeObserver;
  private disposed = false;
  private finishReported = false;
  /** 서버 AI 기록을 따라가는 AI (setAiSchedule). */
  private schedule: AiSchedule | null = null;
  /** onRaceEvent: 지난 프레임 레이스 상태 · 선두. */
  private lastState: string | null = null;
  private lastLeader: Racer | null = null;
  private readonly _camDir = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private _minimapCars: { position: THREE.Vector3; color: number; isPlayer: boolean }[] | null = null;

  private constructor(
    container: HTMLElement,
    readonly physics: PhysicsWorld,
    readonly car: CarDefinition,
    readonly track: ProceduralTrack,
    layout: TrackLayout,
    private readonly opts: RacingSessionOptions,
    private readonly isTouch: boolean,
  ) {
    const tier = opts.quality ?? detectTier(window.location.search);
    setQuality(tier);
    const gfx = TIER_DEFAULTS[tier];

    const root = (this.root = document.createElement('div'));
    root.className = 'racing-root';
    if (opts.tier) root.dataset.class = opts.tier; // 클래스별 HUD (racing.css data-class)
    if (islandLook.on) root.dataset.look = 'island'; // 섬 그림체 HUD (racing.css [data-look='island'])
    container.append(root);

    // --- renderer -----------------------------------------------------
    // 섬 그림체: 화면이 픽셀처럼 깨지지 않게 — 그래픽 '낮음'(기본값)이라도 1배 해상도 · 계단 현상 보정 켬 (단색 툰이라 부담이 적음)
    const crisp = islandLook.on;
    this.renderer = new THREE.WebGLRenderer({ antialias: (gfx.antialias || crisp) && !gfx.postfx, powerPreference: 'high-performance' });
    const pixelRatio = Math.min(window.devicePixelRatio, crisp ? Math.max(1, gfx.pixelRatio) : gfx.pixelRatio);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(root.clientWidth || window.innerWidth, root.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = gfx.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const theme = themeFor(layout.id, layout.theme);
    this.renderer.toneMappingExposure = theme.exposure;
    this.renderer.domElement.className = 'racing-canvas';
    root.append(this.renderer.domElement);
    // 프레임이 떨어지면 해상도를 낮추는 것: 섬 그림체는 0.85배 아래로는 안 내림 (원래는 0.5배까지 → 픽셀처럼 보임)
    this.dynamicResolution = crisp ? new DynamicResolution(this.renderer, pixelRatio, pixelRatio * 0.85, pixelRatio * 0.9) : new DynamicResolution(this.renderer, pixelRatio);

    // --- world --------------------------------------------------------
    this.environment = new Environment(this.scene, { shadows: gfx.shadows, shadowMapSize: gfx.shadowMapSize, theme });
    this.scene.add(this.track.root);
    this.islandStyle = applyIslandStyle(this.track.root); // 서킷 · 주변을 동글서울 그림체로 (차는 그대로)
    const linePath = layout.minTimeLine ?? racingLineFor(track);
    this.racingLine = this.lineFor(car, linePath);
    this.racingLine.mesh.visible = false;
    this.scene.add(this.racingLine.mesh);
    this.lapTimer = new LapTimer(track.getCenterline().length, track.spawnIndex, `racing:best:${car.id}:${opts.trackId}`);

    // --- player + opponents ---------------------------------------------
    const grid = opts.grid;
    const opponents = grid ? grid.length - 1 : Math.max(0, Math.min(19, Math.round(opts.ai ?? 0)));
    const total = opponents + 1;
    const playerSlot = grid ? grid.findIndex((g) => g.driver === 'me') : Math.floor(total / 2);
    const playerPose = opponents > 0 ? track.gridPose(playerSlot) : track.getSpawnPose();
    const myVisual = car.createVisual(undefined, 0, !!opts.driverAvatar);
    if (opts.driverAvatar) seatDriver(myVisual, opts.driverAvatar);
    this.player = new Vehicle(physics, car.physics, myVisual, playerPose, car.gearbox);
    this.scene.add(this.player.object3D);
    this.vehicles.push(this.player);
    const tierDef = (this.tier = opts.tier ? findTier(opts.tier) : tierForBody(car.spec.body));
    const assist = (this.assist = opts.assist ?? tierDef.assist);
    // 트랙 복귀 · 손 조작 보조: F1_RAW 는 자동 복귀 · 자동 감속 없음 (넘어짐 · 맵 밖 추락 복귀만)
    this.profile = findAssistProfile(opts.assistProfile) ?? findAssistProfile(tierDef.assistProfile)!;
    const ph = this.player.physics;
    ph.steerPriority = assist.corner;
    ph.tractionControl = assist.traction;
    ph.stability = assist.stability;
    this.cornerHold = Math.max(cornerHoldShare(assist.corner), car.spec.tune?.cornerAssist ?? 0);
    this.drift = tierDef.drift ? new DriftBoost() : null;

    if (opponents > 0) {
      const rivals = opponentsFor(car, opponents).sort((a, b) => b.stats.pi - a.stats.pi);
      const racers: Racer[] = [];
      let k = 0;
      let npcN = 0;
      for (let slot = 0; slot < total; slot++) {
        if (slot === playerSlot) {
          racers.push(racer(grid ? grid[slot].name : playerLabel(opts.playerName), this.player, null, true, colorOf(car)));
          continue;
        }
        const g = grid?.[slot];
        const rival = g ? null : rivals[k++];
        // AI 리버리: 클래스 차 색에 무늬 · 색 묶음을 돌려 같은 모델도 서로 다르게 (내 차 색과 가까운 색은 건너뜀). F1 은 팀 리버리 그대로
        const def = g ? customCar(findCar(g.carId), g.stats ?? null, g.livery ?? null, g.drawnBody ?? null)
          : rival!.spec.body === 'f1' ? rival! : customCar(rival!, null, aiLivery(k, colorOf(car)));
        // AI 칸이면 다음 주민 (멀티 칸은 이름 · 차가 방에서 옴)
        const npcSlot = !g || (g.driver === 'ai' && !opts.net) ? npcN++ : -1;
        const npc = npcSlot >= 0 ? opts.aiDrivers?.[npcSlot] ?? null : null;
        // 운전석: 혼자 · 같이 달리기 AI = 섬 주민, 멀티 방 = 그 참가자(사람 · 서버 선수) 외형
        const seat = npcSlot >= 0 ? opts.aiAvatars?.[npcSlot] ?? null : g ? opts.gridAvatars?.[slot] ?? null : null;
        const visual = gridCarVisual(def, car.id, !!seat, g?.drawnBody);
        if (seat) { seatDriver(visual as { root: THREE.Object3D; seatPoint?: THREE.Vector3 }, seat); fitUnderRoof(visual as { root: THREE.Object3D; seatPoint?: THREE.Vector3; roofY?: number }, seat); }
        const v = new Vehicle(physics, def.physics, visual, track.gridPose(slot), def.gearbox);
        this.scene.add(v.object3D);
        this.vehicles.push(v);
        this.carOf.set(v, def);
        const r = Math.sin(slot * 12.9898) * 43758.5453;
        const rand = r - Math.floor(r);
        const ai = g && g.driver === 'remote' ? null : new AIDriver(v, this.lineFor(def, linePath), track, {
          // AI 실력은 클래스마다 (카트 쉽게 → F1 잘하게, shared/racing-rank.json ai.clientPace), 뒤 칸일수록 조금 느리게
          pace: (CLIENT_PACE[tierDef.id] ?? 0.97) - (slot / total) * 0.05 + (rand - 0.5) * 0.03,
          lane: (rand - 0.5) * 2.4,
          aggression: rand,
          seed: slot + 1,
        });
        const name = g ? g.name : npc?.name ?? (def.cls === 'formula' ? def.spec.brand.slice(0, 3).toUpperCase() : def.spec.model);
        racers.push(racer(name, v, ai, false, colorOf(def)));
        // 이름표 (번호 · 이름 · 차 색): 내 차와 구분
        this.aiDecor.add(v.object3D, { name, number: slot + 1, color: colorOf(def), height: Math.max(def.spec.dims[2], def.spec.body === 'kart' && seat ? 1.15 : 0), avatar: seat });
      }
      this.race = new RaceManager(track, racers, Math.max(1, Math.round(opts.laps ?? 3)));
      opts.net?.attach({ race: this.race, physics, racers, snap: (slot, p, q) => this.snapTo(slot, p, q) });
    }

    const probe = new THREE.Vector3();
    const surfaceAt = (x: number, z: number, y = 0) => SURFACES[track.surfaceAt(probe.set(x, y, z))];
    for (const v of this.vehicles) {
      v.physics.surfaceAt = surfaceAt;
      v.physics.aeroInAir = track.elevated;
    }

    // --- input / camera / ui -----------------------------------------
    this.input.add(new KeyboardInput()).add(new GamepadInput());
    this.followCamera = new FollowCamera(this.aspect(), { distance: car.physics.halfExtents.z * 2 + 2.6 });
    this.followCamera.setTrack(track.getCenterline(), track.getRights(), (p) => {
      const s = track.surfaceAt(p);
      return s === 'asphalt' || s === 'kerb';
    });
    try {
      const saved = localStorage.getItem('racing:camera') as CameraMode | null;
      if (saved && CAMERA_MODES.includes(saved)) this.followCamera.setMode(saved);
    } catch {
      /* storage blocked: default view */
    }
    this.player.render(1);
    this.followCamera.snap(this.player.object3D);
    if (gfx.postfx) this.postFx = new PostFx(this.renderer, this.scene, this.followCamera.camera);
    this.qualityGovernor = new QualityGovernor(
      this.dynamicResolution,
      [
        () => {
          if (!this.environment.sun.castShadow) return null;
          this.environment.sun.castShadow = false;
          this.renderer.shadowMap.enabled = false;
          return '그림자 끔';
        },
        () => {
          if (!this.postFx) return null;
          this.postFx.dispose();
          this.postFx = null;
          return '후처리 효과 끔';
        },
        () => {
          if (QUALITY.viewDistance <= 0.36) return null;
          QUALITY.viewDistance = Math.max(0.35, QUALITY.viewDistance * 0.7);
          QUALITY.carDetail = Math.max(25, QUALITY.carDetail * 0.7);
          return '시야 거리 줄임';
        },
        () => (this.dynamicResolution?.lowerFloor() ? '해상도 낮춤' : null),
      ],
      (label) => this.hud.toast(`그래픽 자동 조절: ${label}`),
    );

    const credits = [
      layout.attribution,
      f1ModelReady() && this.vehicles.some((v) => v.visual instanceof GltfF1Visual) ? F1_MODEL_CREDIT : '',
      gtModelCredit(this.vehicles.flatMap((v) => (v.visual instanceof GltfGtVisual ? [v.visual.glb] : []))),
    ];
    this.hud = new HUD(track.name, credits.filter(Boolean).join(' · '), root);
    this.minimap = new Minimap(track.getCenterline(), root);
    if (opts.items && this.race) {
      this.arcade = new ArcadeMode(this.scene, root, track, this.race, (t) => this.hud.toast(t), opts.itemSeed ?? 1, car.spec.body, opts.net);
    }
    this.unwatchDrive = driveSettings.watch((s) => {
      this.player.physics.brakeAssist = s.brakeAssist || this.assist.abs;
    });

    if (this.drift) {
      const el = (this.driftGauge = document.createElement('div'));
      el.className = 'racing-drift';
      el.innerHTML = '<span>드리프트</span><i><b></b></i>';
      root.append(el);
    }

    this.audio = new AudioSystem();
    this.disposeAudioControls = mountAudioControls(root);
    this.audio.onReady((ctx, master, assets) => {
      if (this.disposed) return;
      this.carAudio = new CarAudio(ctx, master, car.engine, assets);
      if (!assets.engineLoop) return;
      for (const v of this.vehicles) if (v !== this.player) this.voices.set(v, new EngineVoice(ctx, master, (this.carOf.get(v) ?? car).engine, assets));
    });

    this.loop = new GameLoop(
      {
        fixedUpdate: (dt) => this.fixedUpdate(dt),
        update: (dt, alpha) => this.update(dt, alpha),
        render: () => this.render(),
      },
      PHYSICS_DT,
    );
    // 멀티: 탭이 가려져도 내 차(방장이면 AI 차도)가 계속 달리고 위치를 보냄 — 안 그러면 다른 사람 화면에서 멈춘 차
    this.loop.keepAliveHidden = !!this.opts.net;

    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(root);
    window.addEventListener('keydown', this.onKeyDown);
  }

  /** Loads the circuit, physics WASM and car model, then builds the session (not started yet). */
  static async create(container: HTMLElement, opts: RacingSessionOptions): Promise<RacingSession> {
    const entry = findTrack(opts.trackId);
    const car = customCar(findCar(opts.carId ?? 'f1-ferrari'), opts.stats, opts.livery, opts.drawnBody);
    islandLook.on = islandLookFor(car.spec.body); // 동글서울 그림체 레이스인지 = Z 카트 (서킷 조각 · HUD 가 읽음 · dispose 에서 끔)
    islandLook.theme = islandThemeFor(entry.id); // 맵마다 동글서울 장소 테마 (거리 · 벚꽃길 · 한강공원 · 서울숲 · 농장섬 · 남산 단풍길)
    const openSeat = car.spec.body === 'kart';
    const seatH = 1.15;
    // 내 캐릭터는 자리가 있는 차(카트 · 그린 차)에만: 닫힌 차체(GT4 · GT3) · F1 조종석은 원래 운전자
    if (opts.driverLook && (openSeat || opts.drawnBody) && !(opts.drawnBody && opts.hideDriver)) opts = { ...opts, driverAvatar: await seatedAvatar(opts.driverLook, openSeat ? seatH : 1.1) };
    // AI 카트: 그 주민이 운전석에 (닫힌 GT · F1 조종석은 헬멧 운전자 그대로, 이름만 주민)
    // AI 운전석에 섬 주민: 카트(열린 자리) · GT(유리 너머 운전석, 지붕 안에 들게 작게). F1 은 좁은 조종석이라 헬멧 운전자 그대로
    const seated = openSeat || !!car.spec.glb;
    if (opts.aiDrivers?.length && seated && !opts.net) {
      // AI 자리 수: 혼자 = ai, 같이 달리기(grid) = grid 의 AI 칸 (멀티는 차마다 화면이 달라 앉히지 않음)
      const n = opts.grid ? opts.grid.filter((g) => g.driver === 'ai').length : Math.max(0, Math.min(19, Math.round(opts.ai ?? 0)));
      const height = openSeat ? seatH : 0.95;
      opts = { ...opts, aiAvatars: await Promise.all(opts.aiDrivers.slice(0, n).map((d) => (d.look ? seatedAvatar(d.look, height) : Promise.resolve(null)))) };
    }
    // 멀티 방: 다른 참가자(사람 · 서버 선수)도 그 사람 외형이 운전석에 (카트 · 그린 차 · GT, F1 조종석은 헬멧 그대로). 그린 차 + 얼굴 숨기기면 빈 자리
    if (opts.grid && opts.net) {
      const grid = opts.grid;
      opts = { ...opts, gridAvatars: await Promise.all(grid.map((g) => {
        if (g.driver === 'me' || !g.look || (g.drawnBody && g.hideDriver)) return Promise.resolve(null);
        const body = findCar(g.carId).spec;
        if (!g.drawnBody && body.body !== 'kart' && !body.glb) return Promise.resolve(null);
        return seatedAvatar(g.look, g.drawnBody ? 1.1 : body.body === 'kart' ? seatH : 0.95).catch(() => null);
      })) };
    }
    const [layout, physics] = await Promise.all([
      entry.load(),
      PhysicsWorld.create(PHYSICS_DT),
      car.cls === 'formula' ? loadF1Model(assetBase()).catch((e) => console.warn('F1 model failed', e)) : null,
      // 리그 GT4 · GT3: 같은 티어 차(상대 포함)의 차체 모델만 · 레이스에 들어올 때 받는다
      car.spec.glb ? loadGtModels(assetBase(), CAR_SPECS.filter((s) => s.body === car.spec.body && s.glb).map((s) => s.glb!)) : null,
    ]);
    // 섬 그림체 관중 = 섬 캐릭터 그대로 (섬 캐릭터 모듈은 여기서만 받음 · 실패하면 예전 관중)
    const crowdFigures = islandLook.on
      ? await import('../world/avatarCrowd').then((m) => m.avatarCrowdFigures(opts.crowdLooks ?? [])).catch((e) => { console.warn('avatar crowd failed', e); return undefined; })
      : undefined;
    const track = new ProceduralTrack(physics, layout, { treesPerKm: 0, scenery: layout.scenery, crowdLooks: opts.crowdLooks, crowdFigures });
    const session = new RacingSession(container, physics, car, track, layout, opts, isTouchDevice());
    if (session.isTouch) {
      const { TouchControls } = await import('../ui/TouchControls');
      if (!session.disposed) {
        session.touch = new TouchControls({
          root: session.root,
          setPaused: (p) => session.setPaused(p),
          playerLocked: () => session.player.physics.wheels.slice(0, 2).some((w) => w.locked),
          exit: () => session.exit(),
        });
        session.input.add(session.touch.input);
      }
    }
    return session;
  }

  /** Compiles shaders behind the loading screen (first-draw stalls otherwise). */
  async prepare(): Promise<void> {
    this.settleGrid();
    this.environment.placeholderEnvironment(this.renderer);
    this.renderer.setRenderTarget(this.postFx?.sceneTarget ?? null);
    try {
      // 셰이더 미리 컴파일은 화면 프레임을 기다려서, 가려진 탭(멀티 로딩 중 다른 창)에선 끝나지 않을 수 있다 → 길어야 몇 초만 기다림
      const wait = typeof document !== 'undefined' && document.hidden ? 0 : COMPILE_WAIT_MS;
      await Promise.race([this.renderer.compileAsync(this.scene, this.followCamera.camera), new Promise((r) => setTimeout(r, wait))]);
    } finally {
      this.renderer.setRenderTarget(null);
    }
    this.render();
  }

  /** Let the cars land before the loading screen disappears, without advancing the start clock. */
  private settleGrid(): void {
    const driven = [this.player, ...(this.race?.racers
      .filter((r, slot) => r.ai && (!this.opts.net || this.opts.net.owns(slot)))
      .map((r) => r.vehicle) ?? [])];
    settleGrid(driven, this.vehicles, () => this.physics.step(), HOLD, PHYSICS_DT);
    this.followCamera.snap(this.player.object3D);
    this.physics.drainContactForces(() => {});
  }

  /**
   * 서버 AI 기록 (빠른 순 완주 시간 s, 랭크전 · 기록 판 티켓) → AI 칸 순서대로 목표 시각 (race/AiSchedule).
   * 화면 속 AI 가 그 시각에 결승선을 지나도록 페이스를 맞춘다: 눈으로 본 순위 = 서버가 매기는 순위.
   * aiLap · aiStart = 서버 기록의 기준 (이 맵 AI 가 페이스 1 로 내는 랩 · 출발 손실).
   */
  setAiSchedule(times: readonly number[], aiLap: number | null, aiStart: number | null): void {
    if (this.race) this.schedule = new AiSchedule(this.race.racers, times, this.race.laps, aiLap, aiStart ?? START_LOSS);
  }

  /** 시간표를 따르는 AI 의 목표 · 실제 완주 시각 (점검용). */
  scheduleInfo(): { name: string; target: number; finish: number | null }[] {
    return this.schedule?.info() ?? [];
  }

  start(): void {
    this.loop.start();
    this.environment.loadSky(assetBase(), this.renderer).catch((e) => console.warn('HDRI sky failed', e));
  }

  setPaused(paused: boolean): void {
    if (paused) {
      this.loop.stop();
      void this.audio.ctx?.suspend();
    } else {
      this.loop.start();
      void this.audio.ctx?.resume();
    }
  }

  /** Leave the race (Esc / pause menu): the owner decides what comes next and calls dispose(). */
  exit(): void {
    this.closeExitConfirm(false);
    if (this.opts.onExit) this.opts.onExit();
    else this.dispose();
  }

  /** Esc 확인 창 (열려 있으면) · 그 창 때문에 멈췄는지. */
  private exitConfirm: { el: HTMLDivElement; paused: boolean } | null = null;

  /** Esc 한 번: 나갈지 묻기. 혼자 하기는 그동안 멈춤, 멀티는 계속 달림(서버 시계). */
  private askExit(): void {
    const el = document.createElement('div');
    el.className = 'tc-overlay show rs-exit-confirm';
    const multi = !!this.opts.net;
    const practice = !this.race;
    const what = practice ? '연습을 끝낼까요?' : multi ? '방 레이스에서 나갈까요?' : '레이스에서 나갈까요?';
    const why = practice ? '지금까지 최고 랩을 보여 줘요.' : '지금 나가면 기권 · 미완주로 기록돼요.';
    el.innerHTML = `<div class="tc-panel" role="alertdialog" aria-modal="true" aria-label="${what}"><h2>${what}</h2><p>${why}${multi ? ' 내 차는 그동안에도 달리는 중이에요.' : ''}</p>
      <button type="button" class="primary" data-exit="stay">계속 달리기 (Enter)</button><button type="button" data-exit="leave">나가기 (Esc 한 번 더)</button></div>`;
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-exit]');
      if (b?.dataset.exit === 'leave') this.exit();
      else if (b?.dataset.exit === 'stay') this.closeExitConfirm();
    });
    this.root.append(el);
    const paused = !multi;
    if (paused) this.setPaused(true);
    this.exitConfirm = { el, paused };
    el.querySelector<HTMLButtonElement>('[data-exit="stay"]')?.focus();
  }

  private closeExitConfirm(resume = true): void {
    const c = this.exitConfirm;
    if (!c) return;
    this.exitConfirm = null;
    c.el.remove();
    if (c.paused && resume) this.setPaused(false);
  }

  /** 지금까지의 결과: 레이스는 순위표, 연습은 최고 랩만. */
  result(): RaceResult {
    const bestLap = this.lapTimer.best === null ? null : formatLapTime(this.lapTimer.best);
    const race = this.race;
    if (!race) return { position: 0, rows: [], bestLap, finished: false, finishTime: null, sectorTimes: [] };
    const standings = race.standings();
    const me = race.player!;
    return {
      position: standings.indexOf(me) + 1,
      rows: standings.map((r) => ({ name: r.name, time: race.isDone(r) ? formatLapTime(race.resultTime(r)) : '주행 중', isPlayer: r.isPlayer })),
      bestLap,
      finished: me.finished,
      finishTime: me.finished ? me.finishTime : null,
      sectorTimes: [...(me.sectorTimes ?? [])],
      gapSec: rivalGap(race, standings, me),
    };
  }

  /** HUD 가운데 잠깐 뜨는 글 (섬 주민 한마디). */
  toast(text: string): void {
    if (!this.disposed) this.hud.toast(text);
  }

  /** 초록불 · 선두 바뀜을 한 번씩 알린다 (onRaceEvent). */
  private watchRace(emit: (e: RaceEvent) => void): void {
    const race = this.race!;
    if (this.lastState === 'countdown' && race.state === 'racing') emit({ kind: 'start' });
    this.lastState = race.state;
    if (race.state !== 'racing') return;
    const leader = race.standings()[0];
    if (this.lastLeader && leader !== this.lastLeader) emit({ kind: 'lead', leader: leader.name, player: leader.isPlayer });
    this.lastLeader = leader;
  }

  /** Everything the session made: loop, listeners, audio, DOM, GPU resources, physics world. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.opts.net?.dispose();
    window.removeEventListener('keydown', this.onKeyDown);
    this.resizeObserver.disconnect();
    this.unwatchDrive();
    this.touch?.dispose();
    this.carAudio?.dispose();
    for (const voice of this.voices.values()) voice.dispose();
    this.audio.dispose();
    this.disposeAudioControls();
    this.input.dispose();
    this.arcade?.dispose();
    this.aiDecor.dispose();
    for (const v of this.vehicles) v.dispose();
    this.track.dispose();
    this.islandStyle.dispose();
    islandLook.on = false;
    for (const line of this.lines.values()) line.dispose();
    this.environment.dispose();
    this.hud.dispose();
    this.minimap.dispose();
    this.postFx?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.physics.events.free();
    this.physics.world.free();
    this.root.remove();
  }

  // --------------------------------------------------------------------

  private aspect(): number {
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    return w / h;
  }

  /** Racing line + speed profile for one car model (shared path, per-car speeds). */
  private lineFor(def: CarDefinition, path: [number, number][]): RacingLine {
    let line = this.lines.get(def.physics);
    if (!line) this.lines.set(def.physics, (line = new RacingLine(path, def.physics, { heights: this.track.heightsFor(path) })));
    return line;
  }

  private get minimapCars() {
    this._minimapCars ??= this.race
      ? this.race.racers.map((r) => ({ position: r.vehicle.position, color: r.isPlayer ? PLAYER_DOT : r.color, isPlayer: r.isPlayer }))
      : [{ position: this.player.position, color: PLAYER_DOT, isPlayer: true }];
    return this._minimapCars;
  }

  private resetPlayer(toSpawn = false): void {
    this.player.teleport(toSpawn ? this.track.getSpawnPose() : this.track.getResetPose(this.player.position));
    this.lapTimer.invalidate();
    this.player.render(1);
    this.followCamera.snap(this.player.object3D);
    this.flippedTime = 0;
    this.outTime = 0;
    this.drift?.reset();
    const me = this.race?.player;
    if (me) this.race!.resync(me);
  }

  /** 서버가 받지 않은 위치(멀티 snap): 그 차를 마지막으로 받은 자리로. */
  private snapTo(slot: number, p: [number, number, number], q: [number, number, number, number]): void {
    const r = this.race?.racers[slot];
    if (!r) return;
    r.vehicle.teleport({ position: new THREE.Vector3(p[0], p[1], p[2]), quaternion: new THREE.Quaternion(q[0], q[1], q[2], q[3]) });
    r.ai?.resetState();
    this.race!.resync(r);
    if (r.isPlayer) {
      this.player.render(1);
      this.followCamera.snap(this.player.object3D);
      this.drift?.reset();
    }
  }

  private fixedUpdate(dt: number): void {
    this.perf.beginSection();
    const { input, actions } = this.input.poll();
    this.opts.net?.beforeStep(dt);
    if (actions.includes('reset')) this.resetPlayer();
    if (actions.includes('item')) this.arcade?.use();
    if (actions.includes('repair')) this.arcade?.useOrRepair();
    if (actions.includes('overtake')) {
      const ers = this.player.ers;
      if (ers.activateOvertake()) this.hud.toast('오버테이크 모드: 전기 출력 추가');
      else this.hud.toast(ers.overtakeLeft ? '오버테이크 모드: 앞차와 1초 이내일 때' : '오버테이크 모드는 한 바퀴에 한 번');
    }
    const frozen = this.race?.frozen ?? false;
    const playerInput = frozen ? HOLD : this.arcade?.playerSpinning ? this.arcade.inputFor(this.race!.racers.findIndex((r) => r.isPlayer), input) : this.assistInput(input);
    if (this.drift) this.player.physics.stability = playerInput.handbrake > 0.5 ? this.assist.stability * DRIFT_STABILITY : this.assist.stability;
    this.player.fixedUpdate(playerInput, dt);
    if (this.drift && !frozen) this.driftStep(playerInput, dt);
    if (this.race) {
      this.race.racers.forEach((r, i) => {
        if (!r.ai) return;
        const ai = frozen ? HOLD : r.ai.update(dt, this.vehicles);
        r.vehicle.fixedUpdate(this.arcade && !frozen ? this.arcade.inputFor(i, ai) : ai, dt);
      });
    }
    this.physics.step();
    this.arcade?.step(dt);
    for (const v of this.vehicles) v.snapshot();
    this.opts.net?.afterStep(dt);
    if (this.race) {
      this.recoverAI(dt);
      this.race.update(dt);
      this.schedule?.step(this.race, this.track.getCenterline().length, dt);
      if (this.opts.onRaceEvent) this.watchRace(this.opts.onRaceEvent);
      if (this.race.state === 'finished' && !this.finishReported) {
        this.finishReported = true;
        this.opts.onFinish?.(this.result());
      }
    }

    if (this.player.position.y < this.track.bounds.min.y - 10) this.resetPlayer(true);
    this.outTime = this.track.isOutOfBounds(this.player.position) ? this.outTime + dt : 0;
    // 코스 밖 자동 복귀: 프로필 시간 (F1_RAW = 0 → 하지 않음, R 로 직접)
    if (this.profile.outOfBounds > 0 && this.outTime > Math.max(OUT_OF_BOUNDS_DELAY, this.profile.outOfBounds)) this.resetPlayer();
    // 카트 트랙 복귀 보조: 잔디 · 모래에서 느리게 오래 있으면 트랙으로
    if (this.profile.offTrackSlow > 0 && !frozen) {
      const s = this.track.surfaceAt(this.player.position);
      const stuck = s !== 'asphalt' && s !== 'kerb' && Math.abs(this.player.physics.forwardSpeed) < 4;
      this.slowOffTime = stuck ? this.slowOffTime + dt : 0;
      if (this.slowOffTime > this.profile.offTrackSlow) { this.slowOffTime = 0; this.resetPlayer(); }
    }
    if (this.player.isFlipped() && this.player.physics.speed < 3) {
      this.flippedTime += dt;
      if (this.flippedTime > FLIP_RESET_DELAY) this.resetPlayer();
    } else this.flippedTime = 0;

    if (!frozen) this.lapTimer.update(this.track.nearestIndex(this.player.position), dt);
    if (this.lapTimer.event) this.lapEvent = this.lapTimer.event;
    this.perf.endPhysics();
  }

  /**
   * 코너 보조 (F1 레포 Game.ts 와 같음): 바로 앞 레이싱 라인 속도 한계 × 보조 비율을 넘으면
   * 액셀을 떼고 브레이크. 직선(한계 = 최고속도)은 그대로.
   */
  private assistInput(input: VehicleInput): VehicleInput {
    const hold = this.input.activeSource === 'hand' && this.profile.handHold ? Math.max(this.cornerHold, HAND_CORNER_HOLD) : this.cornerHold;
    if (hold <= 0) return input;
    const line = this.racingLine;
    const speed = this.player.physics.forwardSpeed;
    this.assistIndex = line.nearestFrom(this.player.object3D.position, this.assistIndex);
    const limit = line.limitAhead(this.assistIndex, Math.max(speed, 0) * ASSIST_LOOKAHEAD);
    const over = limit < this.player.physics.config.maxSpeed ? speed - limit * hold : 0;
    if (over <= 0) return input;
    Object.assign(this.assisted, input);
    this.assisted.throttle = 0;
    this.assisted.brake = Math.max(input.brake, Math.min(over / 4, 1));
    return this.assisted;
  }

  /** 드리프트 게이지 · 부스트: 미끄러짐 각도는 차 머리 방향과 진행 방향 사이. */
  private driftStep(input: VehicleInput, dt: number): void {
    const body = this.player.physics.body;
    const lv = body.linvel();
    const q = body.rotation();
    const fwd = this._fwd.set(0, 0, -1).applyQuaternion(this._quat.set(q.x, q.y, q.z, q.w));
    const speed = Math.hypot(lv.x, lv.z);
    const along = (lv.x * fwd.x + lv.z * fwd.z) / Math.max(speed, 1e-3);
    const slip = speed > 1 ? Math.acos(Math.min(Math.max(along, -1), 1)) : 0;
    const accel = this.drift!.update(dt, slip, speed, input.handbrake);
    if (accel > 0) {
      const m = body.mass() * accel * dt;
      body.applyImpulse({ x: fwd.x * m, y: 0, z: fwd.z * m }, true);
    }
  }

  /** AI cars that are flipped, off the world or stuck go back on track. */
  private recoverAI(dt: number): void {
    for (const r of this.race!.racers) {
      if (!r.ai) continue;
      const v = r.vehicle;
      let t = this.aiTimers.get(v);
      if (!t) this.aiTimers.set(v, (t = { flip: 0, out: 0 }));
      t.flip = v.isFlipped() && v.physics.speed < 3 ? t.flip + dt : 0;
      t.out = this.track.isOutOfBounds(v.position) ? t.out + dt : 0;
      if (t.flip > FLIP_RESET_DELAY || t.out > OUT_OF_BOUNDS_DELAY || v.position.y < this.track.bounds.min.y - 10 || r.ai.unstuckCount >= 3) {
        v.teleport(this.track.getResetPose(v.position));
        r.ai.resetState();
        r.ai.unstuckCount = 0;
        t.flip = t.out = 0;
        this.race!.resync(r);
      }
    }
  }

  private update(frameDt: number, alpha: number): void {
    this.perf.beginFrame();
    this.dynamicResolution?.update(this.perf.snapshot);
    this.qualityGovernor?.update(this.perf.snapshot);
    this.perf.snapshot.pixelRatio = this.renderer.getPixelRatio();
    for (const v of this.vehicles) v.render(alpha);
    const cam = this.followCamera.camera.position;
    const detail = QUALITY.carDetail * QUALITY.carDetail;
    for (const v of this.vehicles) v.visual.setDetail?.(v.object3D.position.distanceToSquared(cam) < detail);
    this.aiDecor.update(cam);
    this.followCamera.update(this.player.object3D, this.player.physics.forwardSpeed / this.player.config.maxSpeed, frameDt);
    this.environment.update(this.player.object3D.position);
    this.track.update(performance.now() / 1000, cam);
    this.arcade?.render(performance.now() / 1000);
    this.minimap.update(this.minimapCars);
    this.racingLine.update(this.player.object3D.position, this.player.physics.forwardSpeed);
    this.hud.updateLaps(this.lapTimer, this.lapEvent);
    this.lapEvent = null;
    if (this.drift && this.driftGauge) {
      this.driftGauge.style.setProperty('--gauge', String(this.drift.boosting ? 1 : this.drift.gauge));
      this.driftGauge.classList.toggle('full', this.drift.gauge >= 1);
      this.driftGauge.classList.toggle('boost', this.drift.boosting);
    }
    if (this.race) this.hud.updateRace(this.race);
    const gearbox = this.player.gearbox;
    this.hud.update(this.perf.snapshot, {
      speedKmh: this.player.speedKmh,
      gear: gearbox ? gearbox.label : '',
      rpmRatio: gearbox ? gearbox.rpmRatio : 0,
      input: this.input.activeSource,
      ers: this.player.config.mgukPower > 0
        ? {
            charge: this.player.ers.charge,
            power: this.player.ers.power,
            straight: this.player.aeroMode > 0.5,
            overtake: this.player.ers.overtakeActive ? 'active' : this.player.ers.overtakeAvailable ? 'ready' : null,
          }
        : undefined,
      tow: 1 - this.player.physics.wake.drag,
      dirty: 1 - (this.player.physics.wake.front + this.player.physics.wake.rear) / 2,
    });
    if (this.carAudio && gearbox && this.audio.running) {
      this.carAudio.update(
        { rpmRatio: gearbox.rpmRatio, throttle: this.player.throttle, speed: this.player.physics.speed, slip: this.player.physics.maxSlip, shifting: gearbox.shiftTimer > 0 },
        frameDt,
      );
      this.updateVoices();
    }
  }

  /** Listener = camera; opponents' engines are positioned in 3D. */
  private updateVoices(): void {
    const ctx = this.audio.ctx;
    if (!ctx || this.voices.size === 0) return;
    const cam = this.followCamera.camera;
    const l = ctx.listener;
    cam.getWorldDirection(this._camDir);
    if (l.positionX) {
      l.positionX.value = cam.position.x;
      l.positionY.value = cam.position.y;
      l.positionZ.value = cam.position.z;
      l.forwardX.value = this._camDir.x;
      l.forwardY.value = this._camDir.y;
      l.forwardZ.value = this._camDir.z;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    }
    for (const [v, voice] of this.voices) {
      const p = v.object3D.position;
      voice.update(p.x, p.y, p.z, v.gearbox?.rpmRatio ?? 0.3, v.throttle);
    }
  }

  private render(): void {
    this.perf.beginSection();
    // 섬 그림체 재질(운전석 캐릭터 · 섬 카트 · 관중)은 섬과 셰이더 값을 같이 쓴다: 섬의 휘는 지평선(uCurve) · 그리기 반경 · 밤빛이
    // 켜진 채면 멀리 있는 차 몸 · 캐릭터가 땅으로 가라앉아 바퀴만 보임 → 레이스를 그리는 동안만 끔 (2026-11-22)
    if (this.postFx) { const saved = WORLD_ONLY.map((k) => U[k].value); for (const k of WORLD_ONLY) U[k].value = 0; try { this.postFx.render(0); } finally { WORLD_ONLY.forEach((k, i) => { U[k].value = saved[i]; }); } }
    else renderOffWorld(this.renderer, this.scene, this.followCamera.camera);
    this.perf.endRender(this.renderer.info);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      // 레이스 중 Esc: 한 번은 확인 창 (실수로 나가 기권 · 미완주가 되지 않게), 창에서 한 번 더 = 나가기
      if (this.exitConfirm) this.exit();
      else if (!this.race || this.race.state !== 'finished') this.askExit(); // 결승 뒤(결과 패널)는 바로
      else this.exit();
      return;
    }
    if (this.exitConfirm && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); this.closeExitConfirm(); return; }
    if (e.code === 'KeyL' && !e.repeat) this.racingLine.mesh.visible = !this.racingLine.mesh.visible;
    if (e.code === 'KeyK' && !e.repeat) this.hud.toast(`카메라 흔들림: ${this.followCamera.cycleShake()}`);
    if (e.code === 'KeyC' && !e.repeat) {
      const mode = this.followCamera.cycleMode();
      this.hud.toast(`시점: ${CAMERA_LABELS[mode]}`);
      try {
        localStorage.setItem('racing:camera', mode);
      } catch {
        /* not remembered */
      }
    }
  };

  private onResize = (): void => {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h);
    this.followCamera.setAspect(w / h);
  };
}

/** 나와 바로 붙은 차(내가 1등이면 2등, 아니면 바로 앞 차)와의 시간 차(s). 모르면 null. */
function rivalGap(race: RaceManager, standings: Racer[], me: Racer): number | null {
  const i = standings.indexOf(me);
  const rival = standings[i === 0 ? 1 : i - 1];
  if (!rival) return null;
  if (race.isDone(me) && race.isDone(rival)) return Math.abs(race.resultTime(me) - race.resultTime(rival));
  return i === 0 ? race.gap(me, rival) : race.gap(rival, me);
}

function racer(name: string, vehicle: Vehicle, ai: AIDriver | null, isPlayer: boolean, color: number): Racer {
  return { name, vehicle, ai, isPlayer, progress: 0, lastIndex: 0, finished: false, finishTime: 0, color };
}

/** AI 리버리 묶음 (색 · 포인트 · 무늬): 6단계 리버리 다양화, 8가지. */
const AI_LIVERIES: { color: number; accent: number; pattern?: { kind: 'stripes' | 'diagonal' | 'dots' | 'checker' | 'zigzag'; color: number; scale: number } }[] = [
  { color: 0x2766d6, accent: 0xf2f2f2, pattern: { kind: 'stripes', color: 0xf2f2f2, scale: 1 } },
  { color: 0xf2c014, accent: 0x1c1c1c },
  { color: 0x1f9d55, accent: 0xf2f2f2, pattern: { kind: 'diagonal', color: 0x0f5a31, scale: 1.2 } },
  { color: 0xeeeeee, accent: 0xd8312b, pattern: { kind: 'checker', color: 0x1c1c1c, scale: 0.8 } },
  { color: 0xf28c28, accent: 0x1c1c1c },
  { color: 0x7b4fd6, accent: 0xf2f2f2, pattern: { kind: 'zigzag', color: 0xf27ba8, scale: 1 } },
  { color: 0x1f2226, accent: 0xf2c014, pattern: { kind: 'stripes', color: 0xf2c014, scale: 1.4 } },
  { color: 0x5ec8e8, accent: 0x1c1c1c, pattern: { kind: 'dots', color: 0xffffff, scale: 1 } },
];

/** k 번째 AI 리버리 (내 차 색과 가까운 것은 건너뜀). */
function aiLivery(k: number, mine: number): (typeof AI_LIVERIES)[number] {
  const near = (a: number, b: number) => Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255)) < 120;
  const list = AI_LIVERIES.filter((l) => !near(l.color, mine));
  return list[(k - 1 + list.length * 4) % list.length];
}

/** 앉힌 운전자 머리가 지붕(roofY)을 뚫으면 자리 높이 기준으로 줄임 (GT 닫힌 차체). */
function fitUnderRoof(visual: { root: THREE.Object3D; seatPoint?: THREE.Vector3; roofY?: number }, seat: THREE.Object3D): void {
  if (visual.roofY === undefined || !visual.seatPoint) return;
  visual.root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(visual.root.matrixWorld).invert();
  const box = new THREE.Box3().setFromObject(seat).applyMatrix4(inv);
  const room = visual.roofY - 0.08 - visual.seatPoint.y, top = box.max.y - visual.seatPoint.y;
  if (top > room && top > 0) seat.scale.multiplyScalar(room / top);
}

function colorOf(def: CarDefinition): number {
  return liveryFor(def.id, def.spec.color, def.spec.accent ?? 0xffffff).primary;
}

/** 섬 캐릭터를 앉은 자세로 (다리 · 팔 앞으로 = 핸들 잡기). 캐릭터는 +Z 를 보고, 차는 -Z 가 앞. */
export async function seatedAvatar(look: unknown, height: number): Promise<THREE.Object3D | null> {
  try {
    const { Avatar } = await import('../../game/character.js');
    const a = new Avatar(look, { height }) as { root: THREE.Object3D; joints: Record<string, THREE.Object3D> };
    const J = a.joints;
    for (const leg of [J.legL, J.legR]) if (leg) leg.rotation.x = -Math.PI / 2;
    for (const arm of [J.armL, J.armR]) if (arm) arm.rotation.x = -1.15;
    a.root.rotation.y = Math.PI;
    a.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    // 앉은 자세의 맨 아래(엉덩이 · 다리)가 자리 높이에 오게
    const seat = new THREE.Group();
    seat.add(a.root);
    seat.userData.head = J.head; // 그린 몸통(headOnly)이면 seatDriver 가 이 머리만 남김
    a.root.updateMatrixWorld(true);
    a.root.position.y = -new THREE.Box3().setFromObject(a.root).min.y;
    return seat;
  } catch (e) {
    console.warn('driver avatar failed', e);
    return null;
  }
}

export { seatDriver };
