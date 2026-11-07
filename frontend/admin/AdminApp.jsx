import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { QaBoard, QaChecklist } from './QaBoard.jsx';
import Reports from './Reports.jsx';
import Dashboard from './Dashboard.jsx';
import Campaigns from './Campaigns.jsx';
import Queries from './Queries.jsx';
import Seasons from './Seasons.jsx';
import MainStoryFunnel from './MainStoryFunnel.jsx';
import IncomeBalance from './IncomeBalance.jsx';
import EconomyMetrics from './EconomyMetrics.jsx';
import ChatHistory from './ChatHistory.jsx';
import Generation from './Generation.jsx';
import FishingAdmin from './FishingAdmin.jsx';
import BattleOps from './BattleOps.jsx';
import IslandHeatmap from './IslandHeatmap.jsx';
import Retention from './Retention.jsx';
import Players from './Players.jsx';
import Notices from './Notices.jsx';
import Audit from './Audit.jsx';
import Ops from './Ops.jsx';
import Npc from './Npc.jsx';
import Agents, { AgentAlertsPage, AgentCandidatesPage, AgentCreatePage, AgentDialoguePage, AgentListPage, AgentWorkforcePage } from './Agents.jsx';
import { Login, Logout } from './Login.jsx';
import DialogHost from './DialogHost.jsx';
import ContentAdmin from './ContentAdmin.jsx';
import Switches from './Switches.jsx';
import { adminApi, gateFromError } from './adminApi.js';
import { when } from './adminFormat.js';
import { MENU, NAV_KEYS, parseRoute, routeHash, tabLabelIn } from './adminNav.js';
import { LANGUAGES, useI18n } from '../src/i18n.js';
import { FRESHNESS } from './adminWords.js';

// ============================================================
//  동글서울 관리자 콘솔 (/admin/) — docs/designs/admin-console.md §5
//  왼쪽 메뉴는 묶음(오늘 할 일 · 유저 · 콘텐츠·운영 · 분석 · 개발용), 보던 탭은 주소 # 에 남는다 (adminNav.js).
//  화면마다 파일 하나 (Players · Notices · Audit · Ops · Npc …). 데이터는 모두 /api/v1/admin/** 에서.
//  로그인은 게임과 같은 세션. 관리자가 아니면(403) 로그인 화면.
// ============================================================

/** 주소 # ↔ 화면. 탭을 바꾸면 기록이 하나 쌓여 뒤로가기로 돌아간다 */
function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = useCallback((tab, player = null) => {
    const next = routeHash({ tab, player });
    if (location.hash !== next) location.hash = next; // hashchange 가 route 를 바꾼다
    else setRoute(parseRoute(next));
  }, []);
  return [route, go];
}

