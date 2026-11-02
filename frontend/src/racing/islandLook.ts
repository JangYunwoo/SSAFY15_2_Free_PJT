/**
 * 동글서울 그림체 레이스 (도로 · 펜스 · 광고판 · 게이트 · 관중 · 건물 · 나무 · HUD 를 섬 모양으로).
 * Z 카트로 달릴 때만 켬 (맵과 상관없이). 투어링 · GT3 · F1 은 원래 차 모델(GLB) · 원래 서킷 그림체.
 * 개발용: 주소에 `&island=0` 이면 카트도 끔 (예전 그림체와 비교할 때).
 *
 * `islandLook.on` 은 RacingSession 이 레이스를 만들 때 정하고 닫을 때 끈다 — 서킷 조각 · HUD 가 읽는다.
 * (한 번에 레이스 하나만 있어서 모듈 상태 하나로 충분)
 */
export function islandLookFor(body: string): boolean {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('island') : null;
  return body === 'kart' && q !== '0';
}

import { ISLAND_THEMES, type IslandTheme } from './world/islandTheme';

/** on: 섬 그림체인지 · theme: 이 맵의 동글서울 장소 테마 (world/islandTheme). */
export const islandLook: { on: boolean; theme: IslandTheme } = { on: false, theme: ISLAND_THEMES.street };
