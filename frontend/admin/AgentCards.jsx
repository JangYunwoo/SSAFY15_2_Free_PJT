import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import { why } from './adminFormat.js';
import { askConfirm } from './adminDialog.js';
import { autoReason } from './adminActions.js';
import { CreateButtons, DetailPanel } from './AgentConsole.jsx';
import { cardToSql, importResultText, parseCardsInput } from './agentCardText.js';
import { nameDuty } from './agentDutyUx.js';

// ============================================================
//  에이전트 목록 · 상세 (2026-11-09)
//  목록은 이름만 (질의 한 번) — 이름을 누르면 상세 화면: 지금 상태(기존 상세) · 카드 수정(JSON) · 삭제.
//  만들기 화면 아래에는 JSON · SQL 붙여넣기로 여러 장 만들기.
// ============================================================

/** 이름만 보는 빠른 목록. 누르면 그 자리에서 상세 화면으로 */
export function AgentNameList({ onCreate, setError }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    call('GET', '/admin/agents/names', null, null, 15_000).then((r) => setList(r.agents || [])).catch((e) => setError(why(e)));
  }, [setError]);
  useEffect(load, [load]);
  // 출근 중인 사람: 출퇴근 화면과 같은 GET /admin/agents/workforce 의 onDutyIds (한 번 계산)
  const [onDutyIds, setOnDutyIds] = useState(null);
  const [notice, setNotice] = useState('');
  const loadDuty = useCallback(() => {
    call('GET', '/admin/agents/workforce', null, null, 15_000).then((w) => setOnDutyIds(new Set(w.onDutyIds || []))).catch(() => setOnDutyIds(null));
  }, []);
  useEffect(loadDuty, [loadDuty]);
  /** 이름 옆 [출근]/[퇴근]: 그 한 명만 (POST /admin/agents/duty, ID 하나). 모두 출근 · 모두 퇴근과 다름 */
  const changeDuty = (a, want) => {
    const label = want ? '출근' : '퇴근';
    setNotice(`${a.nickname} ${label} 요청 중…`);
    call('POST', '/admin/agents/duty', { playerIds: [a.playerId], onDuty: want, reason: autoReason(`${a.nickname} 한 명 ${label}`) })
      .then(() => { setNotice(`${a.nickname} 한 명만 ${label} 요청했어요 · 이름을 눌러 [운영 명령]에서 접속 여부 · 실행기 반영을 확인하세요.`); loadDuty(); })
      .catch((e) => { setNotice(''); setError(why(e)); });
  };
  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    return (list || []).filter((a) => !q || a.nickname.toLowerCase().includes(q) || a.loginId.includes(q));
  }, [list, text]);
  if (open) return <AgentDetailView item={open} setError={setError} onBack={() => { setOpen(null); load(); loadDuty(); }} />;
  return (
    <div className="agent-names">
      {onCreate && <CreateButtons onCreate={onCreate} />}
      <div className="row">
        <input aria-label="에이전트 이름 검색" placeholder="이름 검색" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="ghost" onClick={() => { load(); loadDuty(); }}>새로고침</button>
        <span className="muted">{list ? `${shown.length}명 / 전체 ${list.length}명` : '불러오는 중…'}{onDutyIds ? ` · 출근 ${onDutyIds.size}명` : ''}</span>
      </div>
      <small className="muted">이름 옆 [출근] · [퇴근]은 그 한 명만 바꿔요. 전체를 바꾸는 모두 출근 · 모두 퇴근은 [출퇴근 · 인원] 화면에 있어요.</small>
      {notice && <p role="status" className="agent-notice">{notice}</p>}
      <ul className="agent-name-list">
        {shown.map((a) => (
          <li key={a.loginId}>
            <button type="button" className="link" onClick={() => setOpen(a)}>{a.nickname}</button>
            {!a.enabled && <small className="muted"> · 꺼짐</small>}
            {!a.playerId && <small className="muted"> · 아직 입장 전</small>}
            {(() => {
              const d = nameDuty(a, onDutyIds);
              if (!d) return null;
              return <>
                {' '}<span className={`duty-chip ${d.on ? 'on' : 'off'}`}>{d.text}</span>
                {d.canToggle && <button type="button" className="ghost duty-toggle" aria-label={`${a.nickname} 한 명만 ${d.action}`} onClick={() => changeDuty(a, d.want)}>{d.action}</button>}
              </>;
            })()}
          </li>
        ))}
      </ul>
      {list && shown.length === 0 && <p className="muted">맞는 에이전트가 없어요.</p>}
    </div>
  );
}

