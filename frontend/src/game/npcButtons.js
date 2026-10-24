// ============================================================
//  🔘 LLM NPC 대화창 버튼 줄 (설계 npc-life-companion 10-1 · 14-2 9단계 "거절을 이해할 수 있게")
//  - 늘 있는 버튼 4개는 자리가 바뀌지 않는다: GPU 가 쉬어도(쉬는 모드) 숨기지 않고 회색 + 주민다운 이유 한 줄
//  - 대화창을 열 때 서버가 버튼마다 { ok | soon(until) | no(까닭) } 를 준다 (GET /npcs/{code}/mode → buttons)
//    soon: 잠 · 일 칸처럼 시간이 지나면 됨 → 회색 + 풀리는 섬 시각 · 실제 남은 시간 ([따라와 💤 아침 5시부터 (약 2분)])
//          [같이 가자 ▸] 자리는 [🤙 약속 잡기 ▸] 로 바뀜 (장소를 고르면 그 시각에 주민이 먼저 말 걸고 같이 감)
//    no: 지금은 안 됨 (GPU 쉼 · 이미 같이 다님 · 기분) → 회색 + 이유 한 줄
//  - 확률 거절은 미리 안 보인다 (눌러 봐야 앎)
//  three.js 를 안 쓰는 순수 함수만 (tests/npcButtons.test.js)
// ============================================================

// 대화창 늘 있는 버튼 줄 (4개까지, ▸ 는 목록을 펼침 — 설계 10-1). 문구는 섬 안의 말로
export const NPC_ROW = [
  { action: 'places', label: '같이 가자 ▸' },
  { action: 'follow', label: '따라와' },
  { action: 'games', label: '같이 놀자 ▸' },
  { action: 'end', label: '잘 있어' },
];
// 버튼 → 서버 미리 보기 행동
const ACTION_OF = { places: 'go_walk', follow: 'follow', games: 'play' };
// 지금 하는 일 → 회색 버튼 앞 그림
const DOING_ICON = { sleep: '💤', work: '🛠️', patrol: '🛠️' };

// 실제 남은 분 (1분 아래는 1분)
export const minutesLeft = (until, now) => Math.max(1, Math.ceil((until - now) / 60000));

// "💤 아침 5시부터 (약 2분)"
export const soonText = (b, now) => `${DOING_ICON[b.doing] || '⏳'} ${b.when}부터 (약 ${minutesLeft(b.until, now)}분)`;

// 늘 있는 버튼 줄. status: GET /npcs/{code}/mode 대답 (없으면 아직 모름 → 같이 하기 버튼은 회색 자리만) · now: 서버 시각 ms
//  → [{ action, label, disabled? }] 언제나 4개 (자리가 바뀌지 않게)
export function npcRow(status, now = Date.now()) {
  return NPC_ROW.map((b) => {
    if (b.action === 'end') return b;
    const s = status?.buttons?.[ACTION_OF[b.action]];
    if (!s) return { ...b, disabled: true };
    if (s.state === 'ok') return b;
    if (s.state === 'soon' && b.action === 'places') return { action: 'promises', label: '🤙 약속 잡기 ▸' };
    if (s.state === 'soon') return { ...b, label: `${b.label.replace(/ ▸$/, '')} ${soonText(s, now)}`, disabled: true };
    return { ...b, disabled: true };
  });
}

// 버튼 줄 아래 한 줄: 잡아 둔 약속 → 회색 버튼의 까닭 (주민 말, soon 이면 풀리는 시각부터). 다 되면 빈 문자열
export function npcHint(status, now = Date.now()) {
  if (status?.promise) return `🤙 ${status.promise.when}에 같이 가기로 약속했어요 (약 ${minutesLeft(status.promise.at, now)}분 뒤)`;
  const s = ['go_walk', 'follow', 'play'].map((a) => status?.buttons?.[a]).find((b) => b && b.state !== 'ok');
  if (!s) return '';
  return s.state === 'soon' ? `${soonText(s, now)} · ${s.speech || ''}`.replace(/ · $/, '') : s.speech || '';
}

// 미리 본 상태가 지났나 (soon 의 풀리는 시각 · 약속 시각이 지남 → 다시 물을 때)
export const statusStale = (status, now = Date.now()) => !!status
  && (Object.values(status.buttons || {}).some((b) => b?.state === 'soon' && b.until <= now) || (status.promise && status.promise.at <= now));

// 이름 옆 작은 상태 점 (설계 14-2 9단계): talk 수다(대화 모드) · rest 조용(쉬는 모드)
export const MODE_DOT = { talk: { label: '수다', title: '수다 — 이야기를 길게 나눠요' }, rest: { label: '조용', title: '조용 — 오늘은 짧게만 대답해요' } };
