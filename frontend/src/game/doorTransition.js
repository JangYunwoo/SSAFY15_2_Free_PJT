// 건물 출입 원형 전환의 가운데 글자 (engine.transition iris): "○○에 들어가는 중…" · "○○(으)로 가는 중…"
//  순수 계산 (tests/loadingSproutDoor.test.js)

// "로 / 으로": 마지막 글자 받침이 없거나 ㄹ 이면 '로', 그 밖의 받침이면 '으로' (한글이 아니면 '로')
export function roParticle(word) {
  const ch = String(word ?? '').trim().slice(-1);
  const code = ch.charCodeAt(0) - 0xAC00;
  if (!(code >= 0 && code < 11172)) return '로';
  const jong = code % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
}

// t: i18n.t · 들어갈 때 = 건물 이름 · 나올 때 = 돌아가는 섬 이름
export const enteringText = (t, place) => (place ? t('doorEntering', { place }) : '');
export const headingText = (t, place) => (place ? t('doorHeading', { place, ro: roParticle(place) }) : '');

// 나와서 서는 자리가 어느 섬인지 (contains: { farm(x, z), gangwon(x, z) })
export function islandNameAt(x, z, contains) {
  if (contains.farm?.(x, z)) return '농장섬';
  if (contains.gangwon?.(x, z)) return '강원 아일랜드';
  return '동글서울';
}

// 원이 화면을 다 덮는 반지름: 가운데 (x, y) 에서 가장 먼 모서리까지
export const irisCoverRadius = (x, y, w, h) => Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
