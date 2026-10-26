import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';

// 🔑 집 초대 (서버 /spaces/{id}/invitations · /property-visits)
//  ui.homeInvite = { mode: 'make' } 내 집 안에서 코드 만들기 · 복사 · 끊기 | { mode: 'visit' } 섬 위에서 코드로 놀러 가기
//  코드는 24시간 동안 쓸 수 있고, 새로 만들면 예전 코드는 끊긴다 (서버 PropertyVisits)
export default function HomeInvitePanel({ engine }) {
  const invite = useUi((s) => s.homeInvite);
  if (!invite || !engine) return null;
  return invite.mode === 'make' ? <MakeInvite engine={engine} /> : <VisitByCode engine={engine} />;
}

const close = (engine) => { sfx.click(); engine.closeHomeInvite(); };
const until = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}까지`;
};

function useEscape(engine) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); close(engine); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);
}

function MakeInvite({ engine }) {
  const [state, setState] = useState({ busy: true });
  const alive = useRef(true);
  useEscape(engine);
  const make = async () => {
    setState({ busy: true });
    try { const r = await engine.inviteMyHome(); if (alive.current) setState({ code: r.code, expiresAt: r.expiresAt }); }
    catch (e) { if (alive.current) setState({ error: e?.message || '초대 코드를 만들지 못했어요' }); }
  };
  useEffect(() => { alive.current = true; make(); return () => { alive.current = false; }; }, []); // 열 때 한 번
  const copy = async () => {
    try { await navigator.clipboard.writeText(state.code); sfx.click(); setState((s) => ({ ...s, copied: true })); }
    catch { setState((s) => ({ ...s, copied: false, copyFailed: true })); }
  };
  const revoke = async () => {
    setState((s) => ({ ...s, busy: true }));
    try { await engine.revokeMyHomeInvites(); if (alive.current) setState({ revoked: true }); }
    catch (e) { if (alive.current) setState((s) => ({ ...s, busy: false, error: e?.message || '초대를 끊지 못했어요' })); }
  };
  return (
    <div id="homeInvite" className="panel" role="dialog" aria-label="친구 초대">
      <div className="bag-head"><b>🔑 친구 초대</b><button type="button" className="btn shop-x" onClick={() => close(engine)}>닫기</button></div>
      {state.revoked ? <p className="home-invite-note">초대를 모두 끊었어요. 받은 친구도 더는 들어올 수 없어요.</p>
        : state.code ? <>
          <p className="home-invite-note">이 코드를 친구에게 보내 주세요. 친구는 ☰ 메뉴 → <b>초대 코드로 놀러 가기</b>에 넣으면 들어와요.</p>
          <code className="home-invite-code">{state.code}</code>
          <p className="home-invite-sub">{until(state.expiresAt)} 쓸 수 있어요 · 새로 만들면 예전 코드는 끊겨요 · 친구는 구경만 할 수 있어요</p>
          {state.copyFailed && <p className="home-invite-sub">복사하지 못했어요. 코드를 길게 눌러 직접 복사해 주세요.</p>}
          <div className="btn-row">
            <button type="button" className="btn green" onClick={copy}>{state.copied ? '복사했어요' : '코드 복사'}</button>
            <button type="button" className="btn" disabled={state.busy} onClick={make}>새 코드</button>
            <button type="button" className="btn" disabled={state.busy} onClick={revoke}>초대 모두 끊기</button>
          </div>
        </>
        : state.error ? <><p className="home-invite-note">{state.error}</p><div className="btn-row"><button type="button" className="btn" onClick={make}>다시 시도</button></div></>
        : <p className="home-invite-note">초대 코드를 만드는 중…</p>}
    </div>
  );
}

function VisitByCode({ engine }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEscape(engine);
  const go = async (e) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true); setError('');
    try { await engine.visitHome(code); engine.closeHomeInvite(); }
    catch (err) { setError(err?.message || '들어가지 못했어요'); setBusy(false); }
  };
  return (
    <form id="homeInvite" className="panel" role="dialog" aria-label="초대 코드로 놀러 가기" onSubmit={go}>
      <div className="bag-head"><b>🔑 초대 코드로 놀러 가기</b><button type="button" className="btn shop-x" onClick={() => close(engine)}>닫기</button></div>
      <p className="home-invite-note">친구에게 받은 초대 코드를 넣어 주세요. 그 집에 바로 들어가요.</p>
      <input className="home-invite-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="초대 코드" aria-label="초대 코드"
        autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={64} autoFocus />
      {error && <p className="home-invite-sub" role="alert">{error}</p>}
      <div className="btn-row"><button type="submit" className="btn green" disabled={busy || !code.trim()}>{busy ? '들어가는 중…' : '놀러 가기'}</button></div>
    </form>
  );
}
