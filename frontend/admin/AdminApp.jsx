import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { useOnceKey } from './useOnceKey.js';
import { QaBoard, QaChecklist } from './QaBoard.jsx';
import Reports from './Reports.jsx';
import Dashboard from './Dashboard.jsx';
import Campaigns from './Campaigns.jsx';
import Queries from './Queries.jsx';
import Seasons from './Seasons.jsx';
import OnlinePlayers from './OnlinePlayers.jsx';
import MainStoryFunnel from './MainStoryFunnel.jsx';
import IncomeBalance from './IncomeBalance.jsx';
import EconomyMetrics from './EconomyMetrics.jsx';
import StoryOps from './StoryOps.jsx';
import StoryReviewMode from './StoryReviewMode.jsx';
import ChatHistory from './ChatHistory.jsx';
import Generation from './Generation.jsx';
import GenerationMetrics from './GenerationMetrics.jsx';
import FishingAdmin from './FishingAdmin.jsx';
import FeatureSwitches from './FeatureSwitches.jsx';
import OpsOverview from './OpsOverview.jsx';
import BattleOps from './BattleOps.jsx';
import IslandHeatmap from './IslandHeatmap.jsx';
import { ContentReports, DesignReview, DrawnVehicles, PlacedHomes } from './Content.jsx';
import { adminApi, adminReason, capacityLines, coinAdjustment, doneText, gateFromError, maintenanceEndText } from './adminApi.js';
import { clearedChapters, chapterToggleTarget } from './storyChapters.js';
import { NpcSpeaker } from '../src/game/npcVoice.js';
import { minuteOf, profileAt } from '../src/game/npcVoiceProfile.js';
// 위험 쓰기 한 번만 (9번 2-c): 확인 창 · 폼마다 만든 키를 넘긴다
const { callOnce } = adminApi(call, newKey);

// ============================================================
//  동글스울 관리자 콘솔 (/admin/) — docs/designs/admin-console.md §5
//  화면은 일단 단순하게 (디자인은 나중에). 데이터는 모두 /api/v1/admin/** 에서.
//  로그인은 게임과 같은 세션. 관리자가 아니면(403) 로그인 화면.
// ============================================================

const TABS = [
  ['dashboard', '대시보드'],
  ['players', '유저'],
  ['online', '접속 중'],
  ['story', '스토리 퍼널'],
  ['economy', '경제 지표'],
  ['heatmap', '섬 지도'],
  ['reports', '신고함'],
  ['chat-history', '채팅 내역'],
  ['content', '콘텐츠 신고'],
  ['design', '디자인 심사'],
  ['generation', 'AI 생성'],
  ['fishing', '낚시 · 도감'],
  ['qa', '버그 · 의견'],
  ['checklist', 'QA 체크리스트'],
  ['campaigns', '보상 캠페인'],
  ['notices', '공지 · 점검'],
  ['queries', 'DB 조회'],
  ['seasons', '레이스 시즌'],
  ['audit', '감사 로그'],
  ['ops', '운영 상태'],
  ['battle', '배틀 경기'],
  ['npc', '주민 (NPC)'],
];

const TITLE_COLORS = [
  { label: '보라', value: '#8B5CF6' },
  { label: '파랑', value: '#2563EB' },
  { label: '민트', value: '#0D9488' },
  { label: '초록', value: '#16A34A' },
  { label: '주황', value: '#EA580C' },
  { label: '빨강', value: '#DC2626' },
  { label: '분홍', value: '#DB2777' },
  { label: '검정', value: '#1F2937' },
];

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const bellValue = (n) => {
  try { return BigInt(n ?? 0); } catch { return 0n; }
};
const bell = (n) => `${bellValue(n).toLocaleString('ko-KR')}냥`;
const why = (e) => e?.message || '요청에 실패했어요';

export default function AdminApp() {
  const [gate, setGate] = useState('checking'); // checking · login · denied · ok
  const [tab, setTab] = useState('dashboard');
  const api = useMemo(() => adminApi(call, newKey), []);
  const [ticket, setTicket] = useState(null); // 체크리스트에서 누른 티켓을 QA 보드에서 열기
  const clearTicket = useCallback(() => setTicket(null), []);
  const [player, setPlayer] = useState(null); // 신고함에서 누른 유저를 유저 화면에서 열기

  const check = useCallback(() => {
    api.check()
      .then(() => setGate('ok'))
      .catch((e) => setGate(gateFromError(e)));
  }, [api]);
  useEffect(check, [check]);

  // 점검 중이면 모든 관리자 화면 위에 빨간 띠 (30초마다 확인)
  const [maint, setMaint] = useState(null);
  useEffect(() => {
    if (gate !== 'ok') return undefined;
    const look = () => call('GET', '/status').then((r) => setMaint(r.maintenance?.active ? r.maintenance : null)).catch(() => {});
    look();
    const t = setInterval(look, 30_000);
    return () => clearInterval(t);
  }, [gate, tab]);

  if (gate === 'checking') return <main className="center">확인 중…</main>;
  // 게임에 일반 계정으로 로그인돼 있어도(403) 로그인 화면부터. 관리자로 로그인하면 세션이 바뀐다
  if (gate === 'login' || gate === 'denied') return <Login onDone={check} />;

  return (
    <div className="admin">
      <nav>
        <h1>동글스울 관리자</h1>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
        <a href="../">← 게임으로</a>
        <Logout onDone={() => setGate('login')} />
      </nav>
      <main>
        {maint && (
          <div className="maint-banner" role="alert">
            🛠️ 지금 점검 중이에요 · {when(maint.startsAt)} ~ {when(maint.endsAt)} (예상) · 관리자 말고는 섬에 못 들어와요.
            <button type="button" className="ghost" onClick={() => setTab('notices')}>점검 화면으로</button>
          </div>
        )}
        {tab === 'dashboard' && <Dashboard api={api} onOpenTab={setTab} />}
        {tab === 'players' && <Players focus={player} api={api} />}
        {tab === 'online' && <OnlinePlayers api={api} onOpenPlayer={(id) => { setPlayer(id); setTab('players'); }} />}
        {tab === 'story' && <><MainStoryFunnel api={api} /><IncomeBalance api={api} /></>}
        {tab === 'economy' && <EconomyMetrics api={api} />}
        {tab === 'heatmap' && <IslandHeatmap />}
        {tab === 'chat-history' && <ChatHistory api={api} onOpenPlayer={(id) => { setPlayer(id); setTab('players'); }} />}
        {tab === 'content' && <ContentReports api={api} />}
        {tab === 'design' && <DesignReview api={api} />}
        {tab === 'generation' && <Generation />}
        {tab === 'fishing' && <FishingAdmin />}
        {tab === 'campaigns' && <Campaigns api={api} />}
        {tab === 'queries' && <Queries api={api} />}
        {tab === 'seasons' && <Seasons api={api} />}
        {tab === 'reports' && <Reports onOpenPlayer={(id) => { setPlayer(id); setTab('players'); }} />}
        {tab === 'qa' && <QaBoard focus={ticket} onFocused={clearTicket} />}
        {tab === 'checklist' && <QaChecklist onOpenTicket={(id) => { setTicket(id); setTab('qa'); }} />}
        {tab === 'notices' && <Notices />}
        {tab === 'audit' && <Audit />}
        {tab === 'ops' && <Ops onOpenTab={setTab} />}
        {tab === 'battle' && <BattleOps />}
        {tab === 'npc' && <Npc />}
      </main>
    </div>
  );
}

// GitLab 로그인이 켜져 있으면 GitLab 버튼만 (허용된 팀원만 통과), 아니면(로컬 개발) 게임 계정 로그인
const LOGIN_ERRORS = {
  not_allowed: '관리자로 등록된 GitLab 계정이 아니에요.',
  bad_state: '로그인이 만료됐어요. 다시 눌러 주세요.',
  gitlab_failed: 'GitLab 에서 정보를 받지 못했어요. 잠시 뒤 다시 해 주세요.',
  gitlab_off: 'GitLab 로그인이 아직 설정되지 않았어요.',
};

function Login({ onDone }) {
  const [gitlab, setGitlab] = useState(null);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => LOGIN_ERRORS[new URLSearchParams(location.search).get('error')] || '');
  useEffect(() => { call('GET', '/admin/auth/config').then((c) => setGitlab(!!c.gitlab)).catch(() => setGitlab(false)); }, []);
  const submit = (e) => {
    e.preventDefault();
    setError('');
    call('POST', '/auth/login', { loginId, password }).then(onDone).catch((err) => setError(why(err)));
  };
  if (gitlab === null) return <main className="center">확인 중…</main>;
  if (gitlab) {
    return (
      <main className="center">
        <div className="card login">
          <h1>동글스울 관리자</h1>
          <p className="muted">팀원 GitLab(lab.ssafy.com) 계정으로 로그인해요.</p>
          {error && <p className="error">{error}</p>}
          <a className="button" href="/api/v1/admin/auth/gitlab/start">GitLab 으로 로그인</a>
        </div>
      </main>
    );
  }
  return (
    <main className="center">
      <form className="card login" onSubmit={submit}>
        <h1>동글스울 관리자 로그인</h1>
        <label>아이디<input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" /></label>
        <label>비밀번호<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {error && <p className="error">{error}</p>}
        <button type="submit">로그인</button>
      </form>
    </main>
  );
}

