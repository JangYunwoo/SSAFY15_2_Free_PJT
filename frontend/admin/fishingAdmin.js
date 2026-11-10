// 관리자 낚시 · 도감 (FishingAdmin.jsx) — 화면 없는 도움 함수 (node --test 로 확인)
//  call 은 src/api/v1.js 의 call(method, path, body, key)

export const GRADES = ['S+', 'S', 'A', 'B', 'C'];
export const ACCESSES = [['SHORE', '물가'], ['COASTAL_BOAT', '연안 배'], ['OFFSHORE_BOAT', '먼바다 배']];
export const FLAG_LABEL = { FISHING_V2: '낚시 v2 (35종 확률표)', FISH_COLLECTION: '물고기 도감', BOAT_FISHING: '배낚시' };

/** 등급 확률 합 (소수 셋째 자리까지) */
export function mixSum(percents) {
  return Math.round(GRADES.reduce((s, g) => s + (Number(percents?.[g]) || 0), 0) * 1000) / 1000;
}

/** 저장 가능한 확률표인지: 5등급 모두 0~100 숫자, 합 100 (±0.001) */
export function mixValid(percents) {
  if (!percents) return false;
  for (const g of GRADES) {
    const v = Number(percents[g]);
    if (percents[g] === '' || percents[g] == null || !Number.isFinite(v) || v < 0 || v > 100) return false;
  }
  return Math.abs(mixSum(percents) - 100) <= 0.001;
}

export const PACE_KIND_LABEL = { WARN: '경고', COOLDOWN: '쉬어가기' };

/** 24시간 경고 · 쉬어가기 횟수 한 줄 (예: "경고 3회 (2명) · 쉬어가기 1회 (1명)") */
export function paceSummary(last24h) {
  const rows = (last24h || []).filter((r) => PACE_KIND_LABEL[r.kind]);
  if (!rows.length) return '최근 24시간 기록 없음';
  return rows.map((r) => `${PACE_KIND_LABEL[r.kind]} ${r.count}회 (${r.players}명)`).join(' · ');
}

export function fishingAdminApi(call, newKey) {
  return {
    overview: () => call('GET', '/admin/fishing'),
    // 낚시 매크로 방어 관측 (읽기 전용): { settings, active, events, last24h, blockedCastsSinceStart }
    pace: (limit = 100) => call('GET', `/admin/fishing/pace?limit=${encodeURIComponent(limit)}`),
    // 쉬어가기 해제 (오탐 구제): 바로 다시 던지기 · 24시간 반복 횟수 · 경고 초기화 → { changed }
    releasePace: (playerId, reason) => call('POST', `/admin/fishing/pace/${encodeURIComponent(playerId)}/release`, { reason }, newKey()),
    updateSpecies: (code, body) => call('PUT', `/admin/fishing/species/${encodeURIComponent(code)}`, body, newKey()),
    updateMix: (access, percents, reason) => call('PUT', '/admin/fishing/grade-mix',
      { access, percents: Object.fromEntries(GRADES.map((g) => [g, Number(percents[g])])), reason }, newKey()),
    setFlag: (code, enabled, reason) => call('PUT', `/admin/fishing/flags/${encodeURIComponent(code)}`, { enabled, reason }, newKey()),
    forceRegister: (playerId, code, reason) => call('POST', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection/${encodeURIComponent(code)}`, { reason }, newKey()),
    // 도감 모두 켜기: 아무 계정, 아직 없는 공개 어종을 보상 없이 → { added, changed }
    unlockAll: (playerId, reason) => call('POST', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection/unlock-all`, { reason }, newKey()),
    // 유저 상세 창 스위치: 모두 켜기로 넣은 칸이 있는지 → { enabled, unlocked } · 끄기는 그 칸만 지움 → { removed, changed }
    unlockAllState: (playerId) => call('GET', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection/unlock-all`),
    lockAll: (playerId, reason) => call('DELETE', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection/unlock-all?reason=${encodeURIComponent(reason)}`, null, newKey()),
    // 플레이어 찾기 (닉네임 · id) — 플레이어 탭과 같은 /admin/players
    findPlayers: (q) => call('GET', `/admin/players?${new URLSearchParams({ q: q.trim() })}`).then((r) => r.players || []),
    // 계정 도감 보기 (읽기 전용 · 감사 기록 없음) — 플레이어 도감과 같은 모양 + speciesName · player
    viewCollection: (playerId) => call('GET', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection`),
    resetCollection: (playerId, reason) => call('DELETE', `/admin/fishing/players/${encodeURIComponent(playerId)}/collection?reason=${encodeURIComponent(reason)}`, null, newKey()),
  };
}

/** 계정 도감 보기 표 줄: 순위순, 안 잡은 어종도 이름(speciesName) 표시 */
export function dexRows(view) {
  return [...(view?.species || [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((s) => ({
    code: s.code,
    rank: s.rank,
    grade: s.grade,
    name: s.name || s.speciesName || s.code,
    obtained: !!s.obtained,
    count: s.obtained ? s.count ?? 0 : 0,
    bestCm: s.obtained ? s.bestCm ?? null : null,
    bestSizeClass: s.obtained ? s.bestSizeClass ?? null : null,
    firstCaughtAt: s.obtained ? s.firstCaughtAt ?? null : null,
    zones: s.zones || [],
    species: s,
  }));
}