export default function AdminApp() {
  const { t, language, setLanguage } = useI18n();
  const [gate, setGate] = useState('checking'); // checking · login · denied · ok
  const [route, go] = useRoute();
  const { tab } = route;
  const api = useMemo(() => adminApi(call, newKey), []);
  const [ticket, setTicket] = useState(null); // 체크리스트에서 누른 티켓을 QA 보드에서 열기
  const clearTicket = useCallback(() => setTicket(null), []);
  const openPlayer = useCallback((id) => go('players', id), [go]);
  // 에이전트 생성 버튼(목록 위 · 전체 현황): 고른 방식으로 새 에이전트 화면에서 바로 초안을 만든다
  const [agentIntent, setAgentIntent] = useState(null);
  const createAgent = useCallback((mode) => { setAgentIntent(mode); go('agent-new'); }, [go]);
  const clearAgentIntent = useCallback(() => setAgentIntent(null), []);

  const check = useCallback(() => {
    api.check()
      .then(() => setGate('ok'))
      .catch((e) => setGate(gateFromError(e)));
  }, [api]);
  useEffect(check, [check]);
  useEffect(() => { document.title = `${tabLabelIn(tab, t)} · ${t('adminTitle')}`; }, [tab, t, language]);

  // 점검 중이면 모든 관리자 화면 위에 빨간 띠 (30초마다 확인)
  const [maint, setMaint] = useState(null);
  useEffect(() => {
    if (gate !== 'ok') return undefined;
    const look = () => call('GET', '/status').then((r) => setMaint(r.maintenance?.active ? r.maintenance : null)).catch(() => {});
    look();
    const t = setInterval(look, 30_000);
    return () => clearInterval(t);
  }, [gate, tab]);

  if (gate === 'checking') return <main className="center">{t('adminChecking')}</main>;
  // 게임에 일반 계정으로 로그인돼 있어도(403) 로그인 화면부터. 관리자로 로그인하면 세션이 바뀐다
  if (gate === 'login' || gate === 'denied') return <Login onDone={check} />;

  return (
    <div className="admin">
      <nav className="side" aria-label={t('adminMenuAria')}>
        <h1>{t('adminTitle')}</h1>
        {MENU.map((group) => (
          <div key={group.id} className="side-group">
            <h2>{NAV_KEYS[group.id] ? t(NAV_KEYS[group.id]) : group.label}</h2>
            {group.tabs.map(([id]) => (
              <a key={id} href={routeHash({ tab: id })} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined}>{tabLabelIn(id, t)}</a>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <a href="../">{t('adminBackToGame')}</a>
          <Logout onDone={() => setGate('login')} />
          <label className="side-lang">{t('adminLanguage')} <select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        </div>
      </nav>
      <main>
        <header className="page-head">
          <h1>{tabLabelIn(tab, t)}</h1>
          {FRESHNESS[tab] && <span className={`fresh ${FRESHNESS[tab][0]}`}>{FRESHNESS[tab][0] === 'live' ? '● ' : '◷ '}{FRESHNESS[tab][1]}</span>}
        </header>
        {maint && (
          <div className="maint-banner" role="alert">
            {t('adminMaintBanner', { from: when(maint.startsAt), to: when(maint.endsAt) })}
            <button type="button" className="ghost" onClick={() => go('notices')}>{t('adminMaintToNotices')}</button>
          </div>
        )}
        {tab === 'dashboard' && <Dashboard api={api} onOpenTab={go} />}
        {tab === 'players' && <Players focus={route.player} initialFilter={route.filter} api={api} onSelect={openPlayer} />}
        {tab === 'story' && <MainStoryFunnel api={api} />}
        {tab === 'economy' && <><EconomyMetrics api={api} /><IncomeBalance api={api} /></>}
        {tab === 'heatmap' && <IslandHeatmap />}
        {tab === 'retention' && <Retention api={api} />}
        {tab === 'chat-history' && <ChatHistory api={api} onOpenPlayer={openPlayer} />}
        {tab === 'content' && <ContentAdmin api={api} initialView={route.filter} />}
        {tab === 'switches' && <Switches />}
        {tab === 'generation' && <Generation />}
        {tab === 'fishing' && <FishingAdmin />}
        {tab === 'campaigns' && <Campaigns api={api} />}
        {tab === 'queries' && <Queries api={api} />}
        {tab === 'seasons' && <Seasons api={api} />}
        {tab === 'reports' && <Reports onOpenPlayer={openPlayer} onOpenTab={go} />}
        {tab === 'qa' && <QaBoard focus={ticket} onFocused={clearTicket} />}
        {tab === 'checklist' && <QaChecklist onOpenTicket={(id) => { setTicket(id); go('qa'); }} />}
        {tab === 'notices' && <Notices />}
        {tab === 'audit' && <Audit />}
        {tab === 'ops' && <Ops onOpenTab={go} />}
        {tab === 'battle' && <BattleOps />}
        {tab === 'npc' && <Npc />}
        {tab === 'agents' && <Agents onOpenTab={go} onCreate={createAgent} />}
        {tab === 'agent-list' && <AgentListPage onCreate={createAgent} />}
        {tab === 'agent-new' && <AgentCreatePage intent={agentIntent} onIntentUsed={clearAgentIntent} onOpenTab={go} />}
        {tab === 'agent-workforce' && <AgentWorkforcePage />}
        {tab === 'agent-alerts' && <AgentAlertsPage />}
        {tab === 'agent-dialogue' && <AgentDialoguePage />}
        {tab === 'agent-utterances' && <AgentCandidatesPage />}
      </main>
      <DialogHost />
    </div>
  );
}
