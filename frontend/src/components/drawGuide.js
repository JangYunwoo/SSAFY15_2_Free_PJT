// ============================================================
//  그리기 판 권장 영역 가이드
//  - 판 가운데 가로로 긴 점선 박스: 차를 이만큼 크게 그리면 AI 가 모양을 잘 잡음
//  - 2D 그림이 판을 얼마나 채우는지만 본다. 만들어질 3D 차의 폭·크기를 약속하지 않음
//    (보이지 않는 깊이는 AI 가 추정하므로 옆모습을 크게 그려도 폭은 얇게 나올 수 있음)
//  - 앞은 왼쪽: Worker 가 그림을 Hunyuan 의 "left" 시점으로 넣어서 그림 왼쪽이 게임의 앞(+Z)이 된다.
//    반대로 그려도 Worker 가 앞뒤를 판별해 돌리지만, 판에서 먼저 알려 주면 그럴 일이 줄어든다
//  - DOM 없이 돌아서 node --test 로 바로 검사할 수 있다
// ============================================================

export const GUIDE_TEXT = '앞이 왼쪽을 보게, 점선 영역을 채우도록 옆모습을 크게 그려 주세요.';
// 앞모습(2판): 정면 그림을 부풀려 3D 로. 얼굴이 달리는 쪽을 본다 (docs/designs/drawn-vehicle-front-view.md)
export const FRONT_GUIDE_TEXT = '정면에서 본 모습을 점선 영역 가운데에 크게 그려 주세요. 얼굴이 달리는 쪽을 봐요.';
export const VIEW_LABEL = { front: '😀 앞모습', side: '➡️ 옆모습', both: '🔄 앞+옆' };
export const SLOT_LABEL = { front: '앞모습 판', side: '옆모습 판' };   // 앞+옆: 지금 그리는 판
export const FRONT_LABEL = '◀ 앞';
export const BACK_LABEL = '뒤 ▶';
// 그릴 대상 (1101 #18): 먼저 고르고 판 위 실루엣 · 안내 · 고를 수 있는 보는 방향이 대상에 따라 바뀐다
//  자동차·탈것 모두 앞 · 옆 · 앞+옆. AI 자동차 생성은 옆 한 장 또는 앞+옆 두 장.
export const TARGETS = ['car', 'ride'];
export const TARGET_LABEL = { car: '🚗 자동차', ride: '🐴 탈것' };
export const TARGET_HINT = { car: '자동차의 앞모습 · 옆모습을 그려요. 앞+옆을 고르면 두 그림을 합쳐요.', ride: '말 · 동물 · 캐릭터처럼 올라타는 탈것을 그려요.' };
export const TARGET_VIEWS = { car: ['side', 'front', 'both'], ride: ['front', 'side', 'both'] };
export const RIDE_GUIDE_TEXT = '머리가 왼쪽을 보게, 점선 영역을 채우도록 옆모습을 크게 그려 주세요.';
export const normalizeTarget = (t) => (TARGETS.includes(t) ? t : 'car');
/** 대상에 맞는 보는 방향: 고를 수 없는 방향이면 그 대상의 첫 방향 */
export const viewFor = (target, view) => (TARGET_VIEWS[normalizeTarget(target)].includes(view) ? view : TARGET_VIEWS[normalizeTarget(target)][0]);
/** 판 위 안내 글: 대상 · 보는 방향마다 */
export function guideText(target, view) {
  if (view === 'front') return FRONT_GUIDE_TEXT;
  return normalizeTarget(target) === 'ride' ? RIDE_GUIDE_TEXT : GUIDE_TEXT;
}
// 처음 그리기 탭을 열 때 한 번만 보여 주는 짧은 안내 (3줄)
export const DRAW_COACH = [
  '① 위에서 그릴 대상(🚗 자동차 · 🐴 탈것)을 골라요.',
  '② 점선 상자를 꽉 채우게 크게 그려요. 왼쪽이 앞이에요.',
  '③ "만들기"를 누르면 3D 로 만들어져요. 내 차에서 타요.',
];

export const SMALL_TEXT = '그림이 너무 작아요. 자동차를 점선 영역에 맞춰 더 크게 그려 주세요.';

const GUIDE_W = 0.8, GUIDE_H = 0.55;     // 판 대비 가이드 크기
const MIN_W = 0.65, MIN_H = 0.45;        // 가이드 대비 이보다 작으면 경고

const FRONT_GUIDE = 0.75;                // 앞모습: 판 높이 대비 정사각 가이드

// 판 가운데 놓인 권장 영역 (판 픽셀 좌표). 앞모습은 가운데 정사각
export function guideRect(width, height, view = 'side') {
  const w = view === 'front' ? height * FRONT_GUIDE : width * GUIDE_W, h = view === 'front' ? w : height * GUIDE_H;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

// 흰 바탕이 아닌 픽셀만 감싸는 상자. 지우개는 흰색으로 덮으므로 지운 자리는 빠진다
// 가장자리 안티앨리어싱으로 아주 옅게 물든 픽셀은 잉크로 치지 않음
export function inkBounds(data, width, height, threshold = 245) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) continue;   // 투명은 흰 바탕과 같음
      if (data[i] >= threshold && data[i + 1] >= threshold && data[i + 2] >= threshold) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

// 너비가 권장 영역의 65% 미만이거나 높이가 45% 미만이면 너무 작다
export function isTooSmall(bounds, guide) {
  if (!bounds) return true;
  return bounds.w < guide.w * MIN_W || bounds.h < guide.h * MIN_H;
}
