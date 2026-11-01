// 운영 상태 한 화면 (9번 2-e) 표시 함수. 등급(ok · warn · critical)은 서버가 정하고, 화면은 색 · 단위만 바꾼다.

export const OVERVIEW_REFRESH_MS = 10_000;

const LEVEL_CLASS = { ok: 'ops-ok', warn: 'ops-warn', critical: 'ops-critical', info: 'ops-info' };
const LEVEL_LABEL = { ok: '정상', warn: '경고', critical: '위험', info: '알림' };

/** 서버 등급 → CSS 클래스 (모르는 값 · 없음은 회색) */
export function levelClass(level) {
  return LEVEL_CLASS[level] || 'ops-unknown';
}

export function levelLabel(level) {
  return LEVEL_LABEL[level] || '알 수 없음';
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** 0~1 비율 → "12.3%" */
export function percent(ratio) {
  return isNum(ratio) ? `${Math.round(ratio * 1000) / 10}%` : '-';
}

/** 바이트 → "512MB" · "1.5GB" */
export function bytes(n) {
  if (!isNum(n)) return '-';
  if (n >= 1024 ** 3) return `${Math.round((n / 1024 ** 3) * 10) / 10}GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)}MB`;
  if (n >= 1024) return `${Math.round(n / 1024)}KB`;
  return `${Math.round(n)}B`;
}

/** 초 → "45초" · "12분" · "3시간 5분" · "2일 4시간" */
export function duration(seconds) {
  if (!isNum(seconds)) return '-';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}초`;
  if (s < 3600) return `${Math.floor(s / 60)}분`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
  return `${Math.floor(s / 86400)}일 ${Math.floor((s % 86400) / 3600)}시간`;
}

/** 밀리초 → "12ms" · "1.2초" */
export function millis(ms) {
  if (!isNum(ms)) return '-';
  return ms >= 1000 ? `${Math.round(ms / 100) / 10}초` : `${Math.round(ms * 10) / 10}ms`;
}

export function count(n) {
  return isNum(n) ? Math.round(n).toLocaleString('ko-KR') : '-';
}

const maxOf = (a, b) => (isNum(a) && isNum(b) ? Math.max(a, b) : isNum(a) ? a : isNum(b) ? b : null);

/** 서버 한도 (사용/한도) 한 줄 */
function capacityText(capacity) {
  const entries = Object.entries(capacity || {});
  if (!entries.length) return '-';
  return entries.map(([server, s]) => `${server} ${count(s?.used)}/${count(s?.budget)}`).join(' · ');
}

/**
 * 노드 하나의 카드 줄 (노드 × 칸). level 은 서버 levels 그대로 (없으면 null = 판단 안 함).
 * 지표가 없는 칸(null)은 "-".
 */
export function nodeCards(node) {
  const m = node?.metrics || {};
  const lv = node?.levels || {};
  return [
    { key: 'cpu', label: 'CPU', text: percent(maxOf(m.cpuProcess, m.cpuSystem)), sub: `프로세스 ${percent(m.cpuProcess)}`, level: lv.cpu ?? null },
    { key: 'heap', label: '힙 메모리', text: percent(m.heapRatio), sub: `${bytes(m.heapUsed)} / ${bytes(m.heapMax)}`, level: lv.heap ?? null },
    { key: 'uptime', label: '켜진 시간', text: duration(m.uptimeSeconds), sub: '', level: null },
    { key: 'ws', label: 'WebSocket', text: count(m.wsConnections), sub: `서버 끊음 ${count(m.wsServerClosed)} · 보내기 실패 ${count(m.wsSendFailed)}`, level: null },
    { key: 'tick', label: 'tick p99', text: millis(maxOf(m.tickLagP99Ms, m.tickTimeP99Ms)), sub: `지연 ${millis(m.tickLagP99Ms)} · 처리 ${millis(m.tickTimeP99Ms)}`, level: lv.tick ?? null },
    { key: 'tickDbAccess', label: 'tick 안 DB', text: count(m.tickDbAccess), sub: `방 tick 오류 ${count(m.roomTickErrors)}`, level: lv.tickDbAccess ?? null },
    { key: 'db', label: 'DB 풀', text: `${count(m.dbActive)} / ${count(m.dbMax)}`, sub: `쉼 ${count(m.dbIdle)} · 대기 ${count(m.dbPending)}`, level: lv.db ?? null },
    { key: 'rooms', label: '게임 방', text: count(m.rooms), sub: `방 인원 ${count(m.roomPlayers)}`, level: null },
    { key: 'capacity', label: '서버 한도', text: capacityText(node?.capacity), sub: 'KB/s 사용/한도', level: lv.capacity ?? null },
    { key: 'worker', label: 'AI Worker', text: count(m.workerAlive), sub: `대기 ${count(m.queueDepth)} · 실행 ${count(m.jobsRunning)} · 밀림 ${count(m.jobsStale)}`, level: lv.worker ?? null },
    { key: 'queue', label: '대기열 가장 오래', text: duration(m.queueOldestSeconds), sub: '', level: lv.queue ?? null },
    { key: 'island', label: '섬 인원', text: count(m.islandOnline), sub: isNum(m.islandMax) ? `최대 ${count(m.islandMax)}` : '', level: null },
  ];
}

/** 노드 이름: 자기 노드는 "이 서버" + 색 · 역할 */
export function nodeTitle(node) {
  const base = node?.url === 'self' ? '이 서버' : node?.url || '?';
  const extra = [node?.roles, node?.color].filter(Boolean).join(' · ');
  return extra ? `${base} (${extra})` : base;
}

/** 경고 목록: 위험 먼저, info 는 맨 아래 */
export function sortedWarnings(warnings) {
  const rank = { critical: 0, warn: 1, info: 2 };
  return [...(warnings || [])].sort((a, b) => (rank[a?.level] ?? 3) - (rank[b?.level] ?? 3));
}

/** 탭이 보일 때만 다시 부른다 */
export function shouldRefresh(doc = globalThis.document) {
  return !doc || doc.visibilityState !== 'hidden';
}
