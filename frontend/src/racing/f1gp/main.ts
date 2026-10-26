// F1 그랑프리 (레이싱 센터): F1 레포(github.com/jngbnss/f1) 를 그대로 옮긴 독립 페이지 f1/index.html.
// 센터가 전체 화면 iframe 으로 열고, 메뉴의 "← 레이싱 센터" · 메뉴에서 Esc 로 postMessage 를 보내 센터로 돌아간다.
// 원본 main.ts 에서 뺀 것: P2P 멀티(로비 · ?room) · 손 · 음성 조작 · 차 사진 촬영(?carshot) — 멀티는 섬 서버 방으로만.
import './style.css';
import './ui/responsive.css';
import { installDiagnostics } from './ui/Diagnostics';
import { music } from './audio/Music';
import { driveSettings } from './ui/DriveSettings';
import { mountVolumeControl } from './ui/VolumeControl';
import { readConfig, urlWith } from './config';
import { clearBenchResults } from './performance/Benchmark';
import { showMenu, type MenuSelection } from './ui/Menu';
import { CAR_LIST, resolveCarId } from './vehicle/catalog';
import { FEATURED_TRACKS, findTrack, TRACKS } from './world/tracks';
import { initStore, isMember } from './store';

/** 레이싱 센터로 (iframe 밖). 혼자 연 페이지면 섬 첫 화면으로. */
function exitToCenter(): void {
  if (window.parent !== window) window.parent.postMessage({ type: 'f1gp:exit' }, window.location.origin);
  else window.location.href = '../';
}

/** 메뉴 위 "← 레이싱 센터" 버튼 · Esc. 지우는 함수를 돌려준다. */
function mountExit(): () => void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'f1gp-exit';
  btn.textContent = '← 레이싱 센터';
  btn.addEventListener('click', exitToCenter);
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' && !e.repeat) exitToCenter();
  };
  window.addEventListener('keydown', onKey);
  document.body.append(btn);
  return () => {
    btn.remove();
    window.removeEventListener('keydown', onKey);
  };
}

/**
 * After a new deploy, a page loaded earlier still asks for the old hashed
 * chunks, which no longer exist ("Failed to fetch dynamically imported
 * module"). Reload once to pick up the new build instead of failing.
 */
const RELOAD_KEY = 'f1:chunk-reload';
function reloadForNewBuild(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_KEY)) return false;
    sessionStorage.setItem(RELOAD_KEY, '1');
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
window.addEventListener('vite:preloadError', (e) => {
  if (reloadForNewBuild()) e.preventDefault();
});
window.addEventListener('load', () => setTimeout(() => {
  try {
    sessionStorage.removeItem(RELOAD_KEY);
  } catch {
    /* ignore */
  }
}, 15000));

