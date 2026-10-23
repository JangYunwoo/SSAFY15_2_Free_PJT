import './center.css';
import type { RaceResult, RacingSession } from '../core/RacingSession';
import { QUALITY_OPTIONS, readTier, saveTier, type QualityTier } from '../performance/Quality';
import { CARS, type CarDefinition } from '../vehicle/cars';
import { tierTracks } from '../world/tracks';
import { dailyTrackId, kstDate, randomTrackId, TRACK_RULES } from '../world/TrackGenerator';
import { DIAMOND_ASSISTS, findTier, TIERS, type TierId } from '../tiers';
import { adjustStat, loadBuild, mergeBuilds, recommendStats, saveBuild, shapeOfMesh, STAT_DEFS, STAT_RULES, type CarBuild, type DrawnShape, type StatId, type Stats } from '../stats';
import { loadSeedPool } from '../world/tracks/random';
import { racingLeagueApi } from '../../api/racingLeagueApi.js';
import { randomId } from '../../lib/secureCrypto.js';
import { liveryFromLook, regionAreas, type Livery } from '../vehicle/cars/Livery';

/**
 * 레이싱 센터: 섬에서 들어오는 레이싱 리그 전용 화면 (1단계).
 *
 * 한 번에 한 화면(전체 화면 패널)만 보인다 — 홈 → 모드 → 차 → 맵 → 설정 → 로딩 → 레이스 → 결과 → 홈.
 * Esc 는 한 단계 뒤로(홈에서 Esc = 섬으로). 레이스 중 Esc 는 `RacingSession` 이 받아 `onExit` 로 돌려준다.
 * 고르는 항목은 F1 레포 `ui/Menu.ts` 의 `MenuSelection`(차 · 서킷 · 상대 수 · 랩) 그대로, 앞에 홈 · 모드를 붙였다.
 * 차는 티어(실버 카트 · 골드 세단 · 플래티넘 스포츠카 · 다이아 F1)를 먼저 고르고 그 티어 차 중에서(2a). 맵은 몬차 · 랜덤 맵(시드) · 오늘의 서킷(3a), 서울 코스는 3b.
 * 차고(2b): 외형(기본 색 · 내가 그린 차의 색 · 무늬) + 스탯 200 분배(추천대로 · 직접 조정, 티어 × 차마다 저장 — 회원은 서버에도, 4a).
 * 기록(4a): 회원의 AI 레이스는 출발 티켓 → 결과(구간 시각 · 순위)를 서버에 낸다. 연습 · 풀 밖 랜덤 시드는 기록하지 않는다.
 * 랭크(4b): 랭크전은 내 랭크 티어 차로, 맵 · 3랩 · AI 7대는 서버가 정한다(티켓을 먼저 받고 그 맵을 불러옴). 순위 · RP 는 서버 응답으로 보여 준다.
 * 랭킹 화면: 티어 RP 순위 · 맵 최고 랩 (전체 · 친구 · 나).
 */
export interface RaceSelection {
  mode: 'practice' | 'race' | 'ranked';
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
}

/** 이번 판 기록 상태 (결과 화면 한 줄). */
interface RaceRecord {
  raceId: string;
  state: 'starting' | 'ready' | 'saving' | 'saved' | 'error' | 'off';
  message?: string;
  key?: string;
  response?: RaceResponse;
}

/** 결과 응답 (4a 기록 + 4b 랭크전 rank · standings). */
interface RaceResponse {
  finishRank?: number;
  records?: { newBestLap?: boolean; newBestFinish?: boolean };
  rank?: RankChange;
  standings?: { name: string; time: number | null; me: boolean }[];
}
interface SeriesView { kind: 'promotion' | 'relegation'; games: number; wins: number; need: number; total: number; topRank: number }
interface RankChange { tierBefore: TierId; rpBefore: number; tier: TierId; rp: number; delta: number; event?: string; series?: SeriesView }
interface ProfileView { season: number; tier: TierId; rp: number; rpMax: number; series?: SeriesView; peakTier: TierId; rankedGames: number; rank?: number }
interface RankingRow { rank: number; nickname: string; rp: number; series?: string | null; me: boolean }
interface MapRow { rank: number; nickname: string; bestLap: number; bestFinish: number | null; me: boolean }
type Scope = 'all' | 'friends' | 'me';

type Screen = 'home' | 'mode' | 'car' | 'map' | 'settings' | 'loading' | 'race' | 'result' | 'garage' | 'ranking';