const TABS = [['state', '지금 상태'], ['card', '카드 수정 · 삭제']];

/** 상세 화면: 지금 상태(기존 상세 패널) · 카드 수정 · 삭제 */
export function AgentDetailView({ item, onBack, setError }) {
  const [tab, setTab] = useState(item.playerId ? 'state' : 'card');
  const [row, setRow] = useState(null);
  const [nickname, setNickname] = useState(item.nickname);
  const loadRow = useCallback(() => {
    if (!item.playerId) return;
    call('GET', `/admin/agents/${item.playerId}/row`, null, null, 20_000).then(setRow).catch((e) => setError(why(e)));
  }, [item.playerId, setError]);
  useEffect(loadRow, [loadRow]);
  return (
    <section className="agent-detail-page">
      <div className="row">
        <button type="button" className="ghost" onClick={onBack}>← 목록</button>
        <h3 style={{ margin: 0 }}>{nickname}</h3>
        <small className="muted">로그인 id {item.loginId}</small>
      </div>
      <div className="row" role="tablist" aria-label="상세 화면 구분">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : 'ghost'}
          disabled={id === 'state' && !item.playerId} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'state' && (row ? <DetailPanel row={row} onClose={onBack} onChanged={loadRow} setError={setError} />
        : <p className="muted">상세 불러오는 중…</p>)}
      {tab === 'card' && <CardEditor loginId={item.loginId} setError={setError} onRenamed={setNickname} onDeleted={onBack} />}
    </section>
  );
}

/** 카드 원본(JSON)을 고쳐 저장하거나 지운다. SQL 로도 보여 준다 (복사해서 다른 서버에 넣기) */
export function CardEditor({ loginId, setError, onRenamed, onDeleted }) {
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const [showSql, setShowSql] = useState(false);
  const load = useCallback(() => {
    call('GET', `/admin/agents/cards/${encodeURIComponent(loginId)}`, null, null, 15_000)
      .then((r) => { setData(r); setText(JSON.stringify(r.card, null, 2)); }).catch((e) => setError(why(e)));
  }, [loginId, setError]);
  useEffect(load, [load]);
  const save = () => {
    setNotice('');
    const parsed = parseCardsInput(text);
    if (parsed.error) { setError(parsed.error); return; }
    if (parsed.cards.length !== 1) { setError('카드 하나만 고칠 수 있어요.'); return; }
    const reason = autoReason(`${data?.nickname} 카드 수정`);
    call('PUT', `/admin/agents/cards/${encodeURIComponent(loginId)}`, { card: parsed.cards[0], reason: reason.trim() })
      .then((r) => { setData((d) => ({ ...d, nickname: r.nickname, card: r.card })); setText(JSON.stringify(r.card, null, 2)); onRenamed?.(r.nickname);
        setNotice('저장했어요. 실행기가 15초 안에 새 카드를 읽어요.'); })
      .catch((e) => setError(why(e)));
  };
  const remove = async () => {
    if (!(await askConfirm(`${data?.nickname} 에이전트를 삭제할까요?\n카드가 지워지고 게임 계정도 닫혀요. 되돌릴 수 없어요. (지난 기록은 남아요)`, { title: '에이전트 삭제', danger: true }))) return;
    const reason = autoReason(`${data?.nickname} 에이전트 삭제`);
    call('DELETE', `/admin/agents/cards/${encodeURIComponent(loginId)}?reason=${encodeURIComponent(reason.trim())}`)
      .then(() => onDeleted?.()).catch((e) => setError(why(e)));
  };
  if (!data) return <p className="muted">카드 불러오는 중…</p>;
  return (
    <div className="card agent-card-editor">
      <p className="muted">카드 JSON 을 고친 뒤 [저장]. 검사는 새로 만들 때와 같아요. 로그인 id 는 바뀌지 않아요.</p>
      <textarea aria-label="카드 JSON" rows={18} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%', fontFamily: 'monospace' }} />
      {notice && <p role="status">{notice}</p>}
      <div className="row">
        <button type="button" onClick={save}>저장</button>
        <button type="button" className="ghost" onClick={load}>되돌리기</button>
        <button type="button" className="ghost" onClick={() => setShowSql((v) => !v)}>{showSql ? 'SQL 숨기기' : 'SQL 로 보기'}</button>
        <button type="button" className="danger" onClick={remove}>삭제</button>
      </div>
      {showSql && <textarea aria-label="카드 SQL" readOnly rows={4} value={cardToSql(data.card)} style={{ width: '100%', fontFamily: 'monospace' }} />}
    </div>
  );
}

