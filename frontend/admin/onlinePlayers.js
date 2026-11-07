// 관리자 [접속 중] 화면 글자 · 거르기. 구분(kind)은 서버가 에이전트 원장으로 정해 보낸 값만 쓴다

export const KIND_LABEL = { human: '사용자', agent: 'AI 에이전트', guest: '손님' };
export const STATE_LABEL = { active: '🟢 활동 중', away: '💤 자리 비움', reconnecting: '다시 연결 중' };
const ACTIVITY_LABEL = {
  fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', sell: '물고기 팔기', casino: '카지노',
  together: '같이 놀기', story: '스토리', chat: '대화', home: '집에 가기', walk: '산책', idle: '쉬는 중',
};

/** 예전 서버(구분 없음)와도 맞게: kind 가 없으면 회원이면 사용자, 아니면 손님 */
export function kindOf(p) {
  if (p?.kind === 'agent' || p?.kind === 'human' || p?.kind === 'guest') return p.kind;
  return p?.member ? 'human' : 'guest';
}

export function stateOf(p) {
  if (p?.state && STATE_LABEL[p.state]) return p.state;
  return p?.reconnecting ? 'reconnecting' : p?.away ? 'away' : 'active';
}

export const stateLabel = (p) => STATE_LABEL[stateOf(p)];
export const activityLabel = (a) => (a ? ACTIVITY_LABEL[a] || a : '');

/** 요약 숫자. 서버 값이 없으면 목록으로 센다 */
export function onlineSummary(data) {
  const players = data?.players || [];
  const count = (k) => players.filter((p) => kindOf(p) === k).length;
  const agents = data?.agents ?? count('agent');
  const guests = data?.guests ?? count('guest');
  const members = data?.members ?? count('human');
  return {
    total: data?.count ?? players.length,
    connections: data?.connections ?? players.length,
    max: data?.max ?? 0,
    humans: data?.humans ?? members + guests,
    members,
    guests,
    agents,
  };
}

/** 거르기: all · human(사용자+손님) · agent */
export function filterOnline(players, view) {
  const list = players || [];
  if (view === 'agent') return list.filter((p) => kindOf(p) === 'agent');
  if (view === 'human') return list.filter((p) => kindOf(p) !== 'agent');
  return list;
}
