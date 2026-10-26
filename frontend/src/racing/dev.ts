import { RacingSession } from './core/RacingSession';
import type { TierId } from './tiers';

/**
 * 개발용 진입 `?racing=monza` — 섬을 띄우지 않고 레이싱 화면만 (main.jsx 가 lazy import).
 *   ?racing=monza&ai=5&laps=3&car=f1-ferrari&tier=silver|gold|platinum|diamond&quality=low|mid|high&touch=1&name=닉네임
 *   (car: kart-red · gt4-strada-red · gt3-boxer-white · f1-ferrari ..., tier 없으면 차체로)
 *   맵: F1 서킷 id · 서울 코스 `seoul-namsan` 등 (shared/racing-tracks/maps.json) · `random-<tier>-<seed>` · `daily-<tier>-<날짜>`
 * 나가기(Esc · 일시정지 메뉴)는 세션을 정리하고 "다시 달리기" 를 보여 준다 — 1단계(레이싱 센터)에서 섬 복귀로 바뀐다.
 */
export async function startDevRacing(container: HTMLElement, trackId: string): Promise<void> {
  const p = new URLSearchParams(window.location.search);
  const num = (key: string, fallback: number) => (p.has(key) && Number.isFinite(Number(p.get(key))) ? Number(p.get(key)) : fallback);
  const loading = document.createElement('div');
  loading.className = 'racing-root';
  loading.style.zIndex = '1001'; // 세션 화면이 준비되는 동안 위에
  loading.innerHTML = '<div class="racing-loading">레이싱 불러오는 중…</div>';
  container.append(loading);
  let session: RacingSession | null = null;
  const run = async () => {
    try {
      session = await RacingSession.create(container, {
        trackId,
        carId: p.get('car') ?? undefined,
        tier: (p.get('tier') ?? undefined) as TierId | undefined,
        ai: num('ai', 5),
        laps: num('laps', 3),
        items: p.get('items') === '1', // 실버 아케이드 아이템전 (7단계)
        itemSeed: num('seed', 1),
        playerName: p.get('name') ?? undefined, // 순위표 내 이름 (&name=닉네임 · 없으면 '나')
        onExit: () => {
          session?.dispose();
          session = null;
          showEnded(container, () => {
            loading.style.display = '';
            void run();
          });
        },
      });
      await session.prepare();
      session.start();
      loading.style.display = 'none';
      (window as unknown as { racing: RacingSession | null }).racing = session;
    } catch (err) {
      console.error(err);
      const box = loading.querySelector('.racing-loading')!;
      box.classList.add('error');
      box.textContent = `레이싱을 시작하지 못했어요: ${err instanceof Error ? err.message : String(err)}`;
    }
  };
  await run();
}

function showEnded(container: HTMLElement, again: () => void): void {
  const el = document.createElement('div');
  el.className = 'racing-root';
  el.innerHTML = '<div class="racing-loading"><button type="button" style="font: 700 18px system-ui; padding: 12px 22px; border-radius: 10px; border: 0; cursor: pointer">다시 달리기</button></div>';
  el.querySelector('button')!.addEventListener('click', () => {
    el.remove();
    again();
  });
  container.append(el);
}