const EXAMPLE = '[{"nickname":"새친구","gender":"f","summary":"차분한 낚시꾼","speech":"부드러운 존댓말","personalityType":"CALM","speechType":"SOFT_POLITE","stats":{"life":70,"story":40,"minigame":30,"social":40,"explore":50},"likes":["fishing"],"casino":"rarely","wish":"포근한 집"}]';

/** JSON · SQL 붙여넣기로 여러 장 만들기. 한 장씩 따로 검사 — 틀린 카드만 빠진다 */
export function AgentImport({ setError, onCreated }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const parsed = text.trim() ? parseCardsInput(text) : null;
  const submit = () => {
    if (!parsed || parsed.error) { setError(parsed?.error || 'JSON 이나 SQL 을 붙여 넣어 주세요.'); return; }
    setBusy(true); setResult(null);
    const reason = autoReason(`붙여넣기(${parsed.kind === 'sql' ? 'SQL' : 'JSON'})로 에이전트 ${parsed.cards.length}명 만들기`);
    call('POST', '/admin/agents/import', { cards: parsed.cards, reason: reason.trim() }, null, 60_000)
      .then((r) => { setResult(r); if (r.created) onCreated?.(); if (!r.failed) setText(''); })
      .catch((e) => setError(why(e))).finally(() => setBusy(false));
  };
  return (
    <details className="card agent-import" open>
      <summary>JSON · SQL 로 여러 명 만들기</summary>
      <p className="muted">카드 JSON({'{...}'} 하나 또는 [...] 여러 개)이나 <code>INSERT INTO agent_cards … VALUES (…, '{'{...}'}')</code> 문을 붙여 넣으세요.
        SQL 은 그대로 실행하지 않고 안의 카드 JSON 만 꺼내서 같은 검사를 거쳐 만들어요. 로그인 id 는 새로 정해요. 한 번에 50장까지.</p>
      <textarea aria-label="붙여 넣을 JSON 또는 SQL" rows={10} spellCheck={false} placeholder={EXAMPLE} value={text}
        onChange={(e) => { setText(e.target.value); setResult(null); }} style={{ width: '100%', fontFamily: 'monospace' }} />
      <div className="row">
        <button type="button" onClick={submit} disabled={busy || !parsed || !!parsed.error}>{busy ? '만드는 중…' : '만들기'}</button>
        <button type="button" className="ghost" onClick={() => setText(EXAMPLE)}>예시 넣기</button>
        {parsed && <span className={parsed.error ? 'error' : 'muted'}>{parsed.error || `${parsed.kind === 'sql' ? 'SQL' : 'JSON'} 에서 카드 ${parsed.cards.length}장 찾음`}</span>}
      </div>
      {result && <p role="status" className={result.failed ? 'error' : undefined}>{importResultText(result)}</p>}
    </details>
  );
}
