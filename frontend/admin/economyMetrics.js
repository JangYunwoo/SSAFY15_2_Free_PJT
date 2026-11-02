// ============================================================
//  관리자 경제 지표 (13번 8장) 화면 없는 도움 함수 — node --test 로 확인
//  서버가 값을 검사하지만(400) 화면도 같은 범위만 보낸다.
// ============================================================

export const ECONOMY_TABS = [
  ['income', '수입 밸런스'],
  ['flows', '경제 흐름'],
  ['distribution', '분포'],
  ['purchase', '구매 시간'],
  ['anomalies', '이상 거래'],
];

export const DAY_CHOICES = [1, 7, 14, 30, 90];

const GROUP_LABEL = { PLAY: '생성 · 소각', TRANSFER: '플레이어 간 이동', CASINO: '카지노 (수입 아님)', LOAN: '대출' };
const VERDICT = {
  OK: ['목표 안', 'ops-ok'],
  FAST: ['빠름', 'ops-warn'],
  SLOW: ['느림', 'ops-warn'],
  NO_DATA: ['데이터 없음', ''],
};

/** 서버와 같은 범위 (1~90일) 로 자른 정수 */
export function clampDays(v, fallback = 14) {
  const n = Number(v);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(90, Math.max(1, n));
}

export const groupLabel = (g) => GROUP_LABEL[g] || g;

/** 구매 시간 판정 → [글, 색 클래스] */
export const verdictLabel = (v) => VERDICT[v] || [v || '-', ''];

/** 생성/소각 7일 비율 → 경고 단계 (1.5 넘으면 인플레이션 경고, 1.2 넘으면 주의) */
export function ratioLevel(ratio) {
  if (ratio == null) return '';
  if (ratio > 1.5) return 'ops-critical';
  if (ratio > 1.2) return 'ops-warn';
  return 'ops-ok';
}

/** 0~1 몫 → "12.3%" */
export const pct = (v) => (v == null ? '-' : `${(Number(v) * 100).toFixed(1)}%`);

/** 냥 */
export const nyang = (v) => (v == null ? '-' : `${Math.round(Number(v)).toLocaleString('ko-KR')}냥`);

/** 근거 JSON 한 줄 요약 */
export function evidenceText(rule, e) {
  if (!e) return '';
  switch (rule) {
    case 'HOURLY_EXCESS': return `${e.content} 1시간 ${nyang(e.p99 * e.multiplier)} 넘음 (p99 ${nyang(e.p99)}, 표본 ${e.samples})`;
    case 'CAP_FAST_GAME':
    case 'CAP_FAST_FISH': return `한도 ${nyang(e.cap)} 를 ${e.minutes}분 만에 (기준 ${e.windowMinutes}분)`;
    case 'FUNNEL_PAIR': return `${e.kind} ${e.trades}회 · 평균 ${nyang(e.avgPrice)} (시세 ${nyang(e.medianPrice)}) · 산 사람 ${String(e.buyer).slice(0, 8)}`;
    case 'FUNNEL_NEW_ACCOUNT': return `새 계정이 7일 ${nyang(e.received)} 받음`;
    case 'LEDGER_MISMATCH': return `잔액 − 원장 = ${nyang(e.gap)}`;
    case 'DIRECT_WRITE': return `차이 ${nyang(e.previousGap)} → ${nyang(e.gap)} (${e.previousDay} 뒤)`;
    case 'CASINO_PROFIT': return `하루 순이익 ${nyang(e.dayNet)}`;
    case 'CASINO_RTP': return `7일 RTP ${e.rtp} (건 돈 ${nyang(e.stake7d)})`;
    default: return JSON.stringify(e);
  }
}
