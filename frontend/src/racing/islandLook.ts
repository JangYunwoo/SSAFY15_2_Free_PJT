/**
 * 서울섬 그림체 레이스 (차 · 도로 · 펜스 · 광고판 · 게이트 · 관중 · 건물 · 나무 · HUD 를 섬 모양으로).
 * 먼저 맵 하나(용산 시가지 서킷 역방향 — GT4 · GT3 · F1 클래스판)에만 켜고, 확인되면 나머지 맵으로 넓힌다.
 * 개발용: 주소에 `&island=1` 이면 어느 맵이든 켬, `&island=0` 이면 끔.
 *
 * `islandLook.on` 은 RacingSession 이 레이스를 만들 때 정하고 닫을 때 끈다 — 차 모델 · 서킷 조각 · HUD 가 읽는다.
 * (한 번에 레이스 하나만 있어서 모듈 상태 하나로 충분)
 */
export const ISLAND_LOOK_TRACKS: ReadonlySet<string> = new Set([
  'seoul-isl-gt4-yongsan-rev',
  'seoul-isl-gt3-yongsan-rev',
  'seoul-isl-f1-yongsan-rev',
]);

export function islandLookFor(trackId: string | null | undefined): boolean {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('island') : null;
  if (q === '1') return true;
  if (q === '0') return false;
  return !!trackId && ISLAND_LOOK_TRACKS.has(trackId);
}

export const islandLook = { on: false };
