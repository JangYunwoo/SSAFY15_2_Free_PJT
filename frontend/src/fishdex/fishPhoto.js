// 도감 그림 (낚은 수산생물만, 못 낚은 것은 fishArt.js 실루엣)
//  옆모습: frontend/public/fish/<code>.webp — 기존 83종은 손으로 칠한 그림, 새 117종은 게임 3D 모델을 옆에서 찍은 그림
//  앞모습: frontend/public/fish/front/<code>.webp — 200종 모두 게임 3D 모델을 앞에서 비스듬히 찍은 입체 그림 (몸 옆 모양 · 두께가 보임)
//   그림은 scripts/render-fish-art.mjs 가 caughtFishMesh.js 로 찍는다 → 2D 그림과 낚아 올린 3D 생김새가 같다.
//  어종 code 가 없거나 그림을 못 불러오면 fishArt.js 코드 그림으로 돌아간다.

const OCTOPUS_ART = new Set(['GIANT_PACIFIC_OCTOPUS', 'COMMON_OCTOPUS', 'LONGARM_OCTOPUS', 'WEBFOOT_OCTOPUS']);
const CODE = /^[A-Z][A-Z0-9_]{1,31}$/;

/** 어종 code → 그림 주소 (code 가 이상하면 null). view = 'side' | 'front' */
export function fishPhotoUrl(code, view = 'side') {
  if (!CODE.test(code || '')) return null;
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const version = OCTOPUS_ART.has(code) ? 'arm-crown-2' : 'natural-1';
  return `${base}fish/${view === 'front' ? 'front/' : ''}${code}.webp?v=${version}`;
}