/** 차고에서 고른 그린 차: 색 · 무늬와 옆모습 수치 (추천 분배). */
export interface DrawnPick {
  id: string;
  name: string;
  livery: Livery | null;
  shape: DrawnShape | null;
}
interface DrawnItem { id: string; name: string; colors: string[] }

/** 뒤로(Esc) 한 단계: 로딩 · 레이스는 직접 처리. */
const BACK: Partial<Record<Screen, Screen>> = { mode: 'home', car: 'mode', map: 'car', settings: 'map', result: 'home', garage: 'home', ranking: 'home' };
/** 고를 수 있는 실제 서킷 (서울 코스는 3b). */
const AI_OPTIONS = [3, 5, 7, 9];
const LAP_OPTIONS = [1, 3, 5];
const SCREEN_TITLES: Record<Screen, string> = {
  home: '레이싱 센터', garage: '차고', mode: '모드', car: '차', map: '맵', settings: '설정', loading: '불러오는 중', race: '', result: '결과', ranking: '랭킹',
};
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
  screen: Screen = 'home';
  session: RacingSession | null = null;
  readonly selection: RaceSelection = { mode: 'race', tier: 'silver', carId: 'kart-red', diamondAssist: 'off', trackId: tierTracks('silver')[0].id, map: 'track', seed: newSeed(), drawn: null, ai: 5, laps: 3, quality: readTier() };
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

  constructor(
    private readonly container: HTMLElement,
    private readonly opts: RacingCenterOptions,
  ) {
    const root = (this.root = document.createElement('div'));
    root.className = 'racing-root racing-center';
    root.addEventListener('click', this.onClick);
    root.addEventListener('change', this.onChange);
    container.append(root);
    window.addEventListener('keydown', this.onKeyDown);
    this.show('home');
    if (this.member()) { void this.loadServerBuilds(); void this.loadProfile(); }
  }

  /** 회원: 랭크 상태 (홈 · 랭크전 티어). */
  private async loadProfile(): Promise<void> {
    try {
      this.profile = (await racingLeagueApi.profile()) as ProfileView;
      if (!this.closed && (this.screen === 'home' || this.screen === 'mode')) this.show(this.screen);
    } catch {
      /* 오프라인: 랭크전만 못 함 */
    }
  }

  private member(): boolean {
    return this.opts.member?.() ?? false;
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
  show(screen: Screen): void {
    this.screen = screen;
    this.root.dataset.screen = screen;
    this.root.hidden = screen === 'race';
    if (screen === 'race') return;
    const back = BACK[screen] || screen === 'home' ? `<button type="button" class="rc-back" data-act="back">← ${screen === 'home' ? '섬으로' : '뒤로'} <small>Esc</small></button>` : '';
    this.root.innerHTML = `<div class="rc-panel">
      <header class="rc-head">${back}<h1>${SCREEN_TITLES[screen]}</h1></header>
      <div class="rc-body">${this.body(screen)}</div>
    </div>`;
  }

  /** 레이스 중이면 끝내고, 센터 DOM · 리스너를 전부 정리. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.loadToken++;
    this.endSession();
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  // --------------------------------------------------------------------

  private body(screen: Screen): string {
    const s = this.selection;
    switch (screen) {
      case 'home':
        return `<p class="rc-lead">카트에서 F1까지, 티어로 올라가는 레이싱 리그</p>
          ${this.profileLine()}
          <div class="rc-grid">
            ${card('go-mode', '🏁 혼자 하기', '랭크전 · AI 레이스 · 연습')}
            ${card('', '👥 멀티', '준비 중', 'disabled')}
            ${card('go-garage', '🔧 차고', `스탯 200 · 외형 — ${findTier(s.tier).name} ${this.statLine()}`)}
            ${this.member() ? card('go-ranking', '🏆 랭킹', '티어 RP 순위 · 맵 최고 랩') : card('', '🏆 랭킹', '로그인하면 볼 수 있어요', 'disabled')}
          </div>`;
      case 'mode':
        return `<div class="rc-grid">
            ${card('mode:race', '🏎️ AI 레이스', `AI 상대와 ${s.laps}랩`, s.mode === 'race' ? 'selected' : '')}
            ${card('mode:practice', '⏱️ 연습', '혼자 자유 주행 · 최고 랩', s.mode === 'practice' ? 'selected' : '')}
            ${this.member() ? card('mode:ranked', '🎖️ 랭크전', this.profile ? `${findTier(this.profile.tier).name} · AI 7대 · 3랩 · 맵은 서버가` : '랭크 정보를 불러오는 중…', !this.profile ? 'disabled' : s.mode === 'ranked' ? 'selected' : '') : card('', '🎖️ 랭크전', '로그인하면 할 수 있어요', 'disabled')}
          </div>${s.mode === 'ranked' ? '<p class="rc-note">랭크전: 순위로 RP 가 오르내려요. 출발한 판을 나가면 꼴찌(미완주)로 기록돼요. 스탯은 출발할 때 잠겨요.</p>' : ''}${next('car')}`;
      case 'car':
        return `<h2>티어</h2><div class="rc-chips">${(s.mode === 'ranked' ? TIERS.filter((t) => t.id === s.tier) : TIERS).map((t) => chip(`tier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name} · ${t.car}`, t.id === s.tier, `최고 약 ${t.topSpeedKmh} km/h`)).join('')}</div>
          ${s.mode === 'ranked' ? '<p class="rc-note">랭크전은 내 랭크 티어 차로만 달려요.</p>' : ''}
          <p class="rc-note">${tierNote(s.tier)}</p>
          <div class="rc-grid">${tierCars(s.tier).map((c) => carCard(c, c.id === s.carId)).join('')}</div>
          <p class="rc-note">내 차: ${s.drawn ? `🎨 ${esc(s.drawn.name)}` : '기본 색'} · 스탯 ${this.statLine()} <button type="button" class="rc-chip" data-act="go-garage">🔧 차고에서 바꾸기</button></p>${next(s.mode === 'ranked' ? 'settings' : 'map')}`;
      case 'map':
        return `<h2>${findTier(s.tier).name} 실제 맵</h2><div class="rc-grid">${tierTracks(s.tier).map((t) =>
          card(`track:${t.id}`, `${t.id.startsWith('seoul-') ? '🏙️ ' : ''}${t.name}`, `${t.location} · ${t.lengthKm} km`, s.map === 'track' && t.id === s.trackId ? 'selected' : '')).join('')}
          </div><h2>시드 맵</h2><div class="rc-grid">
            ${card('map:random', '🎲 랜덤 맵', `시드 ${s.seed} · ${findTier(s.tier).name} ${TRACK_RULES[s.tier].km.join('~')} km`, s.map === 'random' ? 'selected' : '')}
            ${card('map:daily', '📅 오늘의 서킷', `${kstDate()} · ${findTier(s.tier).name} · 하루 동안 같은 맵`, s.map === 'daily' ? 'selected' : '')}
          </div>
          ${s.map === 'random' ? `<h2>시드</h2><div class="rc-chips"><input class="rc-seed" type="number" inputmode="numeric" min="1" max="999999999" value="${s.seed}" aria-label="시드"><button type="button" class="rc-chip" data-act="reroll">🎲 다시 뽑기</button></div>
            <p class="rc-note">같은 시드 = 같은 맵. 친구에게 시드를 알려 주면 같은 맵에서 달릴 수 있어요.</p>` : ''}
          ${next('settings')}`;
      case 'settings':
        return `${s.mode === 'race'
            ? `<h2>상대 수</h2><div class="rc-chips">${AI_OPTIONS.map((n) => chip(`ai:${n}`, `${n}대`, n === s.ai)).join('')}</div>
               <h2>랩 수</h2><div class="rc-chips">${LAP_OPTIONS.map((n) => chip(`laps:${n}`, `${n}랩`, n === s.laps)).join('')}</div>`
            : ''}
          ${findTier(s.tier).assistOptional ? `<h2>주행 보조</h2><div class="rc-chips">${DIAMOND_ASSISTS.map((a) => chip(`assist:${a.id}`, a.name, a.id === s.diamondAssist)).join('')}</div>` : ''}
          <h2>그래픽</h2><div class="rc-chips">${QUALITY_OPTIONS.map(([t, name, note]) => chip(`quality:${t}`, name, t === s.quality, note)).join('')}</div>
          <h2>조작</h2><p class="rc-note">방향키 · WASD 운전, Space 사이드 브레이크${findTier(s.tier).drift ? '(코너에서 꾹 → 드리프트, 게이지가 차면 놓아서 부스트)' : ''}, C 카메라, Esc 나가기 · 휴대폰은 화면 버튼</p>
          <button type="button" class="rc-start" data-act="start">출발 ▶ <small>Enter</small></button>`;
      case 'loading':
        return `<p class="rc-loading">서킷 · 차를 불러오는 중…</p>`;
      case 'result':
        return this.resultBody();
      case 'garage':
        return this.garageBody();
      case 'ranking':
        return this.rankingBody();
      default:
        return '';
    }
  }

  private resultBody(): string {
    if (this.selection.mode === 'ranked') return this.rankedResultBody();
    const r = this.result;
    const head = !r ? '<p class="rc-lead">기록 없음</p>'
      : r.position ? `<p class="rc-place">${r.position}위로 완주!</p>`
      : '<p class="rc-place">연습 끝</p>';
    const rows = r?.rows.length
      ? `<ol class="rc-standings">${r.rows.map((x, i) => `<li class="${x.isPlayer ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.name)}<span>${x.time}</span></li>`).join('')}</ol>`
      : '';
    return `${head}${rows}<p class="rc-note">최고 랩 ${r?.bestLap ?? '—'}</p>${this.recordLine()}
      <div class="rc-actions"><button type="button" class="rc-start" data-act="again">다시 달리기</button><button type="button" class="rc-secondary" data-act="home">홈으로</button></div>`;
  }

  private readonly onClick = (e: MouseEvent): void => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || el.hasAttribute('disabled')) return;
    const [act, value] = el.dataset.act!.split(':');
    const s = this.selection;
    if (act === 'back') this.back();
    else if (act === 'go-mode') this.show('mode');
    else if (act === 'go-garage') this.openGarage();
    else if (act === 'go-ranking') this.openRanking();
    else if (act === 'rtier') { this.ranking.tier = value as TierId; this.ranking.mapId = ''; void this.loadRanking(); }
    else if (act === 'rscope') { this.ranking.scope = value as Scope; void this.loadRanking(); }
    else if (act === 'rmap') { this.ranking.mapId = value; void this.loadRanking(); }
    else if (act === 'gtier') { s.tier = value as TierId; s.carId = tierCars(s.tier)[0].id; this.fitTrack(); this.garageWhy = recommendStats(s.drawn?.shape ?? null).why; this.show('garage'); }
    else if (act === 'look') void this.pickLook(value);
    else if (act === 'stat') this.changeStat(value as StatId, Number(el.dataset.d));
    else if (act === 'recommend') this.applyRecommend();
    else if (act === 'next') this.show(value as Screen);
    else if (act === 'mode') { s.mode = value as RaceSelection['mode']; if (s.mode === 'ranked') this.fitRankedTier(); this.show('mode'); }
    else if (act === 'tier') { s.tier = value as TierId; s.carId = tierCars(s.tier)[0].id; this.fitTrack(); this.show('car'); }
    else if (act === 'car') { s.carId = value; this.show('car'); }
    else if (act === 'assist') { s.diamondAssist = value; this.show('settings'); }
    else if (act === 'track') { s.trackId = value; s.map = 'track'; this.show('map'); }
    else if (act === 'map') { s.map = value as RaceSelection['map']; this.show('map'); }
    else if (act === 'reroll') { s.seed = newSeed(); this.show('map'); }
    else if (act === 'ai') { s.ai = Number(value); this.show('settings'); }
    else if (act === 'laps') { s.laps = Number(value); this.show('settings'); }
    else if (act === 'quality') { s.quality = value as QualityTier; saveTier(s.quality); this.show('settings'); }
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
    else if (e.code === 'Enter' && this.screen === 'settings') { e.preventDefault(); void this.startRace(); }
  };

  private back(): void {
    if (this.screen === 'home') { this.close(); this.opts.onExit(); return; }
    if (this.screen === 'loading') { this.loadToken++; this.endSession(); this.show('settings'); return; }
    if (this.screen === 'result') { this.endSession(); this.show('home'); return; }
    if (this.screen === 'settings' && this.selection.mode === 'ranked') { this.show('car'); return; }
    const to = BACK[this.screen];
    if (to) this.show(to);
  }

  // --- 차고 ---------------------------------------------------------------

  /** 지금 티어 × 차의 분배 (저장한 것, 없으면 추천). */
  currentStats(): Stats {
    const s = this.selection;
    return loadBuild(s.tier, carKeyOf(s.drawn))?.stats ?? recommendStats(s.drawn?.shape ?? null).stats;
  }

  /** 티어를 바꾸면 그 티어 실제 맵 목록 안의 맵으로 (실버 · 골드 서울, 플래티넘 · 다이아 F1). */
  private fitTrack(): void {
    const list = tierTracks(this.selection.tier);
    if (!list.some((t) => t.id === this.selection.trackId)) this.selection.trackId = list[0].id;
  }

  private statLine(): string {
    const st = this.currentStats();
    return STAT_DEFS.map((d) => st[d.id]).join(' · ');
  }

  private openGarage(): void {
    this.garageWhy = recommendStats(this.selection.drawn?.shape ?? null).why;
    this.show('garage');
    if (this.drawnList === null) void this.loadDrawnList();
  }

  private async loadDrawnList(): Promise<void> {
    try {
      const { listDrawnVehicles } = await import('../../api/drawnVehicleApi.js');
      const res = (await listDrawnVehicles()) as { items?: DrawnItem[] } | null;
      this.drawnList = res?.items ?? [];
    } catch {
      this.drawnList = 'guest';
    }
    if (!this.closed && this.screen === 'garage') this.show('garage');
  }

  private async pickLook(id: string): Promise<void> {
    const s = this.selection;
    if (id === 'default') {
      s.drawn = null;
    } else {
      try {
        const { getDrawnVehicle } = await import('../../api/drawnVehicleApi.js');
        const v = (await getDrawnVehicle(id)) as { id: string; name?: string; mesh?: { aspect?: number; parts?: { polygon: [number, number][] }[]; paint?: { labels?: number[] } }; look?: Parameters<typeof liveryFromLook>[0] };
        s.drawn = { id: v.id, name: v.name || '내 그림 차', livery: liveryFromLook(v.look, regionAreas(v.mesh?.paint?.labels)), shape: shapeOfMesh(v.mesh) };
      } catch {
        return;
      }
    }
    if (this.closed) return;
    this.garageWhy = recommendStats(s.drawn?.shape ?? null).why;
    this.show('garage');
  }

  private changeStat(id: StatId, delta: number): void {
    const s = this.selection;
    this.storeBuild({ tier: s.tier, carKey: carKeyOf(s.drawn), stats: adjustStat(this.currentStats(), id, delta), source: 'manual', updatedAt: new Date().toISOString() });
    this.show('garage');
  }

  private applyRecommend(): void {
    const s = this.selection;
    const r = recommendStats(s.drawn?.shape ?? null);
    this.garageWhy = r.why;
    this.storeBuild({ tier: s.tier, carKey: carKeyOf(s.drawn), stats: r.stats, source: 'recommend', updatedAt: new Date().toISOString() });
    this.show('garage');
  }

  private garageBody(): string {
    const s = this.selection;
    const st = this.currentStats();
    const build = loadBuild(s.tier, carKeyOf(s.drawn));
    const list = this.drawnList;
    const looks = [
      card('look:default', '기본 색', '티어 차 색 그대로', s.drawn ? '' : 'selected'),
      ...(Array.isArray(list) ? list.map((d) => card(`look:${d.id}`, `${swatches(d.colors)}${esc(d.name || '내 그림 차')}`, '내가 그린 차 · 색 · 무늬', s.drawn?.id === d.id ? 'selected' : '')) : []),
    ].join('');
    const listNote = list === null ? '내 그린 차를 불러오는 중…' : list === 'guest' ? '로그인하면 내가 그린 차의 색 · 무늬를 입힐 수 있어요.' : list.length ? '' : '아직 그린 차가 없어요. 섬에서 차를 그려 보세요.';
    const { min, max, total } = STAT_RULES;
    const bars = STAT_DEFS.map((d) => {
      const v = st[d.id];
      return `<div class="rc-stat"><span class="rc-stat-name" title="${esc(d.physics)}">${d.name}</span>
        <button type="button" class="rc-chip" data-act="stat:${d.id}" data-d="-2"${v <= min ? ' disabled' : ''}>−</button>
        <i class="rc-bar"><b style="width:${((v - min) / (max - min)) * 100}%"></b></i>
        <button type="button" class="rc-chip" data-act="stat:${d.id}" data-d="2"${v >= max ? ' disabled' : ''}>+</button>
        <strong>${v}</strong></div>`;
    }).join('');
    const why = this.garageWhy.length ? ` — ${this.garageWhy.join(' · ')}` : s.drawn ? ' — 모양 규칙에 맞는 게 없어 균형' : '';
    return `<h2>티어</h2><div class="rc-chips">${TIERS.map((t) => chip(`gtier:${t.id}`, `<i class="rc-swatch" style="background:${t.color}"></i>${t.name} · ${t.car}`, t.id === s.tier)).join('')}</div>
      <h2>외형</h2><div class="rc-grid">${looks}</div>${listNote ? `<p class="rc-note">${listNote}</p>` : ''}
      <p class="rc-note">모양 · 크기 · 무게는 티어 차체 틀 그대로, 그림의 색 · 무늬만 입혀요.</p>
      <h2>스탯 (합계 ${total} · 한 스탯 ${min}~${max})</h2>${bars}
      <p class="rc-note">${build?.source === 'manual' ? '직접 조정한 분배' : '추천 분배'}${why} · 끝까지 올려도 ±8% 라 실력이 더 커요. 이 티어 × 이 차에 저장돼요.</p>
      <div class="rc-actions"><button type="button" class="rc-secondary" data-act="recommend">추천대로</button><button type="button" class="rc-start" data-act="go-mode">혼자 하기 ▶</button></div>`;
  }

  private async startRace(): Promise<void> {
    this.endSession();
    this.result = null;
    this.show('loading');
    const token = ++this.loadToken;
    const s = this.selection;
    if (s.mode === 'ranked') this.fitRankedTier(); // 승급 · 강등 뒤 다음 판은 새 티어
    const stats = this.currentStats();
    this.record = null;
    let trackId = s.map === 'random' ? randomTrackId(s.tier, s.seed) : s.map === 'daily' ? dailyTrackId(s.tier) : s.trackId;
    let ai = s.mode === 'race' ? s.ai : 0;
    let laps = s.laps;
    let ticket: Promise<void> = Promise.resolve();
    if (s.mode === 'ranked') {
      // 랭크전: 서버가 맵 · 랩 · AI 수를 정한다 → 티켓을 먼저 받고 그 맵을 불러옴
      try {
        const t = await this.startRankedTicket(stats);
        if (token !== this.loadToken) return;
        trackId = t.mapId;
        ai = t.aiCount;
        laps = t.laps;
      } catch (err) {
        if (token !== this.loadToken) return;
        this.root.querySelector('.rc-body')!.innerHTML = `<p class="rc-loading error">랭크전을 시작하지 못했어요: ${esc(errorMessage(err))}</p>`;
        return;
      }
    } else {
      ticket = this.startTicket(trackId, stats);
    }
    try {
      const { RacingSession } = await import('../core/RacingSession');
      if (token !== this.loadToken) return;
      const session = await RacingSession.create(this.container, {
        trackId,
        carId: s.carId,
        tier: s.tier,
        assist: findTier(s.tier).assistOptional ? DIAMOND_ASSISTS.find((a) => a.id === s.diamondAssist)?.assist : undefined,
        stats,
        livery: s.drawn?.livery ?? null,
        ai,
        laps,
        quality: s.quality,
        onExit: () => this.onSessionExit(session),
        onFinish: (r) => this.onSessionFinish(session, r),
      });
      if (token !== this.loadToken) { session.dispose(); return; }
      session.root.classList.add('in-center');
      this.session = session;
      await session.prepare();
      await ticket; // 출발 티켓이 경기 시계보다 먼저 (서버: 경기 시간 ≤ 티켓 뒤 지난 시간)
      if (token !== this.loadToken) return;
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
  private async startTicket(mapId: string, stats: Stats): Promise<void> {
    const s = this.selection;
    this.finished = false;
    if (s.mode !== 'race' || !this.member()) return;
    if (s.map === 'random') {
      try {
        if (!(await loadSeedPool(s.tier)).seeds.some((x) => x.seed === s.seed)) return; // 풀 밖 시드: 연습 · 친선만
      } catch {
        return;
      }
    }
    const rec: RaceRecord = (this.record = { raceId: randomId(), state: 'starting' });
    try {
      await racingLeagueApi.start({ raceId: rec.raceId, tier: s.tier, carId: s.carId, carKey: carKeyOf(s.drawn), stats, mapId, laps: s.laps, aiCount: s.ai });
      rec.state = 'ready';
    } catch (e) {
      rec.state = 'off';
      rec.message = errorMessage(e);
    }
  }

  /** 랭크전 티켓: 내 랭크 티어로, 맵 · 랩 · AI 는 서버가. */
  private async startRankedTicket(stats: Stats): Promise<{ mapId: string; laps: number; aiCount: number }> {
    const s = this.selection;
    this.finished = false;
    const rec: RaceRecord = (this.record = { raceId: randomId(), state: 'starting' });
    const res = (await racingLeagueApi.start({ mode: 'ranked', raceId: rec.raceId, tier: s.tier, carId: s.carId, carKey: carKeyOf(s.drawn), stats })) as
      { mapId: string; laps: number; aiCount: number };
    rec.state = 'ready';
    return res;
  }

  /** 랭크전은 내 랭크 티어 차로. */
  private fitRankedTier(): void {
    const s = this.selection;
    const tier = this.profile?.tier;
    if (!tier || s.tier === tier) return;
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
      if (res?.rank) void this.loadProfile();
      refresh();
    }, (e: unknown) => {
      rec.state = 'error';
      rec.message = errorMessage(e);
      refresh();
    });
  }

  private recordLine(): string {
    const rec = this.record;
    if (!rec) return this.selection.mode === 'race' && !this.member() ? '<p class="rc-note">로그인하면 기록이 저장돼요.</p>' : '';
    if (rec.state === 'saving' || rec.state === 'ready' || rec.state === 'starting') return '<p class="rc-note rc-record">기록 저장 중…</p>';
    if (rec.state === 'saved') {
      const best = rec.response?.records;
      const tags = [best?.newBestFinish ? '🏆 최고 기록' : '', best?.newBestLap ? '⏱️ 최고 랩' : ''].filter(Boolean).join(' · ');
      return `<p class="rc-note rc-record">✅ 기록 저장됨${tags ? ` — ${tags}` : ''}</p>`;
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
      <span>${p.series ? seriesText(p.series) : p.rank ? `티어 ${p.rank}위` : '첫 랭크전을 달려 보세요'} · 시즌 ${p.season}</span></div>`;
  }

  private rankedResultBody(): string {
    const rec = this.record;
    const res = rec?.state === 'saved' ? rec.response : undefined;
    if (!res) {
      const pending = rec && (rec.state === 'saving' || rec.state === 'ready' || rec.state === 'starting');
      return `<p class="rc-lead">${pending ? '서버가 순위를 계산하는 중…' : `랭크전 기록을 내지 못했어요${rec?.message ? `: ${esc(rec.message)}` : ''}`}</p>
        <div class="rc-actions"><button type="button" class="rc-secondary" data-act="home">홈으로</button></div>`;
    }
    const c = res.rank!;
    const fmt = (t: number | null) => (t === null ? '미완주' : formatTime(t));
    const rows = (res.standings ?? []).map((x, i) => `<li class="${x.me ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.name)}<span>${fmt(x.time)}</span></li>`).join('');
    const sign = c.delta > 0 ? `+${c.delta}` : String(c.delta);
    const tierText = c.tier !== c.tierBefore ? `${findTier(c.tierBefore).name} → ${findTier(c.tier).name}` : findTier(c.tier).name;
    const dnf = res.standings?.find((x) => x.me)?.time == null;
    return `<p class="rc-place">${res.finishRank}위${dnf ? ' (미완주)' : ''}</p>
      <p class="rc-lead">${tierText} ${c.rpBefore} → <strong>${c.rp} RP</strong>${c.delta && !c.event?.startsWith('relegation_started') ? ` (${sign})` : ''}</p>
      ${c.event ? `<p class="rc-note rc-record">${EVENT_TEXT[c.event] ?? c.event}${c.series ? ` · ${seriesText(c.series)}` : ''}</p>` : c.series ? `<p class="rc-note">${seriesText(c.series)}</p>` : ''}
      <ol class="rc-standings">${rows}</ol>
      <p class="rc-note">순위는 서버 AI 기록과 내 완주 시간으로 정해요 (화면 속 AI 와 조금 다를 수 있어요).</p>
      <div class="rc-actions"><button type="button" class="rc-start" data-act="again">다음 랭크전</button><button type="button" class="rc-secondary" data-act="home">홈으로</button></div>`;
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
  return drawn ? `drawn:${drawn.id}` : 'default';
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

function card(act: string, title: string, sub: string, cls = ''): string {
  const disabled = cls === 'disabled' ? ' disabled aria-disabled="true"' : '';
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