function Logout({ onDone }) {
  return <button type="button" className="ghost" onClick={() => call('POST', '/auth/logout').finally(onDone)}>로그아웃</button>;
}

// ---------- 유저 ----------

const PLAYER_FILTERS = [['', '활성 계정'], ['online', '지금 접속'], ['new', '최근 7일 가입'], ['beta', '베타 테스터'], ['admin', '관리자'], ['suspended', '정지']];
const PLAYER_SORTS = [['recent', '최근 가입순'], ['seen', '최근 접속순'], ['coin', '잔액 많은순'], ['oldest', '오래된 가입순']];
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '-');

// 들어오면 활성 목록 (최근 가입순 50명). 삭제·더미는 별도 필터, [더 보기]로 이어서
function Players({ focus, api }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('recent');
  const [list, setList] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [summary, setSummary] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [selected, setSelected] = useState(focus || null);
  useEffect(() => { if (focus) setSelected(focus); }, [focus]);
  const [error, setError] = useState('');
  const load = useCallback((offset = 0, query = q) => {
    setError('');
    const params = new URLSearchParams({ q: query, filter, sort, offset: String(offset) });
    call('GET', `/admin/players?${params}`)
      .then((r) => {
        setList((prev) => (offset ? [...(prev || []), ...r.players] : r.players));
        setHasMore(r.hasMore);
        setSummary(r.summary);
        setUpdatedAt(r.updatedAt);
      })
      .catch((err) => setError(why(err)));
  }, [q, filter, sort]);
  // 거르기 · 순서가 바뀌면 바로 다시 (검색어는 [찾기]를 눌렀을 때만)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(0); }, [filter, sort]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) load(0); }, 10_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const search = (e) => { e?.preventDefault(); load(0); };
  const online = (summary?.onlineUsers || 0) + (summary?.onlineAdmins || 0);
  const deletedView = filter === 'deleted';
  return (
    <section className="split">
      <div>
        <div className="player-heading">
          <div><h2>회원 현황</h2><small>{updatedAt ? `${new Date(updatedAt).toLocaleTimeString('ko-KR')} 기준 · 10초마다 갱신` : '불러오는 중'}</small></div>
          <button type="button" className="ghost refresh" onClick={() => load(0)}>새로고침</button>
        </div>
        {/* 숫자 칸을 누르면 그 계정만 목록에 (관리자 → 관리자만 · 현재 접속 → 접속 중만) */}
        {summary && <div className="player-summary" aria-live="polite">
          <button type="button" className={filter === '' ? 'on' : ''} aria-pressed={filter === ''} onClick={() => setFilter('')}><b>{summary.activeUsers}</b><span>일반 유저</span></button>
          <button type="button" className={filter === 'admin' ? 'on' : ''} aria-pressed={filter === 'admin'} onClick={() => setFilter('admin')}><b>{summary.activeAdmins}</b><span>관리자</span></button>
          <button type="button" className={filter === 'online' ? 'on' : ''} aria-pressed={filter === 'online'} onClick={() => setFilter('online')}><b>{online}</b><span>현재 접속 <small>일반 {summary.onlineUsers} · 관리자 {summary.onlineAdmins}</small></span></button>
          <button type="button" className={`excluded${deletedView ? ' on' : ''}`} aria-pressed={deletedView} onClick={() => setFilter('deleted')}><b>{summary.deletedAccounts}</b><span>삭제·더미 <small>전체 기록 {summary.totalAccounts}</small></span></button>
        </div>}
        <div className="account-tabs" role="tablist" aria-label="계정 목록 구분">
          <button type="button" role="tab" aria-selected={!deletedView} className={!deletedView ? 'on' : ''} onClick={() => setFilter('')}>사용 계정</button>
          <button type="button" role="tab" aria-selected={deletedView} className={deletedView ? 'on' : ''} onClick={() => setFilter('deleted')}>삭제된 계정 <span>{summary?.deletedAccounts ?? 0}</span></button>
        </div>
        <form className="row" onSubmit={search}>
          <input placeholder="닉네임 · 섬 공개 번호 · 플레이어 ID · 로그인/GitLab 아이디" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit">찾기</button>
          {q && <button type="button" className="ghost" onClick={() => { setQ(''); load(0, ''); }}>지우기</button>}
        </form>
        <div className="row">
          {!deletedView && <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="사용 계정 필터">
            {PLAYER_FILTERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>}
          {deletedView && <span className="muted deleted-note">소프트 딜리트된 계정만 표시합니다.</span>}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {PLAYER_SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
        {error && <p className="error">{error}</p>}
        {list === null && !error && <p className="muted">불러오는 중…</p>}
        {list && list.length === 0 && <p className="muted">조건에 맞는 유저가 없어요.</p>}
        {list && list.length > 0 && (
          <div className="scroll-x"><table className="player-table">
            <thead><tr><th>닉네임</th><th>잔액</th><th>가입</th><th>최근 접속</th><th>상태</th><th>접속</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className={selected === p.id ? 'on' : ''} onClick={() => setSelected(p.id)}>
                  <td>{p.nickname}{p.role === 'ADMIN' ? <span className="role-badge">관리자</span> : null}{p.betaTester ? ' 🧪' : ''}</td><td>{bell(p.coinBalance)}</td>
                  <td>{shortDate(p.createdAt)}</td><td>{shortDate(p.lastSeenAt)}</td><td>{p.status}</td><td>{p.online ? '🟢' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {hasMore && <button type="button" className="ghost" onClick={() => load(list.length)}>더 보기</button>}
      </div>
      <div>{selected ? <PlayerDetail id={selected} api={api} /> : <p className="muted">왼쪽에서 유저를 고르세요.</p>}</div>
    </section>
  );
}

const PLACE_LABEL = { world: '섬 바깥', boat: '배', train: '기차', tour: '관광', shop: '가게', space: '내 공간', mini: '미니게임', race: '레이스' };
const placeName = (p) => {
  if (!p) return '-';
  const [kind, ...rest] = p.split(':');
  return `${PLACE_LABEL[kind] || kind}${rest.length ? ` · ${rest.join(':')}` : ''}`;
};
const END_LABEL = { CLOSE: '직접 나감', TIMEOUT: '연결 끊김', KICK: '내보내짐', RECONCILED: '정리됨', SERVER_STOP: '서버 꺼짐' };
const minutesSince = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
const GAME_LABEL = { kart: '카트', duckboat: '오리배', f1: 'F1 랩' };

/** 사유 묻기 (2~500자). 취소하거나 짧으면 null → 보내지 않는다 */
function askReason(label) {
  const raw = window.prompt(`${label} — 사유 (기록용, 2자 이상)`, '');
  if (raw === null) return null;
  const reason = adminReason(raw);
  if (!reason) window.alert('사유를 2~500자로 써 주세요.');
  return reason;
}

// 버튼 하나 = 사유 묻기 → 확인 → API. 결과 글은 위에 한 줄로
function useAction(onDone) {
  const [msg, setMsg] = useState('');
  const run = (label, ask, fn) => {
    const key = newKey(); // 이 확인 창 한 번 = Idempotency-Key 하나 (9번 2-c)
    const raw = window.prompt(`${label} — 사유 (기록용, 2자 이상)`, '');
    if (raw === null) return;
    const reason = adminReason(raw);
    if (!reason) { setMsg('사유를 2~500자로 써야 해요.'); return; }
    if (ask && !window.confirm(ask)) return;
    setMsg('');
    fn(reason, key).then((m) => { setMsg(m); onDone?.(); }).catch((e) => setMsg(why(e)));
  };
  return [msg, run];
}

function PlayerDetail({ id, api }) {
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [identity, setIdentity] = useState(null);
  const [allLedger, setAllLedger] = useState(false);
  const [titleForm, setTitleForm] = useState({ mode: 'TITLE', title: '', color: '#8B5CF6', colorTarget: 'TITLE', effect: 'NONE', reason: '' });
  const [nicknameForm, setNicknameForm] = useState({ nickname: '', reason: '', message: '' });
  const [nicknameMsg, setNicknameMsg] = useState('');
  const [nicknameBusy, setNicknameBusy] = useState(false);
  const load = useCallback(() => {
    setError('');
    return call('GET', `/admin/players/${id}`).then(setP).catch((e) => {
      setError(why(e));
    });
  }, [id]);
  useEffect(() => { setIdentity(null); setAllLedger(false); load(); }, [load]);
  useEffect(() => {
    if (p?.customTitle) setTitleForm((f) => ({ ...f, mode: p.customTitle.title ? 'TITLE' : 'NAME_ONLY', title: p.customTitle.title, color: p.customTitle.color, colorTarget: p.customTitle.colorTarget || 'TITLE', effect: p.customTitle.effect || 'NONE' }));
    else if (p) setTitleForm((f) => ({ ...f, mode: 'TITLE', title: '', colorTarget: 'TITLE', effect: 'NONE' }));
  }, [p?.id, p?.customTitle?.title, p?.customTitle?.color, p?.customTitle?.colorTarget, p?.customTitle?.effect]);
  useEffect(() => {
    if (p) setNicknameForm({ nickname: p.nickname, reason: '', message: '' });
    setNicknameMsg('');
  }, [p?.id, p?.nickname]);
  const [actMsg, act] = useAction(load);

  const reveal = () => {
    const reason = window.prompt('로그인 아이디를 보는 이유 (비우면 "CS 조회")', '') ?? null;
    if (reason === null) return;
    call('POST', `/admin/players/${id}/identity`, { reason }).then((r) => setIdentity(r.identities)).catch((e) => setError(why(e)));
  };
  const kick = () => {
    const message = window.prompt('유저에게 보일 말 (선택, 예: 잠깐 쉬어 가세요)', '');
    if (message === null) return;
    act('지금 섬에서 내보내기', `${p.nickname} 님을 지금 섬에서 내보낼까요? 다시 들어오는 건 막지 않아요 (막으려면 이용 정지).`,
      (reason, key) => callOnce('POST', `/admin/players/${id}/kick`, { reason, message: message || null }, key)
        .then((r) => (r.changed === false ? '지금 섬에 없어요 (시도는 기록했어요).' : '섬에서 내보냈어요.')));
  };
  const resetNickname = () => act('닉네임 초기화', `${p.nickname} 님의 닉네임을 기본 이름(주민…)으로 바꿀까요? 유저에게 메일이 가고, 다시 로그인해야 해요.`,
    (reason, key) => callOnce('POST', `/admin/players/${id}/nickname-reset`, { reason }, key).then((r) => (r.changed ? `닉네임을 ${r.nickname} 으로 바꿨어요.` : '이미 기본 이름이에요.')));
  const resetPassword = () => act('비밀번호 초기화', `${p.nickname} 님의 비밀번호를 test1234 로 초기화할까요? 유저에게 메일이 가고, 다시 로그인한 뒤 마이페이지에서 비밀번호를 바꿔야 해요.`,
    (reason, key) => callOnce('POST', `/admin/players/${id}/password-reset`, { reason }, key).then(() => '비밀번호를 test1234 로 초기화했어요.'));
  const toggleBeta = () => act(p.betaTester ? '베타 테스터 끄기' : '베타 테스터 켜기',
    p.betaTester ? `${p.nickname} 님을 베타 테스터에서 뺄까요? 이미 받은 보상은 그대로예요.` : `${p.nickname} 님을 베타 테스터로 할까요? QA 신고가 받아들여지면 보상을 받아요.`,
    (reason) => call('PUT', `/admin/players/${id}/beta-tester`, { betaTester: !p.betaTester, reason }).then((r) => (r.betaTester ? '베타 테스터로 했어요.' : '베타 테스터에서 뺐어요.')));
  const toggleF1 = () => act(p.f1 ? 'F1 지급 끄기' : 'F1 지급 켜기',
    p.f1 ? `${p.nickname} 님의 F1 지급 차량을 거둘까요? 차고에서 사라지고 더는 탈 수 없어요.` : `${p.nickname} 님에게 F1 을 줄까요? 차고에서 골라 탈 수 있어요.`,
    (reason) => call('PUT', `/admin/players/${id}/f1`, { f1: !p.f1, reason }).then((r) => (r.f1 ? 'F1 을 줬어요.' : `F1 ${r.changed}대를 거뒀어요.`)));
  const resetNpc = () => act('주민 별명 초기화', '이 유저가 주민에게 붙인 별명을 모두 지울까요? (그 유저 화면에서만 보이던 이름)',
    (reason) => call('POST', `/admin/players/${id}/npc-nicknames-reset`, { reason }).then((r) => `별명 ${r.cleared}개를 지웠어요.`));
  const saveTitle = (e) => {
    e.preventDefault(); setError('');
    const nameOnly = titleForm.mode === 'NAME_ONLY';
    api.setPlayerTitle(id, { title: nameOnly ? '' : titleForm.title.trim(), color: titleForm.color, colorTarget: nameOnly ? 'NAME' : titleForm.colorTarget, effect: titleForm.effect, reason: titleForm.reason.trim() })
      .then(() => { setTitleForm((f) => ({ ...f, reason: '' })); load(); })
      .catch((err) => setError(why(err)));
  };
  const removeTitle = () => {
    const reason = window.prompt('칭호 해제 사유 (기록용, 꼭 써 주세요)', '');
    if (reason === null) return;
    api.removePlayerTitle(id, reason.trim()).then(load).catch((err) => setError(why(err)));
  };
  const renameNickname = (e) => {
    e.preventDefault();
    const nickname = nicknameForm.nickname.trim(), reason = nicknameForm.reason.trim();
    if (!nickname || nickname.length > 8) { setNicknameMsg('닉네임은 1~8글자로 써 주세요.'); return; }
    if (!reason) { setNicknameMsg('변경 사유를 써 주세요.'); return; }
    if (nickname === p.nickname) { setNicknameMsg('현재 닉네임과 같아요.'); return; }
    if (!window.confirm(`${p.nickname} 님의 닉네임을 ${nickname}(으)로 바꿀까요? 유저는 다시 로그인해야 해요.`)) return;
    setNicknameBusy(true); setNicknameMsg('');
    api.renamePlayer(id, { nickname, reason, message: nicknameForm.message.trim() || null })
      .then((r) => { setNicknameMsg(`닉네임을 ${r.nickname}(으)로 바꿨어요.`); load(); })
      .catch((err) => setNicknameMsg(why(err)))
      .finally(() => setNicknameBusy(false));
  };

  if (error) return <p className="error">{error}</p>;
  if (!p) return <p className="muted">불러오는 중…</p>;
  const live = p.live;
  const ledger = allLedger ? p.ledger : p.ledger.slice(0, 10);
  const a = p.assets;
  return (
    <div className="card">
      <h2>{p.nickname} {live ? <small>🟢 접속 중</small> : p.online ? <small>🟡 방금까지 접속</small> : null}</h2>
      <form className="title-form" onSubmit={saveTitle}>
        <div className="title-form-head">
          <div><h3>이름표 꾸미기</h3><small>게임에서 보일 모습을 바로 확인하고 저장해요.</small></div>
          <div className="title-mode" role="group" aria-label="꾸미기 방식">
            <button type="button" aria-pressed={titleForm.mode === 'TITLE'} className={titleForm.mode === 'TITLE' ? 'on' : ''} onClick={() => setTitleForm({ ...titleForm, mode: 'TITLE', colorTarget: 'TITLE' })}>칭호 + 이름</button>
            <button type="button" aria-pressed={titleForm.mode === 'NAME_ONLY'} className={titleForm.mode === 'NAME_ONLY' ? 'on' : ''} onClick={() => setTitleForm({ ...titleForm, mode: 'NAME_ONLY', colorTarget: 'NAME' })}>이름만 꾸미기</button>
          </div>
        </div>
        <div className="title-preview-box">
          <small>실제 표시 미리보기</small>
          <div className={`title-preview${titleForm.effect === 'SHINE' ? ' shine' : ''}`} style={{ '--preview-color': titleForm.color }}>
            {titleForm.mode === 'TITLE' && <><span style={{ color: titleForm.colorTarget === 'TITLE' ? titleForm.color : undefined }}>{titleForm.title.trim() || '칭호 미리보기'}</span><span> · </span></>}
            <span style={{ color: titleForm.mode === 'NAME_ONLY' || titleForm.colorTarget === 'NAME' ? titleForm.color : undefined }}>{p.nickname}</span>
          </div>
        </div>
        {titleForm.mode === 'TITLE' && <label>칭호 문구
          <input value={titleForm.title} maxLength={20} required onChange={(e) => setTitleForm({ ...titleForm, title: e.target.value })} placeholder="예: 동글스울 개척자" />
          <small>최대 20자 · 이름표가 짧게 보이도록 약 8자 권장</small>
        </label>}
        <fieldset className="title-colors">
          <legend>색깔 선택</legend>
          <div className="color-swatches">
            {TITLE_COLORS.map((c) => <button key={c.value} type="button" aria-pressed={titleForm.color === c.value} className={titleForm.color === c.value ? 'on' : ''} style={{ '--swatch': c.value }} onClick={() => setTitleForm({ ...titleForm, color: c.value })} aria-label={`${c.label} 색 선택`} title={c.label}><span />{c.label}</button>)}
            <label className="custom-color"><input type="color" value={titleForm.color} onChange={(e) => setTitleForm({ ...titleForm, color: e.target.value.toUpperCase() })} />직접 선택</label>
          </div>
        </fieldset>
        {titleForm.mode === 'TITLE' && <fieldset className="color-target">
          <legend>선택한 색을 어디에 입힐까요?</legend>
          <label><input type="radio" name="colorTarget" checked={titleForm.colorTarget === 'TITLE'} onChange={() => setTitleForm({ ...titleForm, colorTarget: 'TITLE' })} /> 칭호</label>
          <label><input type="radio" name="colorTarget" checked={titleForm.colorTarget === 'NAME'} onChange={() => setTitleForm({ ...titleForm, colorTarget: 'NAME' })} /> 이름</label>
        </fieldset>}
        <fieldset className="title-effect">
          <legend>반짝임 효과</legend>
          <label><input type="radio" name="titleEffect" checked={titleForm.effect === 'NONE'} onChange={() => setTitleForm({ ...titleForm, effect: 'NONE' })} /> 없음</label>
          <label><input type="radio" name="titleEffect" checked={titleForm.effect === 'SHINE'} onChange={() => setTitleForm({ ...titleForm, effect: 'SHINE' })} /> F1 보상처럼 반짝임</label>
        </fieldset>
        <label>변경 사유
          <input value={titleForm.reason} required onChange={(e) => setTitleForm({ ...titleForm, reason: e.target.value })} placeholder="예: 이벤트 우승" />
        </label>
        <div className="title-actions">
          <button type="submit">{p.customTitle ? '꾸미기 저장' : '꾸미기 적용'}</button>
          {p.customTitle && <button type="button" className="danger" onClick={removeTitle}>꾸미기 해제</button>}
        </div>
      </form>

      <h3>지금</h3>
      {live ? (
        <dl>
          <dt>있는 곳</dt><dd>{placeName(live.place)}</dd>
          <dt>접속한 지</dt><dd>{minutesSince(live.joinedAt)}분 ({when(live.joinedAt)}부터)</dd>
          <dt>상태</dt><dd>{live.reconnecting ? '연결 다시 잇는 중' : live.away ? '💤 자리 비움' : '활동 중'}</dd>
        </dl>
      ) : <p className="muted">지금 섬에 없어요.</p>}

      <h3>기본</h3>
      <dl>
        <dt>플레이어 ID</dt><dd><code>{p.id}</code></dd>
        <dt>섬 공개 번호</dt><dd><code>{p.publicId || '-'}</code></dd>
        <dt>로그인 아이디</dt>
        <dd>{identity ? identity.map((i) => `${i.provider}: ${i.loginId}`).join(', ') : <>{p.loginProvider === 'GITLAB' ? 'GitLab ' : ''}{p.loginId} <button type="button" className="ghost" onClick={reveal}>보기</button></>}</dd>
        <dt>상태 · 권한</dt><dd>{p.status} · {p.role}{p.betaTester ? ' · 🧪 베타 테스터' : ''}{p.f1 ? ' · 🏎️ F1' : ''}</dd>
        <dt>가입</dt><dd>{when(p.createdAt)}</dd>
      </dl>

      <MainStoryManagement key={p.id} player={p} api={api} onDone={load} />
      {p.mainStory && <StoryOps key={`ops-${p.id}`} player={p} api={api} onDone={load} />}
      <StoryReviewMode key={`review-${p.id}`} player={p} api={api} />

      <form className="nickname-form" onSubmit={renameNickname}>
        <h3>닉네임 변경</h3>
        <label>새 닉네임 (1~8글자)
          <input value={nicknameForm.nickname} maxLength={8} required disabled={nicknameBusy}
            onChange={(e) => { setNicknameForm({ ...nicknameForm, nickname: e.target.value }); setNicknameMsg(''); }} />
        </label>
        <label>변경 사유 (기록용, 필수)
          <input value={nicknameForm.reason} required disabled={nicknameBusy} placeholder="예: 본인 요청"
            onChange={(e) => { setNicknameForm({ ...nicknameForm, reason: e.target.value }); setNicknameMsg(''); }} />
        </label>
        <label>유저에게 보일 사유 (선택)
          <input value={nicknameForm.message} maxLength={100} disabled={nicknameBusy} placeholder="우편에 함께 보여요"
            onChange={(e) => setNicknameForm({ ...nicknameForm, message: e.target.value })} />
        </label>
        <button type="submit" disabled={nicknameBusy}>{nicknameBusy ? '바꾸는 중…' : '닉네임 변경'}</button>
        {nicknameMsg && <p className="muted" role="status">{nicknameMsg}</p>}
      </form>

      <h3>바로 조치</h3>
      <div className="row">
        <button type="button" onClick={kick} disabled={!live}>지금 섬에서 내보내기</button>
        <button type="button" onClick={resetNickname}>닉네임 초기화</button>
        <button type="button" onClick={resetPassword}>비밀번호 초기화</button>
        <button type="button" onClick={toggleBeta}>{p.betaTester ? '🧪 베타 테스터 끄기' : '🧪 베타 테스터 켜기'}</button>
        <button type="button" onClick={toggleF1} aria-pressed={!!p.f1}>{p.f1 ? '🏎️ F1 지급 끄기' : '🏎️ F1 지급 켜기'}</button>
        <button type="button" onClick={resetNpc} disabled={!a.npcNicknames}>주민 별명 초기화 ({a.npcNicknames})</button>
      </div>
      {actMsg && <p className="muted">{actMsg}</p>}
      <CoinForm playerId={id} playerName={p.nickname} balance={p.coinBalance} onDone={load} />
      <MailForm playerId={id} balance={p.coinBalance} onDone={load} />
      <Sanctions playerId={id} />

      <h3>지갑 · 잔액 {bell(p.coinBalance)}</h3>
      <table>
        <tbody>
          {ledger.map((t) => <tr key={t.id}><td>{when(t.createdAt)}</td><td>{t.reasonType}</td><td className={t.amount < 0 ? 'minus' : 'plus'}>{t.amount > 0 ? '+' : ''}{bell(t.amount)}</td><td>{bell(t.balanceAfter)}</td></tr>)}
        </tbody>
      </table>
      {p.ledger.length === 0 && <p className="muted">내역이 없어요.</p>}
      {p.ledger.length > 10 && <button type="button" className="ghost" onClick={() => setAllLedger((v) => !v)}>{allLedger ? '10줄만 보기' : `${p.ledger.length}줄 모두 보기`}</button>}

      <h3>활동</h3>
      <p>오늘 받은 게임 보상: <b>{bell(p.todayGameRewards.total)}</b> ({p.todayGameRewards.count}번)</p>
      {p.records.length > 0 && (
        <table>
          <thead><tr><th>게임</th><th>코스</th><th>최고 기록</th><th>판 수</th></tr></thead>
          <tbody>{p.records.map((r, i) => <tr key={`${r.game}-${r.course}-${i}`}><td>{GAME_LABEL[r.game] || r.game}</td><td><small>{r.course || '-'}</small></td><td>{r.bestSeconds != null ? `${r.bestSeconds.toFixed(2)}초` : '-'}</td><td>{r.plays ?? '-'}</td></tr>)}</tbody>
        </table>
      )}
      <table>
        <thead><tr><th>접속 시각</th><th>머문 시간</th><th>가장 오래 있던 곳</th><th>끝난 이유</th></tr></thead>
        <tbody>
          {p.sessions.map((s) => <tr key={s.startedAt}><td>{when(s.startedAt)}</td><td>{Math.round(s.seconds / 60)}분</td><td>{placeName(s.place)}</td><td>{s.endReason ? END_LABEL[s.endReason] || s.endReason : '접속 중'}</td></tr>)}
        </tbody>
      </table>
      {p.sessions.length === 0 && <p className="muted">접속 기록이 없어요.</p>}

      <h3>신고</h3>
      <p>받은 신고 {p.reports.received}건 (처리 안 됨 {p.reports.open}) · 한 신고 {p.reports.filed}건</p>

      <h3>자산</h3>
      <p>AI 차 {a.aiCars} · 그린 차 {a.drawnCars} · 산 차 {a.boughtCars} · 집 {a.houses} · 아이템 {a.items}개</p>
      {a.drawnCars > 0 && <DrawnVehicles api={api} playerId={id} compact />}
      {a.houses > 0 && <PlacedHomes api={api} playerId={id} compact />}
    </div>
  );
}

const STORY_CHAPTERS = [
  [1, '서울 상경'],
  [2, '첫 생업'],
  [3, '첫 자동차'],
  [4, '첫 집'],
  [5, '이웃의 부탁'],
  [6, '단서 결합'],
];


function MainStoryManagement({ player, api, onDone }) {
  const story = player.mainStory;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!story) return <section className="story-admin"><h3>메인 미션 진척도 관리</h3><p className="muted">메인 스토리 진행 기록이 없습니다.</p></section>;

  const cleared = clearedChapters(story);
  const toggleChapter = (chapter) => {
    const reasonText = reason.trim();
    if (!reasonText) { setMsg('기록용 작업 사유를 입력해 주세요.'); return; }
    const on = chapter > cleared;
    const target = chapterToggleTarget(cleared, chapter);
    const what = on ? `1~${chapter}차를 깬 상태(ON)로 켤까요?\n${target === 7 ? '메인 스토리 전체 완료' : `${target}차 처음`}으로 이동해요.`
      : `${chapter}~6차를 안 깬 상태(OFF)로 끌까요?\n${chapter}차 처음으로 돌아가고, ${chapter}차부터의 완료 기록은 지워져요.`;
    const key = newKey(); // 이 확인 창 한 번 = Idempotency-Key 하나 (9번 2-c)
    if (!window.confirm(`${player.nickname} 님: ${what}\n건너뛴 차수 보상은 주지 않고, 이미 받은 보상과 자산은 유지됩니다.`)) return;
    setBusy(true); setMsg('');
    api.restartMainStory(player.id, target, reasonText, key)
      .then(() => {
        setReason('');
        setMsg(on ? `1~${chapter}차를 켰습니다.` : `${chapter}~6차를 껐습니다.`);
        return onDone?.();
      })
      .catch((e) => setMsg(why(e)))
      .finally(() => setBusy(false));
  };

  const paused = story.status === 'PAUSED';
  const toggle = () => {
    const reasonText = reason.trim();
    if (!reasonText) { setMsg('기록용 작업 사유를 입력해 주세요.'); return; }
    setBusy(true); setMsg('');
    api.setMainStoryActive(player.id, paused, reasonText)
      .then(() => { setReason(''); setMsg(paused ? '메인 미션을 켰습니다.' : '메인 미션을 껐습니다.'); return onDone?.(); })
      .catch((e) => setMsg(why(e)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="story-admin">
      <h3>메인 미션 진척도 관리</h3>
      <dl>
        <dt>현재 차수</dt><dd>{story.currentChapter}차</dd>
        <dt>현재 단계 코드</dt><dd><code>{story.currentStep}</code></dd>
        <dt>진행 상태</dt><dd><b>{story.status}</b></dd>
        <dt>도달한 최고 차수</dt><dd>{story.maxReachedChapter}차</dd>
      </dl>
      {story.status !== 'COMPLETED' && <button type="button" className={paused ? 'primary' : 'ghost'} disabled={busy} onClick={toggle}>
        {paused ? '메인 미션 켜기 (진행 재개)' : '메인 미션 끄기 (일시 정지)'}
      </button>}
      <label>작업 사유 (감사 로그 기록 필수)
        <input value={reason} maxLength={500} disabled={busy} placeholder="예: 3차 자동차 흐름 QA 재검증"
          onChange={(e) => { setReason(e.target.value); setMsg(''); }} />
      </label>
      <p className="story-cleared-now">지금: <b>{cleared === 6 ? '1~6차 모두 깸 (완료)' : cleared === 0 ? '깬 차수 없음 · 1차 진행 중' : `1~${cleared}차 깸 · ${cleared + 1}차 진행 중`}</b></p>
      <div className="story-chapter-switches" role="group" aria-label="메인 스토리 차수 ON/OFF">
        {STORY_CHAPTERS.map(([chapter, label]) => {
          const on = chapter <= cleared;
          return (
            <button key={chapter} type="button" role="switch" aria-checked={on} className={`story-switch${on ? ' on' : ''}`}
              disabled={busy} onClick={() => toggleChapter(chapter)}>
              <span className="story-switch-name"><b>{chapter}차</b> {label}</span>
              <span className="story-switch-state">{on ? 'ON · 깸' : 'OFF'}</span>
            </button>
          );
        })}
      </div>
      <small className="muted">ON = 깬 차수. 6차를 켜면 1~6차가 모두 켜지고, 2차를 끄면 2~6차가 모두 꺼져요 (2차 처음으로). 건너뛴 차수 보상은 주지 않고, 냥·보물·차량·면허·집과 보상 지급 기록은 유지됩니다.</small>
      {msg && <p role="status" className="muted">{msg}</p>}
    </section>
  );
}

const COIN_PRESETS = [1000, 5000, 10000, 50000];
const COIN_REASONS = ['점검 보상', '이벤트 보상', '오류 복구', '운영 조정'];

function CoinForm({ playerId, playerName, balance, onDone }) {
  const [mode, setMode] = useState('GRANT');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [publicReason, setPublicReason] = useState('');
  const [mail, setMail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const parsed = coinAdjustment({ mode, amount, reason, mail, publicReason });
  const n = bellValue(parsed.body?.amount);
  const current = bellValue(balance);
  const valid = !parsed.error && current + n >= 0n;
  const submit = (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (!window.confirm(`${playerName} 님에게 ${bell(n < 0n ? -n : n)} ${n > 0n ? '지급' : '회수'}할까요?\n잔액 ${bell(current)} → ${bell(current + n)}`)) return;
    setBusy(true); setMsg('');
    callOnce('POST', `/admin/players/${playerId}/coin-adjustments`, parsed.body, onceKey)
      .then((r) => { setMsg(`완료: 잔액 ${bell(r.balanceAfter)}`); setAmount(''); setReason(''); setPublicReason(''); nextKey(); onDone(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(why(err)); })
      .finally(() => setBusy(false));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>냥 지급 · 회수</h3>
      <p className="muted">한 명에게 주거나 회수해요. 모든 작업은 기록되고, 서버 한도와 중복 지급 방지가 적용돼요.</p>
      <div className="segmented" aria-label="냥 작업 선택">
        <button type="button" className={mode === 'GRANT' ? 'on' : ''} onClick={() => setMode('GRANT')}>지급</button>
        <button type="button" className={mode === 'RECLAIM' ? 'on danger-choice' : ''} onClick={() => setMode('RECLAIM')}>회수</button>
      </div>
      <div className="row">
        <label>금액<input type="text" inputMode="numeric" pattern="[0-9]+" placeholder="1인 냥" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <input placeholder="사유 (기록용, 필수)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
      <div className="preset-row" aria-label="금액 빠른 선택">
        {COIN_PRESETS.map((value) => <button type="button" className="ghost preset" key={value} onClick={() => setAmount(String(value))}>{bell(value)}</button>)}
      </div>
      <div className="preset-row" aria-label="사유 빠른 선택">
        {COIN_REASONS.map((value) => <button type="button" className="ghost preset" key={value} onClick={() => { setReason(value); setPublicReason(value); }}>{value}</button>)}
      </div>
      {n !== 0n && (
        <div className={`reward-preview ${current + n < 0n ? 'bad' : ''}`}>
          <strong>{playerName} · {n > 0n ? '지급' : '회수'} {bell(n < 0n ? -n : n)}</strong>
          <span>현재 {bell(current)} → 처리 후 {bell(current + n)}</span>
          {current + n < 0n && <span>잔액보다 많이 회수할 수 없어요.</span>}
        </div>
      )}
      <div className="row">
        <input placeholder="유저에게 보일 사유 (선택)" value={publicReason} onChange={(e) => setPublicReason(e.target.value)} maxLength={100} />
        <label className="check"><input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} /> 폰 메일로 알림</label>
        <button type="submit" className={mode === 'RECLAIM' ? 'danger' : ''} disabled={!valid || busy}>{busy ? '처리 중…' : n !== 0n ? `${bell(n < 0n ? -n : n)} ${mode === 'GRANT' ? '지급' : '회수'}` : '금액과 사유 입력'}</button>
      </div>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}

// 우편: 폰 메일 한 통 + (선택) 냥 첨부. 첨부도 signed 64-bit 문자열로 전송한다.
function MailForm({ playerId, balance, onDone }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [coin, setCoin] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const coinValid = coin === '' || /^[0-9]+$/.test(coin);
  const n = coinValid && coin !== '' ? bellValue(coin) : 0n;
  const next = bellValue(balance) + n;
  const valid = title.trim() && body.trim() && reason.trim() && coinValid && n <= 9223372036854775807n && next <= 9223372036854775807n;
  const submit = (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (!window.confirm(`우편을 보낼까요?${n > 0n ? ` 🎁 +${bell(n)} (잔액 ${bell(balance)} → ${bell(next)})` : ''}`)) return;
    setBusy(true); setMsg('');
    callOnce('POST', `/admin/players/${playerId}/mail`, { title, body, coin: n > 0n ? n.toString() : null, reason }, onceKey)
      .then(() => { setMsg('보냈어요'); setTitle(''); setBody(''); setCoin(''); setReason(''); nextKey(); onDone(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(why(err)); })
      .finally(() => setBusy(false));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>✉️ 우편 보내기</h3>
      <div className="row">
        <input placeholder="제목 (40자)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
        <input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="냥 첨부 (선택)" value={coin} onChange={(e) => setCoin(e.target.value)} />
      </div>
      <textarea placeholder="내용 (300자)" value={body} onChange={(e) => setBody(e.target.value)} maxLength={300} rows={3} />
      {n > 0n && <p className="muted">잔액 {bell(balance)} → <b>{bell(next)}</b></p>}
      <div className="row">
        <input placeholder="사유 (기록용, 필수)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        <button type="submit" disabled={!valid || busy}>{busy ? '보내는 중…' : '보내기'}</button>
      </div>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}

const DURATIONS = [['60', '1시간'], ['1440', '1일'], ['10080', '7일'], ['43200', '30일'], ['', '영구']];
const SANCTION_LABEL = { WARNING: '경고', CHAT_MUTE: '채팅 금지', GAME_BAN: '이용 정지' };

function Sanctions({ playerId }) {
  const [list, setList] = useState([]);
  const [type, setType] = useState('CHAT_MUTE');
  const [minutes, setMinutes] = useState('60');
  const [reason, setReason] = useState('');
  const [publicReason, setPublicReason] = useState('');
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const load = useCallback(() => {
    call('GET', `/admin/players/${playerId}/sanctions`).then((r) => setList(r.sanctions)).catch((e) => setMsg(why(e)));
  }, [playerId]);
  useEffect(load, [load]);
  const submit = (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    const span = type === 'WARNING' ? '' : ` (${DURATIONS.find(([v]) => v === minutes)?.[1]})`;
    if (!window.confirm(`${SANCTION_LABEL[type]}${span} 할까요?${type === 'GAME_BAN' ? ' 바로 접속이 끊겨요.' : ''}`)) return;
    callOnce('POST', `/admin/players/${playerId}/sanctions`, { type, durationMinutes: type === 'WARNING' || !minutes ? null : Number(minutes), reason, publicReason: publicReason || null }, onceKey)
      .then(() => { setMsg('적용했어요'); setReason(''); setPublicReason(''); nextKey(); load(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(err?.code === 'SANCTION_ALREADY_ACTIVE' ? '같은 종류의 제재가 이미 걸려 있어요 (더 길게 걸 때만 새로 발급).' : why(err)); });
  };
  const revoke = (s) => {
    const why_ = window.prompt('해제 사유', '');
    if (!why_) return;
    call('POST', `/admin/sanctions/${s.id}/revoke`, { reason: why_ }).then((r) => { setMsg(doneText(r, '해제했어요')); load(); }).catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>제재</h3>
      <div className="row">
        <span className="muted">채팅 금지 빠르게:</span>
        {[['60', '1시간'], ['1440', '1일'], ['10080', '7일']].map(([v, l]) => (
          <button key={v} type="button" className={type === 'CHAT_MUTE' && minutes === v ? '' : 'ghost'} onClick={() => { setType('CHAT_MUTE'); setMinutes(v); }}>{l}</button>
        ))}
        <button type="button" className={type === 'WARNING' ? '' : 'ghost'} onClick={() => setType('WARNING')}>경고</button>
      </div>
      <div className="row">
        <select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(SANCTION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {type !== 'WARNING' && <select value={minutes} onChange={(e) => setMinutes(e.target.value)}>{DURATIONS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select>}
        <input placeholder="사유 (기록용, 필수)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
      <div className="row">
        <input placeholder="유저에게 보일 사유 (선택)" value={publicReason} onChange={(e) => setPublicReason(e.target.value)} maxLength={200} />
        <button type="submit" disabled={!reason.trim()}>적용</button>
      </div>
      {msg && <p className="muted">{msg}</p>}
      <table>
        <tbody>
          {list.map((s) => (
            <tr key={s.id}>
              <td>{SANCTION_LABEL[s.type]}</td><td>{when(s.startsAt)} ~ {s.endsAt ? when(s.endsAt) : s.type === 'WARNING' ? '' : '영구'}</td>
              <td>{s.reason}<br /><small>{s.issuedBy}</small></td>
              <td>{s.revokedAt ? `해제 (${s.revokedBy})` : s.active ? <button type="button" className="ghost" onClick={() => revoke(s)}>해제</button> : '끝남'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </form>
  );
}

// ---------- 공지 · 점검 ----------

function Notices() {
  const [list, setList] = useState([]);
  const [maint, setMaint] = useState([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call('GET', '/admin/announcements').then((r) => setList(r.announcements)).catch((e) => setError(why(e)));
    call('GET', '/admin/maintenance').then((r) => setMaint(r.maintenance)).catch((e) => setError(why(e)));
  }, []);
  useEffect(load, [load]);
  const act = (p) => p.then(load).catch((e) => setError(why(e)));
  const open = maint.find((m) => !m.endedAt);
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="split">
        <AnnounceForm onDone={load} />
        <MaintenanceForm open={open} onDone={load} act={act} />
      </div>
      <h3>최근 공지</h3>
      <table>
        <thead><tr><th>종류</th><th>제목</th><th>기간</th><th>상태</th><th /></tr></thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id}>
              <td>{a.kind}</td><td>{a.title}<br /><small>{a.body}</small></td><td>{when(a.startsAt)} ~ {when(a.endsAt)}</td>
              <td>{a.cancelledAt ? '내림' : '게시'}</td>
              <td>{!a.cancelledAt && a.kind === 'BANNER' && <button type="button" className="ghost" onClick={() => { const reason = askReason(`'${a.title}' 배너 내리기`); if (reason) act(call('POST', `/admin/announcements/${a.id}/cancel`, { reason })); }}>내리기</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>점검 기록</h3>
      <table>
        <thead><tr><th>기간 (예상)</th><th>안내</th><th>자동 종료</th><th>상태</th><th>끝난 시각</th></tr></thead>
        <tbody>{maint.map((m) => (
          <tr key={m.id}>
            <td>{when(m.startsAt)} ~ {when(m.endsAt)}</td><td>{m.message}</td><td>{m.autoEnd ? '예' : '손으로만'}</td>
            <td>{!m.endedAt && m.active ? '🔴 ' : ''}{maintenanceEndText(m)}</td><td>{m.endedAt ? when(m.endedAt) : ''}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function AnnounceForm({ onDone }) {
  const [kind, setKind] = useState('TOAST');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const submit = (e) => {
    e.preventDefault();
    if (!title.trim() || !window.confirm(`${kind === 'TOAST' ? '지금 접속한 모두에게' : '배너로'} 보낼까요?`)) return;
    callOnce('POST', '/admin/announcements', { kind, title, body, endsAt: endsAt ? new Date(endsAt).toISOString() : null }, onceKey)
      .then(() => { setMsg('보냈어요'); setTitle(''); setBody(''); nextKey(); onDone(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(why(err)); });
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>📢 공지 보내기</h3>
      <div className="row">
        <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="TOAST">한 번 알림</option><option value="BANNER">위 띠 배너</option></select>
        <input placeholder="제목 (40자)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
      </div>
      <input placeholder="내용 (200자, 선택)" value={body} onChange={(e) => setBody(e.target.value)} maxLength={200} />
      {kind === 'BANNER' && <label>끝나는 시각 (선택)<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>}
      <button type="submit">보내기</button>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}

function MaintenanceForm({ open, onDone, act }) {
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [autoEnd, setAutoEnd] = useState(true);
  const [extendTo, setExtendTo] = useState('');
  const [message, setMessage] = useState('동글스울 점검 중이에요. 잠시 뒤에 다시 들어와 주세요.');
  const [msg, setMsg] = useState('');
  if (open) {
    return (
      <div className="card warn">
        <h3>🛠️ {open.active ? '점검 진행 중' : '점검 예약됨'}</h3>
        <p>{when(open.startsAt)} ~ {when(open.endsAt)} (예상){open.autoEnd ? ' — 예상 종료에 자동으로 끝나요' : ' — 손으로 끝내야 해요'}</p>
        <p>{open.message}</p>
        <div className="row">
          <input type="datetime-local" value={extendTo} onChange={(e) => setExtendTo(e.target.value)} aria-label="새 예상 종료" />
          <button type="button" className="ghost" disabled={!extendTo} onClick={() => {
            const reason = askReason('점검 연장 (24시간 이내)');
            if (reason) act(call('POST', `/admin/maintenance/${open.id}/extend`, { endsAt: new Date(extendTo).toISOString(), reason }).then(() => setExtendTo('')));
          }}>연장</button>
        </div>
        <button type="button" onClick={() => { const reason = askReason(open.active ? '점검 끝 (유저를 다시 들여보내요)' : '점검 예약 취소'); if (reason) act(call('POST', `/admin/maintenance/${open.id}/end`, { reason })); }}>
          {open.active ? '점검 끝' : '예약 취소'}
        </button>
      </div>
    );
  }
  const submit = (e) => {
    e.preventDefault();
    if (!endsAt || !window.confirm(startsAt ? '점검을 예약할까요?' : '지금 바로 점검을 시작할까요? 관리자 빼고 모두 내보내져요.')) return;
    call('POST', '/admin/maintenance', { startsAt: startsAt ? new Date(startsAt).toISOString() : null, endsAt: new Date(endsAt).toISOString(), message, autoEnd })
      .then(() => { setMsg(''); onDone(); })
      .catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>🛠️ 점검</h3>
      <label>시작 (비우면 지금)<input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
      <label>예상 종료 (필수)<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
      <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />
      <label className="row"><input type="checkbox" checked={autoEnd} onChange={(e) => setAutoEnd(e.target.checked)} /> 예상 종료에 자동으로 끝내기 (끄면 &quot;점검 끝&quot; 을 눌러야 풀려요 — 배포가 길어질 때)</label>
      <p className="muted">시작 30 · 10 · 1분 전에 자동으로 알려요. 진행 중에 예상 종료를 늦출 수 있어요 (연장).</p>
      <button type="submit">{startsAt ? '예약' : '지금 시작'}</button>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

// ---------- 감사 로그 · 운영 상태 ----------

const ACTION_LABEL = {
  COIN_ADJUST: '냥 지급 · 회수', MAIL_SEND: '우편', PLAYER_KICK: '섬에서 내보내기', NICKNAME_RESET: '닉네임 초기화', ADMIN_NICKNAME_CHANGE: '닉네임 변경',
  NPC_NICKNAMES_RESET: '주민 별명 초기화', PII_REVEAL: '로그인 아이디 보기', SANCTION_ISSUE: '제재', SANCTION_REVOKE: '제재 해제', REPORT_RESOLVE: '신고 처리', REPORT_DISMISS: '신고 기각',
  ANNOUNCE: '공지', ANNOUNCE_CANCEL: '공지 내리기', MAINTENANCE_SCHEDULE: '점검 예약', MAINTENANCE_END: '점검 끝', MAINTENANCE_EXTEND: '점검 연장',
  FEATURE_SWITCH_SET: '기능 스위치 바꾸기', FEATURE_SWITCH_RESET: '기능 스위치 기본값', BATTLE_FORCE_END: '배틀 강제 종료',
  DESIGN_MODERATE: '디자인 심사', DESIGN_TARGET_PROVISION: '디자인 대상 만들기',
  TICKET_UPDATE: 'QA 티켓 바꾸기', BETA_TESTER_SET: '베타 테스터 켜기 · 끄기', QA_TODO_RUN: 'qatodo 다시 만들기', TICKET_REPLY: '문의 공개 답장', TICKET_AUTOFIX: 'QA 자동 작업 맡김', QA_FAIL_TICKET: 'QA 실패 → 티켓',
  RACE_SEASON_CREATE: '레이스 시즌 만들기', RACE_SEASON_ACTIVATE: '레이스 시즌 켜기', RACE_SEASON_END: '레이스 시즌 끝',
  CAMPAIGN_CREATE: '보상 캠페인 만들기', CAMPAIGN_RUN: '보상 캠페인 실행', CAMPAIGN_DONE: '보상 캠페인 끝', CAMPAIGN_CANCEL: '보상 캠페인 취소',
  MAIN_STORY_MOVE: '메인 스토리 단계 이동', MAIN_STORY_REVIEW_MODE: '스토리 검토 모드 켜기 · 끄기', MAIN_STORY_REVIEW_STEP: '스토리 검토 이전 · 다음',
  SQL_CONSOLE: '읽기 전용 SQL', METRICS_REBUILD: '하루 숫자 다시 계산', DRAWN_VEHICLE_HIDE: '그린 차 숨기기', DRAWN_VEHICLE_UNHIDE: '그린 차 되돌리기',
};
const actionLabel = (a) => ACTION_LABEL[a] || a;

function Audit() {
  const [f, setF] = useState({ admin: '', target: '', action: '', from: '', to: '' });
  const [actions, setActions] = useState([]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback((filter) => {
    setError('');
    const q = new URLSearchParams({ limit: '200' });
    Object.entries(filter).forEach(([k, v]) => { if (v) q.set(k, v); });
    call('GET', `/admin/audit?${q}`).then((r) => setRows(r.actions)).catch((e) => setError(why(e)));
  }, []);
  useEffect(() => {
    load({});
    call('GET', '/admin/audit/actions').then((r) => setActions(r.actions)).catch(() => {});
  }, [load]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => { e.preventDefault(); load(f); };
  const clear = () => { const empty = { admin: '', target: '', action: '', from: '', to: '' }; setF(empty); load(empty); };
  return (
    <section>
      <form className="card inner" onSubmit={submit}>
        <div className="row">
          <input placeholder="관리자 닉네임" value={f.admin} onChange={set('admin')} />
          <input placeholder="대상 닉네임 · ID" value={f.target} onChange={set('target')} />
          <select value={f.action} onChange={set('action')}>
            <option value="">모든 종류</option>
            {actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
          </select>
        </div>
        <div className="row">
          <label className="check">언제부터 <input type="date" value={f.from} onChange={set('from')} /></label>
          <label className="check">언제까지 <input type="date" value={f.to} onChange={set('to')} /></label>
          <button type="submit">거르기</button>
          <button type="button" className="ghost" onClick={clear}>모두 보기</button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
      {!rows ? <p className="muted">불러오는 중…</p> : rows.length === 0 ? <p className="muted">기록이 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>관리자</th><th>한 일</th><th>대상</th><th>사유</th><th>내용</th><th>요청 ID</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.createdAt)}</td><td>{r.adminNickname}</td><td>{actionLabel(r.action)}</td>
                <td>{r.targetNickname || <small>{r.targetType} {r.targetId}</small>}</td>
                <td>{r.reason}</td><td><small>{JSON.stringify(r.payload)}</small></td>
                <td>{r.requestId ? <code title={r.requestId}>{String(r.requestId).slice(0, 8)}</code> : <small className="muted">-</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Ops({ onOpenTab }) {
  const [ops, setOps] = useState(null);
  const [funnel, setFunnel] = useState(null);
  const [nodes, setNodes] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    call('GET', '/admin/ops/status').then(setOps).catch((e) => setError(why(e)));
    call('GET', '/admin/analytics/funnel').then(setFunnel).catch((e) => setError(why(e)));
    call('GET', '/admin/ops/nodes').then((r) => setNodes(r.nodes)).catch(() => setNodes([]));
  }, []);
  return (
    <section>
      <OpsOverview onOpenTab={onOpenTab} battleTabReady={TABS.some(([id]) => id === 'battle')} />
      {error && <p className="error">{error}</p>}
      <FeatureSwitches />
      <h3>서버 노드 · 방 소유</h3>
      {!nodes ? <p>불러오는 중…</p> : (
        <table>
          <thead><tr><th>노드</th><th>상태</th><th>역할</th><th>색</th><th>drain</th><th>방</th><th>게임별 방 (소유)</th><th>서버 한도 (사용/한도)</th></tr></thead>
          <tbody>
            {nodes.map((n) => (
              <tr key={n.url}>
                <td>{n.url}</td>
                <td>{n.ok ? '정상' : `응답 없음${n.error ? ` (${n.error})` : ''}`}</td>
                <td>{n.roles ?? '-'}</td>
                <td>{n.color ?? '-'}</td>
                <td>{n.draining ? '중' : '-'}</td>
                <td>{n.rooms ?? '-'}</td>
                <td>{Object.entries(n.games || {}).map(([g, c]) => `${g} ${c}${n.owned?.[g] ? ` [${n.owned[g].map((id) => String(id).slice(0, 8)).join(', ')}]` : ''}`).join(' · ') || '-'}</td>
                <td>{capacityLines(n.capacity).map((l) => <div key={l.server} className={l.full ? 'error' : undefined}>{l.text}</div>)}{!n.capacity || !Object.keys(n.capacity).length ? '-' : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>AI Worker · 생성 대기열</h3>
      <pre>{ops ? JSON.stringify(ops, null, 2) : '불러오는 중…'}</pre>
      <GenerationMetrics />
      <h3>차량 생성 퍼널 (최근 7일)</h3>
      <pre>{funnel ? JSON.stringify(funnel.funnel, null, 2) : '불러오는 중…'}</pre>
    </section>
  );
}

// ---------- 주민 (NPC): 운영 화면 (docs/qa/npc-eval/stage6-*.md · 설계 14-2 11단계) ----------
//  경고 → 운영 모드(LLM · 노트만 · 대화 끔, 사유 필수 · 감사 기록) → 숫자(거르기) → 주민별 → 릴레이 PC → 대사 신고(처리)
//  시스템 프롬프트 · 비밀값 · 플레이어 대화 원문은 서버가 보내지 않는다 (신고 대사 · 사유는 저장할 때 가림)

const pct = (r) => `${Math.round(Number(r ?? 0) * 1000) / 10}%`;
const ms = (v) => (v ? `${(v / 1000).toFixed(1)}초` : '-');
const CONTROL_LABEL = { auto: '🤖 LLM 대화 (자동)', notes: '📒 노트만 (LLM 끔)', off: '⛔ 대화 끔 (고정 대사)' };
const BREAKER_LABEL = { closed: '정상', open: '멈춤 (잇단 실패)', half_open: '시험 중' };
const LEVEL_CLASS = { critical: 'error', warn: 'warn', info: 'muted' };
const RESOLUTION_LABEL = { fixed: '고침', ignored: '문제 아님', watch: '지켜봄' };

function Npc() {
  const [data, setData] = useState(null);
  const [relays, setRelays] = useState(null);
  const [reports, setReports] = useState(null);
  const [filter, setFilter] = useState({ npc: '', mode: '', hours: 24, handled: 'false' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError('');
    const q = new URLSearchParams({ hours: String(filter.hours) });
    if (filter.npc) q.set('npc', filter.npc);
    if (filter.mode) q.set('mode', filter.mode);
    call('GET', `/admin/npc/ops?${q}`).then(setData).catch((e) => setError(why(e)));
    call('GET', '/admin/npc/relays').then(setRelays).catch(() => setRelays(null));
    const r = new URLSearchParams({ limit: '100' });
    if (filter.npc) r.set('npc', filter.npc);
    if (filter.handled) r.set('handled', filter.handled);
    call('GET', `/admin/npc/reports?${r}`).then((x) => setReports(x.reports)).catch((e) => setError(why(e)));
  }, [filter]);
  useEffect(load, [load]);

  const setControl = (mode) => {
    const reason = window.prompt(`${CONTROL_LABEL[mode]} 로 바꿔요. 사유를 적어 주세요 (감사 기록에 남아요)`);
    if (!reason || reason.trim().length < 2) return;
    setBusy(true);
    call('POST', '/admin/npc/control', { mode, reason: reason.trim() }).then(load).catch((e) => setError(why(e))).finally(() => setBusy(false));
  };
  const resolve = (id, resolution) => {
    const reason = window.prompt(`'${RESOLUTION_LABEL[resolution]}' 로 처리해요. 메모를 적어 주세요 (감사 기록)`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', `/admin/npc/reports/${id}/resolve`, { resolution, reason: reason.trim() }).then(load).catch((e) => setError(why(e)));
  };

  const ops = data?.ops;
  const t = ops?.filtered || ops?.total;
  const status = data?.status;
  const npcs = ops ? Object.entries(ops.npcs) : [];
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={load}>새로고침</button>
        <select value={filter.npc} onChange={(e) => setFilter({ ...filter, npc: e.target.value })}>
          <option value="">모든 주민</option>
          {npcs.map(([c]) => <option key={c} value={c}>{c}</option>)}
          {filter.npc && !npcs.some(([c]) => c === filter.npc) && <option value={filter.npc}>{filter.npc}</option>}
        </select>
        <select value={filter.mode} onChange={(e) => setFilter({ ...filter, mode: e.target.value })}>
          <option value="">모든 모드</option><option value="llm">LLM</option><option value="notes">노트</option>
          <option value="fallback">fallback</option><option value="error">실패</option>
        </select>
        <select value={filter.hours} onChange={(e) => setFilter({ ...filter, hours: Number(e.target.value) })}>
          {[1, 6, 24].map((h) => <option key={h} value={h}>최근 {h}시간</option>)}
        </select>
        <span className="muted">서버 메모리 집계 (다시 켜면 0 부터) · 첫 답변 = 전체 응답 (스트리밍 없음)</span>
      </div>

      {data?.alerts?.length > 0 && (
        <>
          <h3>경고</h3>
          <ul>{data.alerts.map((a) => <li key={a.code} className={LEVEL_CLASS[a.level]}><b>{a.code}</b> {a.message}</li>)}</ul>
        </>
      )}

      {status && (
        <>
          <h3>운영 모드</h3>
          <p>지금: <b>{CONTROL_LABEL[status.control]}</b> · LLM 차단기 {BREAKER_LABEL[status.breaker] || status.breaker}
            {status.breakerDetail?.lastOkAt && <> · 마지막 정상 LLM {when(status.breakerDetail.lastOkAt)}</>}
            {status.breakerDetail?.lastFailAt && <> · 마지막 실패 {when(status.breakerDetail.lastFailAt)} ({status.breakerDetail.lastReason})</>}</p>
          <div className="row">
            {['auto', 'notes', 'off'].map((m) => (
              <button key={m} type="button" className={m === 'off' ? 'danger' : 'ghost'} disabled={busy || status.control === m} onClick={() => setControl(m)}>
                {CONTROL_LABEL[m]}
              </button>
            ))}
          </div>
          <p className="muted">노트만: GPU · 모델 문제가 있을 때 (대화는 그 주민 노트로 계속) · 대화 끔: 대사가 위험할 때 (화면은 고정 대사, 생활 · 부탁은 그대로).
            서버를 다시 켜면 LLM 으로 돌아가요 — 오래 끄려면 NPC_ENABLED=false.</p>
          <p className="muted">모델 <code>{status.model}</code> · 대화 자리 {status.used} / {status.capacity ?? '∞'} · 줄 {status.waiting}
            {status.relayMode && <> · 릴레이 {status.relayCount}대 · 작업 줄 {status.queue} / {status.queueMax}</>}</p>
        </>
      )}

      {!t ? <p className="muted">불러오는 중…</p> : (
        <>
          <h3>숫자{ops.filtered ? ` (${filter.mode} 만)` : ''}</h3>
          <table>
            <thead><tr><th>말</th><th>LLM</th><th>노트</th><th>fallback</th><th>timeout</th><th>실패</th><th>성공률</th><th>실패율</th><th>첫 답변 p50</th><th>첫 답변 p95</th><th>전체 p95</th><th>LLM p95</th></tr></thead>
            <tbody>
              <tr><td>{t.turns}</td><td>{t.llm}</td><td>{t.notes}</td><td>{t.fallback}</td><td>{t.timeouts}</td><td>{t.errors}</td>
                <td>{pct(t.successRate)}</td><td>{pct(t.failRate)}</td><td>{ms(t.firstP50)}</td><td>{ms(t.firstP95)}</td><td>{ms(t.totalP95)}</td><td>{ms(t.llmP95)}</td></tr>
            </tbody>
          </table>
          <p className="muted">LLM 대신 노트: {Object.entries(t.llmFallback).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 실패 코드: {Object.entries(ops.errorCodes).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}
            {' '}· 최근 1시간 fallback {pct(ops.lastHour.fallbackRate)} · 마지막 LLM 대답 {when(ops.lastLlmAt)}
            {' '}· 중복 보상 {data.duplicateRewards}건</p>
          <h3>주민별</h3>
          <table>
            <thead><tr><th>주민</th><th>말</th><th>LLM</th><th>노트</th><th>fallback</th><th>실패율</th><th>p95</th><th>신고</th></tr></thead>
            <tbody>
              {npcs.sort((a, b) => b[1].failRate - a[1].failRate || b[1].fallbackRate - a[1].fallbackRate).map(([c, v]) => (
                <tr key={c} className={v.failRate > 0.05 ? 'warn' : ''}>
                  <td><button type="button" className="link" onClick={() => setFilter({ ...filter, npc: c })}>{c}</button></td>
                  <td>{v.turns}</td><td>{v.llm}</td><td>{v.notes}</td><td>{v.fallback}</td><td>{pct(v.failRate)}</td><td>{ms(v.firstP95)}</td>
                  <td>{data.reports?.[c] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {relays?.relays?.length > 0 && (
        <>
          <h3>릴레이 PC</h3>
          <table>
            <thead><tr><th>PC</th><th>하는 일</th><th>모델 (실제 판)</th><th>GPU · 메모리</th><th>자리 (대화 · 목소리)</th><th>최근 대답 · 목소리</th><th>상태</th></tr></thead>
            <tbody>
              {relays.relays.map((r) => (
                <tr key={r.name}>
                  <td><code>{r.name}</code></td><td>{r.kinds.join(' · ')}</td>
                  <td>{r.model ? <code title={r.model}>{r.model.split(':').pop()}</code> : <span className="muted">서버 기본</span>}</td>
                  <td>{r.gpu || '-'}{r.vramTotalMb ? ` · ${r.vramUsedMb}/${r.vramTotalMb}MB` : ''}</td>
                  <td>{r.slots} · {r.voiceSlots}</td>
                  <td>{r.chatMs != null ? `${(r.chatMs / 1000).toFixed(1)}초` : '-'} · {r.voiceMs != null ? `${(r.voiceMs / 1000).toFixed(1)}초` : '-'}</td>
                  <td>{r.healthy ? '좋음' : '버거움'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>대사 신고 (최근 100)</h3>
      <div className="row">
        <select value={filter.handled} onChange={(e) => setFilter({ ...filter, handled: e.target.value })}>
          <option value="false">안 본 것</option><option value="true">처리한 것</option><option value="">모두</option>
        </select>
      </div>
      {!reports ? <p className="muted">불러오는 중…</p> : reports.length === 0 ? <p className="muted">신고가 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>주민</th><th>모드</th><th>대사</th><th>노트</th><th>신고한 사람 · 까닭</th><th>처리</th></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{when(r.at)}</td><td>{r.name}</td><td>{r.mode === 'rest' ? '쉬는 모드' : '대화 모드'}</td><td>{r.speech}</td>
                <td>{r.noteId ? <code>{r.noteId}</code> : '-'}</td><td>{r.nickname}{r.reason ? <><br /><small>{r.reason}</small></> : null}</td>
                <td>{r.handledAt ? `${RESOLUTION_LABEL[r.resolution] || r.resolution} · ${when(r.handledAt)}` : (
                  <span className="row">{Object.entries(RESOLUTION_LABEL).map(([k, v]) => (
                    <button key={k} type="button" className="ghost" onClick={() => resolve(r.id, k)}>{v}</button>
                  ))}</span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <NpcVoiceLab />
    </section>
  );
}

// 6인방 목소리 시험 (4번 작업 2단계): 프로필은 GET /npcs/voices, 서버 목소리는 POST /admin/npc/voice-preview (wav)
const VOICE_SPEAKER = new NpcSpeaker();
function NpcVoiceLab() {
  const [profiles, setProfiles] = useState(null);
  const [text, setText] = useState('');
  const [clock, setClock] = useState('12:00');
  const [voices, setVoices] = useState([]);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    call('GET', '/npcs/voices').then((x) => setProfiles(x.voices)).catch((e) => setMsg(why(e)));
    const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    if (!synth) return undefined;
    const update = () => setVoices(synth.getVoices());
    update();
    synth.addEventListener?.('voiceschanged', update);
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  const minute = minuteOf(clock || '12:00');
  const browser = (code) => {
    VOICE_SPEAKER.stop();
    VOICE_SPEAKER.browserSay(text.trim() || profiles[code].sample, profileAt(profiles[code], minute, voices));
  };
  const server = (code) => {
    setMsg('');
    call('POST', '/admin/npc/voice-preview', { code, text: text.trim() || null }, undefined, 20000, { responseType: 'blob' })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = audio.onerror = () => URL.revokeObjectURL(url);
        return audio.play();
      })
      .catch((e) => setMsg(e?.status === 503 ? '서버 목소리(TTS)가 꺼져 있어요 — 브라우저로 듣기만 돼요.' : why(e)));
  };
  return (
    <>
      <h3>6인방 목소리 시험</h3>
      <p className="muted">값은 backend/src/main/resources/npc/voices.json — 듣고 거기서 고쳐요. 섬 시각을 바꾸면 서현 · 서아 브라우저 목소리가 바뀌어요.</p>
      {msg && <p className="error">{msg}</p>}
      <div className="row">
        <input value={text} maxLength={80} placeholder="읽을 문장 (비우면 주민 기본 문장)" onChange={(e) => setText(e.target.value)} style={{ minWidth: 320 }} />
        <label>섬 시각 <input type="time" value={clock} onChange={(e) => setClock(e.target.value)} /></label>
      </div>
      {!profiles ? <p className="muted">불러오는 중…</p> : (
        <table>
          <thead><tr><th>주민</th><th>서버 speed / pitch</th><th>브라우저 목소리 (지금 고른 것)</th><th>pitch / rate</th><th>듣기</th></tr></thead>
          <tbody>
            {Object.entries(profiles).map(([code, p]) => {
              const now = profileAt(p, minute, voices);
              return (
                <tr key={code}>
                  <td><code>{code}</code></td>
                  <td>{p.server.speed} / {p.server.pitch}</td>
                  <td>{now.voice ? now.voice.name : <span className="muted">못 찾음 → 첫 한국어 목소리 (원하는 것: {p.browser.prefer.join(' · ')})</span>}</td>
                  <td>{now.pitch} / {now.rate}</td>
                  <td className="row">
                    <button type="button" className="ghost" onClick={() => browser(code)}>브라우저로 듣기</button>
                    <button type="button" className="ghost" onClick={() => server(code)}>서버로 듣기</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
