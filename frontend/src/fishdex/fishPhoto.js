// 도감 그림 — 손으로 칠한 옆모습 (frontend/public/fish/<어종 code>.webp, 83종 모두 있음).
//  낚은 물고기의 옆모습에만 쓴다. 앞모습 · 못 낚은 실루엣은 지금처럼 fishArt.js 의 코드 그림.
//  어종 code 가 없거나 그림을 못 불러오면 fishArt.js 그림으로 돌아간다.

const CODE = /^[A-Z][A-Z0-9_]{1,31}$/;

/** 어종 code → 그림 주소 (code 가 이상하면 null) */
export function fishPhotoUrl(code) {
  if (!CODE.test(code || '')) return null;
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  return `${base}fish/${code}.webp`;
}
