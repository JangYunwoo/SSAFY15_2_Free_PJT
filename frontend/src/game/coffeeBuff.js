// ============================================================
//  남산 숲속 카페 커피 (namsanCafe.js 주문 창구 · 서버 CafeService)
//  사서 바로 마심 → COFFEE_MS 동안 바깥 걷기 · 달리기 COFFEE_SPEED 배 (engine.updateWorld)
//  각성 중에 또 마시면 남은 시간에 더함 · 새로고침하면 사라짐 (저장하지 않음)
// ============================================================
export const COFFEE_MENU = 'americano'; // 서버 CafeService.MENU 와 같은 코드
export const COFFEE_PRICE = 45;         // 서버 CafeService.MENU 값과 같게 (화면 안내용 · 회원은 서버가 정한 값으로 빠짐)
export const COFFEE_MS = 60_000;
export const COFFEE_SPEED = 2;

// 마신 뒤 각성이 끝나는 때 (performance.now 기준)
export const drinkCoffee = (until, now) => Math.max(now, until) + COFFEE_MS;
// 지금 걷기 배율
export const coffeeSpeed = (until, now) => (now < until ? COFFEE_SPEED : 1);
// 남은 초 (올림 · 끝났으면 0)
export const coffeeSecondsLeft = (until, now) => Math.max(0, Math.ceil((until - now) / 1000));
// 배지 글자 1:05 · 0:42
export const coffeeClock = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
