import { useCallback, useEffect, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';

// ============================================================
//  서울섬 관리자 콘솔 (/admin/) — docs/designs/admin-console.md §5
//  화면은 일단 단순하게 (디자인은 나중에). 데이터는 모두 /api/v1/admin/** 에서.
//  로그인은 게임과 같은 세션. 관리자가 아니면 403 안내.
// ============================================================

const TABS = [
  ['players', '유저'],
  ['notices', '공지 · 점검'],
  ['audit', '감사 로그'],
  ['ops', '운영 상태'],
  ['npc', '주민 (NPC)'],
];

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const bell = (n) => `${Number(n ?? 0).toLocaleString('ko-KR')}벨`;
const why = (e) => e?.message || '요청에 실패했어요';

export default function AdminApp() {
  const [gate, setGate] = useState('checking'); // checking · login · denied · ok
  const [tab, setTab] = useState('players');

  const check = useCallback(() => {
    call('GET', '/admin/audit?limit=1')
      .then(() => setGate('ok'))
      .catch((e) => setGate(e.status === 401 ? 'login' : e.status === 403 ? 'denied' : 'login'));
  }, []);
  useEffect(check, [check]);

  if (gate === 'checking') return <main className="center">확인 중…</main>;
  if (gate === 'login') return <Login onDone={check} />;
  if (gate === 'denied') return <main className="center"><h1>관리자 권한이 없어요</h1><p>관리자 계정으로 로그인해 주세요.</p><Logout onDone={() => setGate('login')} /></main>;

  return (
    <div className="admin">
      <nav>
        <h1>서울섬 관리자</h1>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
        <a href="../">← 게임으로</a>
        <Logout onDone={() => setGate('login')} />
      </nav>
      <main>
        {tab === 'players' && <Players />}
        {tab === 'notices' && <Notices />}
        {tab === 'audit' && <Audit />}
        {tab === 'ops' && <Ops />}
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
          <h1>서울섬 관리자</h1>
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
        <h1>서울섬 관리자 로그인</h1>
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

function Players() {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const search = (e) => {
    e?.preventDefault();
    setError('');
    call('GET', `/admin/players?q=${encodeURIComponent(q)}`).then((r) => setList(r.players)).catch((err) => setError(why(err)));
  };
  return (
    <section className="split">
      <div>
        <form className="row" onSubmit={search}>
          <input placeholder="닉네임 · 로그인 아이디 · 플레이어 ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit">찾기</button>
        </form>
        {error && <p className="error">{error}</p>}
        {list && list.length === 0 && <p className="muted">찾은 유저가 없어요.</p>}
        {list && list.length > 0 && (
          <table>
            <thead><tr><th>닉네임</th><th>잔액</th><th>상태</th><th>접속</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className={selected === p.id ? 'on' : ''} onClick={() => setSelected(p.id)}>
                  <td>{p.nickname}{p.role === 'ADMIN' ? ' 🛡️' : ''}</td><td>{bell(p.coinBalance)}</td><td>{p.status}</td><td>{p.online ? '🟢' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>{selected ? <PlayerDetail id={selected} /> : <p className="muted">왼쪽에서 유저를 고르세요.</p>}</div>
    </section>
  );
}

function PlayerDetail({ id }) {
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [identity, setIdentity] = useState(null);
  const load = useCallback(() => {
    setError('');
    call('GET', `/admin/players/${id}`).then(setP).catch((e) => setError(why(e)));
  }, [id]);
  useEffect(() => { setIdentity(null); load(); }, [load]);

  const reveal = () => {
    const reason = window.prompt('로그인 아이디를 보는 이유 (비우면 "CS 조회")', '') ?? null;
    if (reason === null) return;
    call('POST', `/admin/players/${id}/identity`, { reason }).then((r) => setIdentity(r.identities)).catch((e) => setError(why(e)));
  };

  if (error) return <p className="error">{error}</p>;
  if (!p) return <p className="muted">불러오는 중…</p>;
  return (
    <div className="card">
      <h2>{p.nickname} {p.online && <small>🟢 접속 중</small>}</h2>
      <dl>
        <dt>플레이어 ID</dt><dd><code>{p.id}</code></dd>
        <dt>로그인 아이디</dt>
        <dd>{identity ? identity.map((i) => `${i.provider}: ${i.loginId}`).join(', ') : <>{p.loginId} <button type="button" className="ghost" onClick={reveal}>보기</button></>}</dd>
        <dt>상태 · 권한</dt><dd>{p.status} · {p.role}</dd>
        <dt>가입</dt><dd>{when(p.createdAt)}</dd>
        <dt>잔액</dt><dd><b>{bell(p.coinBalance)}</b></dd>
      </dl>
      <CoinForm playerId={id} balance={p.coinBalance} onDone={load} />
      <Sanctions playerId={id} />
      <h3>최근 벨 내역</h3>
      <table>
        <tbody>
          {p.ledger.map((t) => <tr key={t.id}><td>{when(t.createdAt)}</td><td>{t.reasonType}</td><td className={t.amount < 0 ? 'minus' : 'plus'}>{t.amount > 0 ? '+' : ''}{bell(t.amount)}</td><td>{bell(t.balanceAfter)}</td></tr>)}
        </tbody>
      </table>
      {p.ledger.length === 0 && <p className="muted">내역이 없어요.</p>}
      <h3>최근 접속</h3>
      <table>
        <tbody>
          {p.sessions.map((s) => <tr key={s.startedAt}><td>{when(s.startedAt)}</td><td>{Math.round(s.seconds / 60)}분</td><td>{s.endReason || '접속 중'}</td></tr>)}
        </tbody>
      </table>
      {p.sessions.length === 0 && <p className="muted">접속 기록이 없어요.</p>}
    </div>
  );
}

function CoinForm({ playerId, balance, onDone }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [publicReason, setPublicReason] = useState('');
  const [mail, setMail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const n = Number(amount);
  const valid = Number.isInteger(n) && n !== 0 && reason.trim();
  const submit = (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (!window.confirm(`${n > 0 ? '+' : ''}${bell(n)} (잔액 ${bell(balance)} → ${bell(balance + n)}) 맞나요?`)) return;
    setBusy(true); setMsg('');
    call('POST', `/admin/players/${playerId}/coin-adjustments`, { amount: n, reason, mail, publicReason: publicReason || null }, newKey())
      .then((r) => { setMsg(`완료: 잔액 ${bell(r.balanceAfter)}`); setAmount(''); setReason(''); setPublicReason(''); onDone(); })
      .catch((err) => setMsg(why(err)))
      .finally(() => setBusy(false));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>벨 지급 · 회수</h3>
      <div className="row">
        <input type="number" placeholder="+지급 / -회수" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input placeholder="사유 (기록용, 필수)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
      <div className="row">
        <input placeholder="유저에게 보일 사유 (선택)" value={publicReason} onChange={(e) => setPublicReason(e.target.value)} maxLength={100} />
        <label className="check"><input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} /> 폰 메일로 알림</label>
        <button type="submit" disabled={!valid || busy}>{busy ? '처리 중…' : '적용'}</button>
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
  const load = useCallback(() => {
    call('GET', `/admin/players/${playerId}/sanctions`).then((r) => setList(r.sanctions)).catch((e) => setMsg(why(e)));
  }, [playerId]);
  useEffect(load, [load]);
  const submit = (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    const span = type === 'WARNING' ? '' : ` (${DURATIONS.find(([v]) => v === minutes)?.[1]})`;
    if (!window.confirm(`${SANCTION_LABEL[type]}${span} 할까요?${type === 'GAME_BAN' ? ' 바로 접속이 끊겨요.' : ''}`)) return;
    call('POST', `/admin/players/${playerId}/sanctions`, { type, durationMinutes: type === 'WARNING' || !minutes ? null : Number(minutes), reason, publicReason: publicReason || null })
      .then(() => { setMsg('적용했어요'); setReason(''); setPublicReason(''); load(); })
      .catch((err) => setMsg(why(err)));
  };
  const revoke = (s) => {
    const why_ = window.prompt('해제 사유', '');
    if (!why_) return;
    call('POST', `/admin/sanctions/${s.id}/revoke`, { reason: why_ }).then(load).catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>제재</h3>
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
              <td>{!a.cancelledAt && a.kind === 'BANNER' && <button type="button" className="ghost" onClick={() => act(call('POST', `/admin/announcements/${a.id}/cancel`))}>내리기</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>점검 기록</h3>
      <table>
        <tbody>{maint.map((m) => <tr key={m.id}><td>{when(m.startsAt)} ~ {when(m.endsAt)}</td><td>{m.message}</td><td>{m.endedAt ? `끝 ${when(m.endedAt)}` : m.active ? '🔴 진행 중' : '예약'}</td></tr>)}</tbody>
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
  const submit = (e) => {
    e.preventDefault();
    if (!title.trim() || !window.confirm(`${kind === 'TOAST' ? '지금 접속한 모두에게' : '배너로'} 보낼까요?`)) return;
    call('POST', '/admin/announcements', { kind, title, body, endsAt: endsAt ? new Date(endsAt).toISOString() : null })
      .then(() => { setMsg('보냈어요'); setTitle(''); setBody(''); onDone(); })
      .catch((err) => setMsg(why(err)));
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
  const [message, setMessage] = useState('서울섬 점검 중이에요. 잠시 뒤에 다시 들어와 주세요.');
  const [msg, setMsg] = useState('');
  if (open) {
    return (
      <div className="card warn">
        <h3>🛠️ {open.active ? '점검 진행 중' : '점검 예약됨'}</h3>
        <p>{when(open.startsAt)} ~ {when(open.endsAt)} (예상)</p>
        <p>{open.message}</p>
        <button type="button" onClick={() => window.confirm('점검을 끝내고 유저를 다시 들여보낼까요?') && act(call('POST', `/admin/maintenance/${open.id}/end`))}>
          {open.active ? '점검 끝' : '예약 취소'}
        </button>
      </div>
    );
  }
  const submit = (e) => {
    e.preventDefault();
    if (!endsAt || !window.confirm(startsAt ? '점검을 예약할까요?' : '지금 바로 점검을 시작할까요? 관리자 빼고 모두 내보내져요.')) return;
    call('POST', '/admin/maintenance', { startsAt: startsAt ? new Date(startsAt).toISOString() : null, endsAt: new Date(endsAt).toISOString(), message })
      .then(() => { setMsg(''); onDone(); })
      .catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>🛠️ 점검</h3>
      <label>시작 (비우면 지금)<input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
      <label>예상 종료 (필수)<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
      <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />
      <p className="muted">시작 30 · 10 · 1분 전에 자동으로 알려요. 예상 종료가 지나도 &quot;점검 끝&quot; 을 눌러야 풀려요.</p>
      <button type="submit">{startsAt ? '예약' : '지금 시작'}</button>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

// ---------- 감사 로그 · 운영 상태 ----------

function Audit() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { call('GET', '/admin/audit?limit=100').then((r) => setRows(r.actions)).catch((e) => setError(why(e))); }, []);
  if (error) return <p className="error">{error}</p>;
  if (!rows) return <p className="muted">불러오는 중…</p>;
  if (rows.length === 0) return <p className="muted">기록이 없어요.</p>;
  return (
    <table>
      <thead><tr><th>시각</th><th>관리자</th><th>행동</th><th>대상</th><th>사유</th><th>내용</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{when(r.createdAt)}</td><td>{r.adminNickname}</td><td>{r.action}</td><td><small>{r.targetType} {r.targetId}</small></td>
            <td>{r.reason}</td><td><small>{JSON.stringify(r.payload)}</small></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ops() {
  const [ops, setOps] = useState(null);
  const [funnel, setFunnel] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    call('GET', '/admin/ops/status').then(setOps).catch((e) => setError(why(e)));
    call('GET', '/admin/analytics/funnel').then(setFunnel).catch((e) => setError(why(e)));
  }, []);
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <h3>AI Worker · 생성 대기열</h3>
      <pre>{ops ? JSON.stringify(ops, null, 2) : '불러오는 중…'}</pre>
      <h3>차량 생성 퍼널 (최근 7일)</h3>
      <pre>{funnel ? JSON.stringify(funnel.funnel, null, 2) : '불러오는 중…'}</pre>
    </section>
  );
}

// ---------- 주민 (NPC): 운영 숫자 · 대사 신고 (docs/designs/npc-life-companion.md 14-2 11단계) ----------

const pct = (r) => `${Math.round(Number(r ?? 0) * 1000) / 10}%`;
const MODE_LABEL = { llm: '대화 모드 (LLM)', notes: '쉬는 모드 (노트)', act: '버튼 수락', refused: '버튼 거절', promise: '약속', play: '같이 놀기', request: '부탁', limited: '말 수 제한', error: '오류' };

function Npc() {
  const [stats, setStats] = useState(null);
  const [relays, setRelays] = useState(null);
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    call('GET', '/admin/npc/stats').then(setStats).catch((e) => setError(why(e)));
    call('GET', '/admin/npc/relays').then(setRelays).catch(() => setRelays(null));
    call('GET', '/admin/npc/reports?limit=100').then((r) => setReports(r.reports)).catch((e) => setError(why(e)));
  }, []);
  useEffect(load, [load]);
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="row"><button type="button" className="ghost" onClick={load}>새로고침</button>
        <span className="muted">최근 24시간 · 서버 메모리 집계 (서버를 다시 켜면 0 부터, npc.turn 로그와 같은 값)</span></div>
      {!stats ? <p className="muted">불러오는 중…</p> : (
        <>
          <h3>한눈에</h3>
          <table>
            <thead><tr><th>무엇</th><th>값</th><th>뜻</th></tr></thead>
            <tbody>
              <tr><td>말 수</td><td>{stats.turns}</td><td>주민에게 건 말 (대화 모드 + 쉬는 모드)</td></tr>
              <tr><td>모드 비율</td><td>대화 {stats.mode.talk} · 쉼 {stats.mode.rest} ({pct(stats.mode.talkRatio)} 대화 모드)</td><td>쉬는 모드가 많으면 GPU 릴레이가 모자람</td></tr>
              <tr><td>fallback 비율</td><td>{stats.fallback.fallback} / {stats.fallback.rest} ({pct(stats.fallback.ratio)})</td><td>쉬는 모드에서 노트를 못 찾은 말 — 노트를 더 쓸 곳 (npc.rest 로그)</td></tr>
              <tr><td>같이 하기 거절률</td><td>{stats.refusals.refused} / {stats.refusals.presses} ({pct(stats.refusals.rate)})</td><td>같이 가자 · 따라와 · 같이 놀자 버튼</td></tr>
              <tr><td>대화당 말 수</td><td>{stats.conversations.avgTurns} (대화 {stats.conversations.count}번)</td><td>같은 주민과 말 사이가 10분 넘게 비면 새 대화</td></tr>
              {relays && <tr><td>대화 자리</td><td>{relays.used} / {relays.capacity ?? '∞'} · 줄 {relays.waiting} · 릴레이 {relays.relays?.length ?? 0}대</td><td>지금 순간</td></tr>}
            </tbody>
          </table>
          <h3>거절 까닭 (조건별)</h3>
          {stats.refusals.byCondition.length === 0 ? <p className="muted">거절 없음</p> : (
            <table>
              <thead><tr><th>거절 노트</th><th>번</th><th>누른 것 중</th></tr></thead>
              <tbody>{stats.refusals.byCondition.map((c) => <tr key={c.note}><td><code>{c.note}</code></td><td>{c.count}</td><td>{pct(c.rate)}</td></tr>)}</tbody>
            </table>
          )}
          <h3>평균 지연 (모드별)</h3>
          <table>
            <thead><tr><th>모드</th><th>번</th><th>평균</th></tr></thead>
            <tbody>{Object.entries(stats.latency).map(([m, v]) => <tr key={m}><td>{MODE_LABEL[m] || m}</td><td>{v.count}</td><td>{Math.round(v.avgMs)}ms</td></tr>)}</tbody>
          </table>
          <h3>주민별 말 수</h3>
          <p className="muted">{Object.entries(stats.npcs).map(([c, n]) => `${c} ${n}`).join(' · ') || '없음'}</p>
        </>
      )}
      <h3>대사 신고 (최근 100)</h3>
      {!reports ? <p className="muted">불러오는 중…</p> : reports.length === 0 ? <p className="muted">신고가 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>주민</th><th>모드</th><th>대사</th><th>노트</th><th>신고한 사람 · 까닭</th></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{when(r.at)}</td><td>{r.name}</td><td>{r.mode === 'rest' ? '쉬는 모드' : '대화 모드'}</td><td>{r.speech}</td>
                <td>{r.noteId ? <code>{r.noteId}</code> : '-'}</td><td>{r.nickname}{r.reason ? <><br /><small>{r.reason}</small></> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
