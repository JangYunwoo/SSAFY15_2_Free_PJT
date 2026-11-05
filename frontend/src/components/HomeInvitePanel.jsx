import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// 🔑 집 초대 (서버 /spaces/{id}/invitations)
//  ui.homeInvite = { mode: 'make' } 내 집 안에서 코드 만들기 · 복사 · 끊기 — 메인 스토리 카드 '집 초대 준비하기'에서만 엶
//  집(단독주택 · 세대)은 누구나 문 앞에서 들어가 구경하므로 메뉴의 친구 초대 · 코드로 놀러 가기는 없앰
//  코드는 24시간 동안 쓸 수 있고, 새로 만들면 예전 코드는 끊긴다 (서버 PropertyVisits)
export default function HomeInvitePanel({ engine }) {
  const invite = useUi((s) => s.homeInvite);
  if (!invite || !engine) return null;
  return invite.mode === 'make' ? <MakeInvite engine={engine} /> : null;
}

const close = (engine) => { sfx.click(); engine.closeHomeInvite(); };
const until = (iso, t) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : t('phoneInviteUntil', { month: d.getMonth() + 1, day: d.getDate(), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
};

function useEscape(engine) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); close(engine); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);
}

function MakeInvite({ engine }) {
  const { t } = useI18n();
  const [state, setState] = useState({ busy: true });
  const alive = useRef(true);
  useEscape(engine);
  const make = async () => {
    setState({ busy: true });
    try { const r = await engine.inviteMyHome(); if (alive.current) setState({ code: r.code, expiresAt: r.expiresAt }); }
    catch (e) { if (alive.current) setState({ error: localizedErrorMessage(e, t, 'phoneInviteMakeFailed') }); }
  };
  useEffect(() => { alive.current = true; make(); return () => { alive.current = false; }; }, []); // 열 때 한 번
  const copy = async () => {
    try { await navigator.clipboard.writeText(state.code); sfx.click(); setState((s) => ({ ...s, copied: true })); }
    catch { setState((s) => ({ ...s, copied: false, copyFailed: true })); }
  };
  const revoke = async () => {
    setState((s) => ({ ...s, busy: true }));
    try { await engine.revokeMyHomeInvites(); if (alive.current) setState({ revoked: true }); }
    catch (e) { if (alive.current) setState((s) => ({ ...s, busy: false, error: localizedErrorMessage(e, t, 'phoneInviteRevokeFailed') })); }
  };
  return (
    <div id="homeInvite" className="panel" role="dialog" aria-label={t('phoneInviteTitle')}>
      <div className="bag-head"><b>🔑 {t('phoneInviteTitle')}</b><button type="button" className="btn shop-x" onClick={() => close(engine)}>{t('phoneClose')}</button></div>
      {state.revoked ? <p className="home-invite-note">{t('phoneInviteRevoked')}</p>
        : state.code ? <>
          <p className="home-invite-note">{t('phoneInviteReady')}</p>
          <code className="home-invite-code">{state.code}</code>
          <p className="home-invite-sub">{t('phoneInviteValid', { until: until(state.expiresAt, t) })}</p>
          {state.copyFailed && <p className="home-invite-sub">{t('phoneInviteCopyFailed')}</p>}
          <div className="btn-row">
            <button type="button" className="btn green" onClick={copy}>{state.copied ? t('phoneInviteCopied') : t('phoneInviteCopy')}</button>
            <button type="button" className="btn" disabled={state.busy} onClick={make}>{t('phoneInviteNewCode')}</button>
            <button type="button" className="btn" disabled={state.busy} onClick={revoke}>{t('phoneInviteRevokeAll')}</button>
          </div>
        </>
        : state.error ? <><p className="home-invite-note">{state.error}</p><div className="btn-row"><button type="button" className="btn" onClick={make}>{t('phoneInviteRetry')}</button></div></>
        : <p className="home-invite-note">{t('phoneInviteMaking')}</p>}
    </div>
  );
}
