// 관리자 왼쪽 메뉴 · 주소(#탭) — 화면 없이 도는 순수 함수 (tests/adminNav.test.js)
//  탭 위치는 주소 # 뒤에 남는다: 새로고침해도 보던 화면 그대로, 뒤로가기로 이전 탭.
//  #players/<플레이어 id> 처럼 유저 화면은 고른 유저까지 남긴다.

// 2026-11-10 핫픽스: 묶음 기본 순서 = 에이전트 운영 · 유저 · 분석 · 개발용 · 콘텐츠·운영 · 오늘 할 일 (관리자마다 끌어서 바꿀 수 있다)
export const MENU = [
  { id: 'agents', label: '에이전트 운영', tabs: [
    ['agents', '전체 현황'],
    ['agent-list', '에이전트 목록'],
    ['agent-new', '새 에이전트 만들기'],
    ['agent-workforce', '근무 · 인원'],
    ['agent-dialogue', '대화 관리'],
  ] },
  { id: 'users', label: '유저', tabs: [
    ['players', '유저'],
    ['active-accounts', '활동 중 계정'],
    ['chat-history', '채팅 내역'],
    ['campaigns', '보상 캠페인'],
    ['notices', '공지 · 점검'],
  ] },
  { id: 'analytics', label: '분석', tabs: [
    ['retention', '다시 온 사람'],
    ['heatmap', '섬 지도'],
    ['story', '어디서 그만두나요?'],
    ['economy', '경제 지표'],
    ['agent-stats', '에이전트 통계'],
  ] },
  { id: 'dev', label: '개발용', tabs: [
    ['queries', 'DB 조회'],
    ['audit', '감사 로그'],
  ] },
  { id: 'content', label: '콘텐츠 · 운영', tabs: [
    ['content', '콘텐츠 관리'],
    ['generation', 'AI 생성'],
    ['fishing', '낚시 · 도감'],
    ['seasons', '레이스 시즌'],
    ['battle', '배틀 경기'],
    ['npc', '주민 (NPC)'],
    ['ops', '운영 상태'],
    ['switches', '기능 스위치'],
  ] },
  { id: 'today', label: '오늘 할 일', tabs: [
    ['dashboard', '대시보드'],
    ['qa', '버그 · 의견'],
    ['checklist', 'QA 체크리스트'],
    ['reports', '신고함'],
  ] },
];

/** 번역 키 (AdminApp 가 t 로 읽는다 · MENU 의 한국어 라벨은 기본 언어 원문) */
export const NAV_KEYS = Object.freeze({ today: 'adminNavToday', users: 'adminNavUsers', agents: 'adminNavAgents', content: 'adminNavContent', analytics: 'adminNavAnalytics', dev: 'adminNavDev' });
export const TAB_KEYS = Object.freeze({
  dashboard: 'adminTabDashboard', qa: 'adminTabQa', checklist: 'adminTabChecklist', reports: 'adminTabReports', players: 'adminTabPlayers', 'active-accounts': 'adminTabActiveAccounts', 'chat-history': 'adminTabChatHistory',
  campaigns: 'adminTabCampaigns', notices: 'adminTabNotices', content: 'adminTabContent', generation: 'adminTabGeneration', fishing: 'adminTabFishing', seasons: 'adminTabSeasons',
  battle: 'adminTabBattle', npc: 'adminTabNpc', ops: 'adminTabOps', switches: 'adminTabSwitches', retention: 'adminTabRetention', heatmap: 'adminTabHeatmap', story: 'adminTabStory', agents: 'adminTabAgents',
  'agent-list': 'adminTabAgentList', 'agent-new': 'adminTabAgentNew', 'agent-workforce': 'adminTabAgentWorkforce', 'agent-alerts': 'adminTabAgentAlerts',
  'agent-dialogue': 'adminTabAgentDialogue', 'agent-utterances': 'adminTabAgentUtterances', 'agent-stats': 'adminTabAgentStats',
  economy: 'adminTabEconomy', queries: 'adminTabQueries', audit: 'adminTabAudit',
});
/** 탭 이름을 현재 언어로 (t 가 키를 모르면 한국어 라벨) */
export function tabLabelIn(id, t) { const key = TAB_KEYS[id]; const text = key ? t(key) : key; return text && text !== key ? text : tabLabel(id); }

export const TABS = MENU.flatMap((g) => g.tabs);
export const DEFAULT_TAB = 'dashboard';
const KNOWN = new Set(TABS.map(([id]) => id));
/** 예전 탭 이름 → 지금 자리 ("접속 중" 은 유저 탭의 거르기, "디자인 심사" 는 콘텐츠 관리 안) */
const MOVED = {
  online: { tab: 'players', filter: 'online' }, design: { tab: 'content', filter: 'design' },
  // 2026-11-10 에이전트 메뉴 7개 → 5개: 경고 · 실패는 목록의 [문제 있음], 고급 후보 관리는 대화 관리의 [검토 대기]
  'agent-alerts': { tab: 'agent-list', filter: 'problem' }, 'agent-utterances': { tab: 'agent-dialogue', filter: 'review' },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 주소 # → { tab, player, filter }. 모르는 탭은 대시보드 */
export function parseRoute(hash) {
  const [rawTab = '', rawSub = ''] = String(hash || '').replace(/^#\/?/, '').split('/');
  const name = decodeURIComponent(rawTab);
  if (MOVED[name]) return { tab: MOVED[name].tab, player: null, filter: MOVED[name].filter };
  const tab = KNOWN.has(name) ? name : DEFAULT_TAB;
  const player = tab === 'players' && UUID.test(rawSub) ? rawSub.toLowerCase() : null;
  return { tab, player, filter: null };
}

/** { tab, player } → 주소 # */
export function routeHash({ tab, player }) {
  if (MOVED[tab]) return `#${tab}`;
  const t = KNOWN.has(tab) ? tab : DEFAULT_TAB;
  return `#${t}${t === 'players' && player && UUID.test(player) ? `/${player}` : ''}`;
}

export const tabLabel = (id) => TABS.find(([t]) => t === id)?.[1] || id;
export const groupOf = (id) => MENU.find((g) => g.tabs.some(([t]) => t === id))?.id || null;