async function main(): Promise<void> {
  installDiagnostics();
  // Background music (menu included) if public/audio/bgm has a playlist; silent otherwise.
  void music.start();
  const container = document.getElementById('app');
  const loading = document.getElementById('loading');
  if (!container) throw new Error('#app container missing');

  try {
    // 회원 시즌 · 최고 랩 (서버). 메뉴의 '시즌 이어하기' 가 이걸 본다.
    await initStore();
    const config = readConfig();
    // The 3D engine, physics WASM and car models download while the menu is open.
    const engine = Promise.all([import('./core/Game'), import('./vehicle/cars')]);
    let carId = resolveCarId(config.car);
    let trackId = findTrack(config.track ?? FEATURED_TRACKS[0].id).id;

    if (config.bench > 0) {
      if (config.benchFirst) clearBenchResults();
      // ?bench without a track: run every circuit in turn.
      if (!config.track) [trackId, ...config.benchQueue] = TRACKS.map((t) => t.id);
    }

    let sel: MenuSelection | null = null;
    if (config.showMenu) {
      loading?.classList.add('hidden');
      if (!FEATURED_TRACKS.some((t) => t.id === trackId)) trackId = FEATURED_TRACKS[0].id;
      const unmountExit = mountExit();
      // 친구와 레이스(P2P)는 섬에서 뺐다 (버튼도 숨김): 혹시 눌려도 메뉴로 다시
      do sel = await showMenu(CAR_LIST, FEATURED_TRACKS, { carId, trackId, ai: config.ai, laps: config.laps, quali: config.quali });
      while (sel.multiplayer);
      unmountExit();
    }
    // The graphics level and voice pack can change in the menu / lobby: re-read the
    // config (and re-apply the quality tier) before anything of the world is built.
    Object.assign(config, readConfig());
    if (sel) {
      ({ carId, trackId } = sel);
      // Podium preview: two rivals are enough for the steps (loads faster).
      config.ai = sel.podium ? 2 : sel.ai;
      config.laps = sel.laps;
      config.quali = sel.quali && sel.ai > 0;
      config.grid = 0;
      // Season: the saved (or a new) season decides the team, driver, circuit and distance.
      let seasonDriver: string | null = null;
      if (sel.podium) config.season = false;
      else if (sel.season) {
        const { CALENDAR, loadSeason, newSeason } = await import('./race/Season');
        const { readDriverIndex } = await import('./race/Drivers');
        const old = sel.season === 'continue' ? loadSeason() : null;
        const s = old && old.round < CALENDAR.length ? old : newSeason(sel.carId, readDriverIndex(), sel.laps, sel.quali);
        carId = s.carId;
        trackId = CALENDAR[s.round];
        config.ai = 19;
        config.laps = s.laps;
        config.quali = s.quali;
        config.season = true;
        seasonDriver = String(s.driver);
      } else config.season = false;
      // Shareable / reload-safe URL for this selection.
      history.replaceState(
        null,
        '',
        urlWith({
          car: carId,
          track: trackId,
          ai: String(sel.podium ? sel.ai : config.ai),
          laps: String(config.laps),
          quali: config.quali ? '1' : null,
          grid: null,
          season: config.season ? '1' : null,
          ...(seasonDriver ? { driver: seasonDriver } : {}),
          menu: null,
          podium: sel.podium ? 'only' : null,
        }),
      );
      loading?.classList.remove('hidden');
    }

    const trackEntry = findTrack(trackId);
    if (loading) loading.textContent = `Loading ${trackEntry.name}…`;
    const [layout, [{ Game }, { findCar }]] = await Promise.all([trackEntry.load(), engine]);
    const game = await Game.create(container, config, findCar(carId), layout, null);
    if (import.meta.env.DEV) (window as unknown as { __f1?: unknown }).__f1 = game; // 개발용: 스모크가 관중 · 피트 크루를 봄 (섬 __game 과 같음)
    if (loading) loading.textContent = `Preparing ${trackEntry.name}…`;
    await game.prepare();
    game.start();
    loading?.remove();
    setupDriving(game, config.touch, config.bench > 0);

    if (import.meta.env.DEV) {
      // Console handle for experiments: sim.perf.snapshot, sim.player, sim.resetPlayer() ...
      (window as unknown as { sim: typeof game }).sim = game;
    }
  } catch (err) {
    console.error(err);
    if (err instanceof Error && /dynamically imported module|Importing a module script failed/i.test(err.message) && reloadForNewBuild()) return;
    if (loading) {
      loading.classList.remove('hidden');
      loading.classList.add('error');
      loading.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
    }
    mountExit();
  }
}

/**
 * Driver aids and touch controls around the running game: brake assist from
 * the saved settings (B toggles it), on-screen controls on touch screens.
 */
async function setupDriving(game: import('./core/Game').Game, touch: boolean, autopilot: boolean): Promise<void> {
  driveSettings.watch((s) => {
    // The benchmark autopilot always drives with the assist (like every AI car); beginner too.
    game.player.physics.brakeAssist = s.brakeAssist || autopilot || game.difficulty.abs;
  });
  const toast = document.createElement('div');
  toast.className = 'toast';
  document.body.append(toast);
  let hide = 0;
  const show = (text: string) => {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(hide);
    hide = window.setTimeout(() => toast.classList.remove('show'), 1600);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyB' || e.repeat) return;
    const on = !driveSettings.get().brakeAssist;
    driveSettings.set({ brakeAssist: on });
    show(
      game.difficulty.abs
        ? '초보 난이도: 브레이크 보조는 항상 켜짐'
        : on
          ? '브레이크 보조 켬 (잠김 없음)'
          : '브레이크 보조 끔 (세게 밟으면 바퀴 잠김)',
    );
  });
  if (!touch) {
    mountVolumeControl();
    return;
  }
  const { TouchControls } = await import('./ui/TouchControls');
  const controls = new TouchControls({
    setPaused: (p) => game.setPaused(p),
    playerLocked: () => game.player.physics.wheels.slice(0, 2).some((w) => w.locked),
  });
  game.input.add(controls.input);
}

void main();
