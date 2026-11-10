import { Fragment, useCallback, useEffect, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { useOnceKey } from './useOnceKey.js';
import { adminApi, coinAdjustment, doneText } from './adminApi.js';
import { clearedChapters, chapterToggleTarget } from './storyChapters.js';
import { when, bell, bellValue, why, shortDate, placeName, END_LABEL, minutesSince } from './adminFormat.js';
import { useAction, autoReason } from './adminActions.js';
import { statusLabel, roleLabel, reasonTypeLabel, storyStep } from './adminWords.js';
import StoryOps from './StoryOps.jsx';
import StoryReviewMode from './StoryReviewMode.jsx';
import FishDexSwitch from './FishDexSwitch.jsx';
import OnlinePlayers from './OnlinePlayers.jsx';
import { DrawnVehicles, PlacedHomes } from './Content.jsx';
import { askText, askConfirm } from './adminDialog.js';
import { playerPageNumbers } from './playerPagination.js';
import { ACCOUNT_TABS, accountBadge, accountTabCount } from './agentAdminUx.js';

// 유저: 목록 (접속 중 거르기 포함) · 한 사람 화면 (이름표 · 메인 미션 · 냥 · 우편 · 제재)
const { callOnce } = adminApi(call, newKey);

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


const PLAYER_FILTERS = [['', '활성 계정'], ['online', '지금 접속'], ['new', '최근 7일 가입'], ['beta', '베타 테스터'], ['suspended', '정지']];
const PLAYER_SORTS = [['recent', '최근 가입순'], ['seen', '최근 접속순'], ['coin', '잔액 많은순'], ['oldest', '오래된 가입순']];

// 들어오면 실제 유저(REAL_USER)의 활성 목록 (최근 가입순 50명). AI · 관리자 · 시험 계정은 탭으로 따로 (서버가 정한 계정 유형, 닉네임으로 추정 안 함).
// 삭제 계정은 따로, 페이지를 바꿔서 본다.
export default function Players({ focus, initialFilter, api, onSelect }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState(initialFilter === 'experiment' ? 'TEST' : initialFilter === 'admin' ? 'ADMIN' : 'REAL_USER');
  const [filter, setFilter] = useState(['experiment', 'admin'].includes(initialFilter) ? '' : initialFilter || '');
  const [sort, setSort] = useState('recent');
  const [list, setList] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, totalElements: 0, totalPages: 0 });
  const [summary, setSummary] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [selected, setSelected] = useState(focus || null);
  useEffect(() => { setSelected(focus || null); }, [focus]);
  // 고르면 주소(#players/<id>)에도 남긴다 → 새로고침 · 뒤로가기
  const pick = (id) => (onSelect ? onSelect(id) : setSelected(id));
  const close = () => (onSelect ? onSelect(null) : setSelected(null));
  const [error, setError] = useState('');
  const load = useCallback((page = 1, query = q) => {
    setError('');
    const offset = (Math.max(1, page) - 1) * pagination.pageSize;
    const params = new URLSearchParams({ q: query, type: filter === 'deleted' ? 'ALL' : type, filter, sort, offset: String(offset) });
    call('GET', `/admin/players?${params}`)
      .then((r) => {
        setList(r.players);
        setPagination({ page: r.page, pageSize: r.pageSize, totalElements: r.totalElements, totalPages: r.totalPages });
        setSummary(r.summary);
        setUpdatedAt(r.updatedAt);
      })
      .catch((err) => setError(why(err)));
  }, [q, type, filter, sort, pagination.pageSize]);
  // 탭 · 거르기 · 순서가 바뀌면 바로 다시 (검색어는 [찾기]를 눌렀을 때만)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(1); }, [type, filter, sort]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) load(pagination.page); }, 10_000);
    return () => window.clearInterval(timer);
  }, [load, pagination.page]);
  const search = (e) => { e?.preventDefault(); load(1); };
  const deletedView = filter === 'deleted';
  const experimentView = !deletedView && type === 'TEST';
  const pickTab = (t) => { setType(t); if (filter === 'deleted') setFilter(''); };
  return (
    <section className="players-page">
      <div>
        <div className="player-heading">
          <div><h2>회원 현황</h2><small>{updatedAt ? `${new Date(updatedAt).toLocaleTimeString('ko-KR')} 기준 · 10초마다 갱신` : '불러오는 중'}</small></div>
          <button type="button" className="ghost refresh" onClick={() => load(pagination.page)}>새로고침</button>
        </div>
        {/* 숫자 칸 · 탭: 계정 유형별로 따로 센다 (한 계정은 한 유형에만, 삭제 계정은 따로) */}
        {summary && <div className="player-summary" aria-live="polite">
          {ACCOUNT_TABS.map((t) => <button key={t.type} type="button" className={!deletedView && type === t.type ? 'on' : ''} aria-pressed={!deletedView && type === t.type}
            onClick={() => pickTab(t.type)}><b>{accountTabCount(summary, t.type)}</b><span>{t.label}</span></button>)}
          <button type="button" className={type === 'REAL_USER' && filter === 'online' ? 'on' : ''} aria-pressed={type === 'REAL_USER' && filter === 'online'} onClick={() => { setType('REAL_USER'); setFilter('online'); }}>
            <b>{summary.onlineUsers ?? 0}</b><span>지금 접속 <small>실제 유저 · AI {summary.onlineAgents ?? 0} · 관리자 {summary.onlineAdmins ?? 0} 따로</small></span></button>
          <button type="button" className={`excluded${deletedView ? ' on' : ''}`} aria-pressed={deletedView} onClick={() => setFilter('deleted')}><b>{summary.deletedAccounts}</b><span>삭제 계정 <small>전체 기록 {summary.totalAccounts}</small></span></button>
        </div>}
        <div className="account-tabs" role="tablist" aria-label="계정 유형">
          {ACCOUNT_TABS.map((t) => <button key={t.type} type="button" role="tab" aria-selected={!deletedView && type === t.type} className={!deletedView && type === t.type ? 'on' : ''} onClick={() => pickTab(t.type)}>
            {t.label} <span>{summary ? accountTabCount(summary, t.type) : 0}</span></button>)}
          <button type="button" role="tab" aria-selected={deletedView} className={deletedView ? 'on' : ''} onClick={() => setFilter('deleted')}>삭제된 계정 <span>{summary?.deletedAccounts ?? 0}</span></button>
        </div>
        <form className="row" onSubmit={search}>
          <input placeholder="닉네임 · 섬 공개 번호 · 플레이어 ID · 로그인/GitLab 아이디" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit">찾기</button>
          {q && <button type="button" className="ghost" onClick={() => { setQ(''); load(1, ''); }}>지우기</button>}
        </form>
        <div className="row">
          {!deletedView && <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="사용 계정 필터">
            {PLAYER_FILTERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>}
          {experimentView && <span className="muted deleted-note">부하 시험 봇 · 성능 시험 계정입니다. 계정과 기록은 유지됩니다.</span>}
          {!deletedView && type === 'AI_AGENT' && <span className="muted deleted-note">AI 에이전트는 [에이전트 운영]에서 관리합니다. 실제 유저 통계 · 학습 표본에서 빠집니다.</span>}
          {deletedView && <span className="muted deleted-note">소프트 딜리트된 계정만 표시합니다.</span>}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {PLAYER_SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
        {filter === 'online' && type === 'REAL_USER' && <OnlinePlayers api={api} onOpenPlayer={pick} />}
        {error && <p className="error">{error}</p>}
        {list === null && !error && <p className="muted">불러오는 중…</p>}
        {list && list.length === 0 && <p className="muted">조건에 맞는 유저가 없어요.</p>}
        {list && list.length > 0 && (
          <div className="scroll-x"><table className="player-table">
            <thead><tr><th>닉네임</th><th>유형</th><th>잔액</th><th>가입</th><th>최근 접속</th><th>상태</th><th>접속</th><th aria-label="펼치기" /></tr></thead>
            <tbody>
              {/* 2026-11-10: 오른쪽 상세 칸 대신, 누른 줄 바로 아래에 상세를 펼친다 (하나만 열림 · 다시 누르면 접힘) */}
              {list.map((p) => (
                <Fragment key={p.id}>
                  <tr className={`clickable${selected === p.id ? ' on' : ''}`} aria-expanded={selected === p.id} onClick={() => (selected === p.id ? close() : pick(p.id))}>
                    <td className="player-name">{p.nickname}{p.betaTester ? ' 🧪' : ''}</td>
                    <td>{accountBadge(p.accountType) ? <span className={p.experimentAccount ? 'experiment-badge' : 'role-badge'}>{accountBadge(p.accountType)}</span> : <span className="muted">유저</span>}</td><td>{bell(p.coinBalance)}</td>
                    <td>{shortDate(p.createdAt)}</td><td>{shortDate(p.lastSeenAt)}</td><td>{statusLabel(p.status)}</td><td>{p.online ? '🟢' : ''}</td>
                    <td className="muted chevron" aria-hidden="true">{selected === p.id ? '▴' : '▾'}</td>
                  </tr>
                  {selected === p.id && <tr className="player-expand"><td colSpan={8}><PlayerDetail id={p.id} api={api} onClose={close} /></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
        {list && pagination.totalElements > 0 && <nav className="player-pagination" aria-label="회원 목록 페이지">
          <button type="button" className="ghost" disabled={pagination.page <= 1} onClick={() => load(pagination.page - 1)}>이전</button>
          {playerPageNumbers(pagination.page, pagination.totalPages).map((page) => (
            <button type="button" key={page} className={page === pagination.page ? 'on' : 'ghost'} aria-current={page === pagination.page ? 'page' : undefined} onClick={() => load(page)}>{page}</button>
          ))}
          <button type="button" className="ghost" disabled={pagination.page >= pagination.totalPages} onClick={() => load(pagination.page + 1)}>다음</button>
          <span>총 {pagination.totalElements.toLocaleString('ko-KR')}명</span>
        </nav>}
      </div>
      {/* 주소로 바로 연 유저가 이 쪽 목록에 없으면 목록 위에 따로 연다 */}
      {selected && list && !list.some((p) => p.id === selected) && <div className="player-expand solo"><PlayerDetail id={selected} api={api} onClose={close} /></div>}
    </section>
  );
}

const GAME_LABEL = { kart: '카트', duckboat: '오리배', f1: 'F1 랩' };

function PlayerDetail({ id, api, onClose }) {
  const [p, setP] = useState(null);
  const [view, setView] = useState('summary'); // 펼친 칸 안 탭 (요약 · 조치 · 이름표 · 스토리 · 지갑 · 활동)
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

  const reveal = async () => {
    const reason = 'CS 조회'; // 이유 입력 없음 (작업지시 6번) — 열람은 감사 기록에 남는다
    call('POST', `/admin/players/${id}/identity`, { reason }).then((r) => setIdentity(r.identities)).catch((e) => setError(why(e)));
  };
  const kick = async () => {
    const message = await askText('유저에게 보일 말 (선택, 예: 잠깐 쉬어 가세요)', '');
    if (message === null) return;
    act('지금 섬에서 내보내기', `${p.nickname} 님을 지금 섬에서 내보낼까요? 다시 들어오는 건 막지 않아요 (막으려면 이용 정지).`,
      (reason, key) => callOnce('POST', `/admin/players/${id}/kick`, { reason, message: message || null }, key)
        .then((r) => (r.changed === false ? '지금 섬에 없어요 (시도는 기록했어요).' : '섬에서 내보냈어요.')), true);
  };
  const resetNickname = () => act('닉네임 초기화', `${p.nickname} 님의 닉네임을 기본 이름(주민…)으로 바꿀까요? 유저에게 메일이 가고, 다시 로그인해야 해요.`,
    (reason, key) => callOnce('POST', `/admin/players/${id}/nickname-reset`, { reason }, key).then((r) => (r.changed ? `닉네임을 ${r.nickname} 으로 바꿨어요.` : '이미 기본 이름이에요.')));
  const resetPassword = () => act('비밀번호 초기화', `${p.nickname} 님의 비밀번호를 test1234 로 초기화할까요? 유저에게 메일이 가고, 다시 로그인한 뒤 마이페이지에서 비밀번호를 바꿔야 해요.`,
    (reason, key) => callOnce('POST', `/admin/players/${id}/password-reset`, { reason }, key).then(() => '비밀번호를 test1234 로 초기화했어요.'), true);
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
    api.setPlayerTitle(id, { title: nameOnly ? '' : titleForm.title.trim(), color: titleForm.color, colorTarget: nameOnly ? 'NAME' : titleForm.colorTarget, effect: titleForm.effect, reason: titleForm.reason.trim() || autoReason(nameOnly ? '이름 색 지정' : '칭호 지정') })
      .then(() => { setTitleForm((f) => ({ ...f, reason: '' })); load(); })
      .catch((err) => setError(why(err)));
  };
  const removeTitle = async () => {
    const reason = autoReason('칭호 해제');
    api.removePlayerTitle(id, reason).then(load).catch((err) => setError(why(err)));
  };
  const renameNickname = async (e) => {
    e.preventDefault();
    const nickname = nicknameForm.nickname.trim(), reason = nicknameForm.reason.trim() || autoReason('닉네임 변경');
    if (!nickname || nickname.length > 8) { setNicknameMsg('닉네임은 1~8글자로 써 주세요.'); return; }
    if (nickname === p.nickname) { setNicknameMsg('현재 닉네임과 같아요.'); return; }
    if (!(await askConfirm(`${p.nickname} 님의 닉네임을 ${nickname}(으)로 바꿀까요? 유저는 다시 로그인해야 해요.`))) return;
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
  const VIEWS = [['summary', '요약'], ['actions', '조치'], ['title', '이름표 · 닉네임'], ['story', '스토리'], ['wallet', '지갑 · 활동']];
  return (
    <div className="card player-detail">
      <div className="player-detail-head">
        <h2>{p.nickname} {accountBadge(p.accountType) ? <span className={p.experimentAccount ? "experiment-badge" : "role-badge"}>{accountBadge(p.accountType)}</span> : null} {live ? <small>🟢 접속 중</small> : p.online ? <small>🟡 방금까지 접속</small> : null}</h2>
        <span className="muted">잔액 {bell(p.coinBalance)} · 받은 신고 {p.reports.received}</span>
        {onClose && <button type="button" className="ghost" onClick={onClose} aria-label="상세 닫기">닫기 ✕</button>}
      </div>
      <div className="account-tabs" role="tablist" aria-label="유저 상세">
        {VIEWS.map(([v, label]) => <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>)}
      </div>
      {view === 'summary' && <div className="detail-grid">
        <div>
      <h3>지금</h3>
      {live ? (
        <dl>
          <dt>있는 곳</dt><dd>{placeName(live.place)}</dd>
          <dt>접속한 지</dt><dd>{minutesSince(live.joinedAt)}분 ({when(live.joinedAt)}부터)</dd>
          <dt>상태</dt><dd>{live.reconnecting ? '연결 다시 잇는 중' : live.away ? '💤 자리 비움' : '활동 중'}</dd>
        </dl>
      ) : <p className="muted">지금 섬에 없어요.</p>}

        </div>
        <div>
      <h3>기본</h3>
      <dl>
        <dt>플레이어 ID</dt><dd><code>{p.id}</code></dd>
        <dt>섬 공개 번호</dt><dd><code>{p.publicId || '-'}</code></dd>
        <dt>로그인 아이디</dt>
        <dd>{identity ? identity.map((i) => `${i.provider}: ${i.loginId}`).join(', ') : <>{p.loginProvider === 'GITLAB' ? 'GitLab ' : ''}{p.loginId} <button type="button" className="ghost" onClick={reveal}>보기</button></>}</dd>
        <dt>상태 · 권한</dt><dd>{statusLabel(p.status)} · {roleLabel(p.role)}{p.experimentAccount ? ' · 실험계정' : ''}{p.betaTester ? ' · 🧪 베타 테스터' : ''}{p.f1 ? ' · 🏎️ F1' : ''}</dd>
        <dt>가입</dt><dd>{when(p.createdAt)}</dd>
      </dl>

        </div>
        <div>
      <h3>신고</h3>
      <p>받은 신고 {p.reports.received}건 (처리 안 됨 {p.reports.open}) · 한 신고 {p.reports.filed}건</p>

      <h3>자산</h3>
      <p>AI 차 {a.aiCars} · 그린 차 {a.drawnCars} · 산 차 {a.boughtCars} · 집 {a.houses} · 아이템 {a.items}개</p>
      {a.drawnCars > 0 && <DrawnVehicles api={api} playerId={id} compact />}
      {a.houses > 0 && <PlacedHomes api={api} playerId={id} compact />}
        </div>
      </div>}
      {view === 'actions' && <div>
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

      </div>}
      {view === 'title' && <div className="detail-grid two">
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
          <input value={titleForm.title} maxLength={20} required onChange={(e) => setTitleForm({ ...titleForm, title: e.target.value })} placeholder="예: 동글서울 개척자" />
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
          <input value={titleForm.reason} onChange={(e) => setTitleForm({ ...titleForm, reason: e.target.value })} placeholder="메모 (선택)" />
        </label>
        <div className="title-actions">
          <button type="submit">{p.customTitle ? '꾸미기 저장' : '꾸미기 적용'}</button>
          {p.customTitle && <button type="button" className="danger" onClick={removeTitle}>꾸미기 해제</button>}
        </div>
      </form>

      <form className="nickname-form" onSubmit={renameNickname}>
        <h3>닉네임 변경</h3>
        <label>새 닉네임 (1~8글자)
          <input value={nicknameForm.nickname} maxLength={8} required disabled={nicknameBusy}
            onChange={(e) => { setNicknameForm({ ...nicknameForm, nickname: e.target.value }); setNicknameMsg(''); }} />
        </label>
        <label>메모 (선택)
          <input value={nicknameForm.reason} disabled={nicknameBusy} placeholder="메모 (선택)"
            onChange={(e) => { setNicknameForm({ ...nicknameForm, reason: e.target.value }); setNicknameMsg(''); }} />
        </label>
        <label>유저에게 보일 사유 (선택)
          <input value={nicknameForm.message} maxLength={100} disabled={nicknameBusy} placeholder="우편에 함께 보여요"
            onChange={(e) => setNicknameForm({ ...nicknameForm, message: e.target.value })} />
        </label>
        <button type="submit" disabled={nicknameBusy}>{nicknameBusy ? '바꾸는 중…' : '닉네임 변경'}</button>
        {nicknameMsg && <p className="muted" role="status">{nicknameMsg}</p>}
      </form>

      </div>}
      {view === 'story' && <div>
      <MainStoryManagement key={p.id} player={p} api={api} onDone={load} />
      {p.mainStory && <StoryOps key={`ops-${p.id}`} player={p} api={api} onDone={load} />}
      <StoryReviewMode key={`review-${p.id}`} player={p} api={api} />
      <FishDexSwitch key={`fishdex-${p.id}`} player={p} />

      </div>}
      {view === 'wallet' && <div className="detail-grid two">
        <div>
      <h3>지갑 · 잔액 {bell(p.coinBalance)}</h3>
      <table>
        <tbody>
          {ledger.map((t) => <tr key={t.id}><td>{when(t.createdAt)}</td><td>{reasonTypeLabel(t.reasonType)}</td><td className={t.amount < 0 ? 'minus' : 'plus'}>{t.amount > 0 ? '+' : ''}{bell(t.amount)}</td><td>{bell(t.balanceAfter)}</td></tr>)}
        </tbody>
      </table>
      {p.ledger.length === 0 && <p className="muted">내역이 없어요.</p>}
      {p.ledger.length > 10 && <button type="button" className="ghost" onClick={() => setAllLedger((v) => !v)}>{allLedger ? '10줄만 보기' : `${p.ledger.length}줄 모두 보기`}</button>}

        </div>
        <div>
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

        </div>
      </div>}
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
  const toggleChapter = async (chapter) => {
    const reasonText = reason.trim() || autoReason(`메인 미션 ${chapter}차 ${chapter > cleared ? '켜기' : '끄기'}`);
    const on = chapter > cleared;
    const target = chapterToggleTarget(cleared, chapter);
    const what = on ? `1~${chapter}차를 깬 상태(ON)로 켤까요?\n${target === 7 ? '메인 스토리 전체 완료' : `${target}차 처음`}으로 이동해요.`
      : `${chapter}~6차를 안 깬 상태(OFF)로 끌까요?\n${chapter}차 처음으로 돌아가고, ${chapter}차부터의 완료 기록은 지워져요.`;
    const key = newKey(); // 이 확인 창 한 번 = Idempotency-Key 하나 (9번 2-c)
    if (!(await askConfirm(`${player.nickname} 님: ${what}\n건너뛴 차수 보상은 주지 않고, 이미 받은 보상과 자산은 유지됩니다.`))) return;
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
    const reasonText = reason.trim() || autoReason(paused ? '메인 미션 켜기' : '메인 미션 끄기');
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
        <dt>현재 단계</dt><dd>{storyStep(story.currentStep)} <small className="muted"><code>{story.currentStep}</code></small></dd>
        <dt>진행 상태</dt><dd><b>{statusLabel(story.status)}</b></dd>
        <dt>도달한 최고 차수</dt><dd>{story.maxReachedChapter}차</dd>
      </dl>
      {story.status !== 'COMPLETED' && <button type="button" className={paused ? 'primary' : 'ghost'} disabled={busy} onClick={toggle}>
        {paused ? '메인 미션 켜기 (진행 재개)' : '메인 미션 끄기 (일시 정지)'}
      </button>}
      <label>메모 (선택 · 비우면 작업 이름이 기록돼요)
        <input value={reason} maxLength={500} disabled={busy} placeholder="메모 (선택)"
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
  const submit = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (!(await askConfirm(`${playerName} 님에게 ${bell(n < 0n ? -n : n)} ${n > 0n ? '지급' : '회수'}할까요?\n잔액 ${bell(current)} → ${bell(current + n)}`, { danger: true, twice: true, confirmText: n > 0n ? '지급' : '회수' }))) return;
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
        <input placeholder="메모 (선택)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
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
  const valid = title.trim() && body.trim() && coinValid && n <= 9223372036854775807n && next <= 9223372036854775807n;
  const submit = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (!(await askConfirm(`우편을 보낼까요?${n > 0n ? ` 🎁 +${bell(n)} (잔액 ${bell(balance)} → ${bell(next)})` : ''}`))) return;
    setBusy(true); setMsg('');
    callOnce('POST', `/admin/players/${playerId}/mail`, { title, body, coin: n > 0n ? n.toString() : null, reason: reason.trim() || autoReason('편지 보내기') }, onceKey)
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
        <input placeholder="메모 (선택)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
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
  const submit = async (e) => {
    e.preventDefault();
    const span = type === 'WARNING' ? '' : ` (${DURATIONS.find(([v]) => v === minutes)?.[1]})`;
    if (!(await askConfirm(`${SANCTION_LABEL[type]}${span} 할까요?${type === 'GAME_BAN' ? ' 바로 접속이 끊겨요.' : ''}`, { danger: true, twice: true, confirmText: '제재 적용' }))) return;
    callOnce('POST', `/admin/players/${playerId}/sanctions`, { type, durationMinutes: type === 'WARNING' || !minutes ? null : Number(minutes), reason: reason.trim() || autoReason(`${SANCTION_LABEL[type]} 제재`), publicReason: publicReason || null }, onceKey)
      .then(() => { setMsg('적용했어요'); setReason(''); setPublicReason(''); nextKey(); load(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(err?.code === 'SANCTION_ALREADY_ACTIVE' ? '같은 종류의 제재가 이미 걸려 있어요 (더 길게 걸 때만 새로 발급).' : why(err)); });
  };
  const revoke = async (s) => {
    if (!(await askConfirm('이 제재를 해제할까요?', { title: '제재 해제', danger: true }))) return;
    const why_ = autoReason('제재 해제');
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
        <input placeholder="메모 (선택)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
      <div className="row">
        <input placeholder="유저에게 보일 사유 (선택)" value={publicReason} onChange={(e) => setPublicReason(e.target.value)} maxLength={200} />
        <button type="submit">적용</button>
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

