import { useCallback, useEffect, useState } from 'react';
import { reviewModeSummary, reviewReasonError } from './storyReviewText.js';
import { askConfirm } from './adminDialog.js';

// 스토리 검토 모드 (문종빈/1031/2번작업-추가할일 1장): 켜진 계정은 게임 우상단 ◀ 이전 · 다음 ▶ 으로 메인 스토리를 넘긴다 (보상 없음).
// 활성 계정이면 일반 계정에도 켤 수 있다 (정지 · 탈퇴 계정 제외). 켜고 끌 때 사유 1~500자 · 감사 로그.
const why = (e) => e?.message || '요청에 실패했어요';

export default function StoryReviewMode({ player, api }) {
  const [state, setState] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api.storyReviewMode(player.id).then(setState).catch((e) => setMsg(why(e)));
  }, [api, player.id]);
  useEffect(load, [load]);
  if (!state) return msg ? <section className="story-admin"><h3>스토리 검토 모드</h3><p className="muted">{msg}</p></section> : null;

  const enabled = !!state.enabled;
  const toggle = async () => {
    const error = reviewReasonError(reason);
    if (error) { setMsg(error); return; }
    const ask = enabled ? `${player.nickname} 님의 스토리 검토 모드를 끌까요?`
      : `${player.nickname} 님의 스토리 검토 모드를 켤까요?\n게임 우상단 ◀ 이전 · 다음 ▶ 으로 메인 스토리를 넘길 수 있어요 (보상 없음 · 넘길 때마다 감사 로그).`;
    if (!(await askConfirm(ask))) return;
    setBusy(true); setMsg('');
    api.setStoryReviewMode(player.id, !enabled, reason.trim() || `스토리 검토 모드 ${enabled ? '끄기' : '켜기'}`)
      .then((r) => { setState(r); setReason(''); setMsg(r.enabled ? '검토 모드를 켰어요.' : '검토 모드를 껐어요.'); })
      .catch((e) => setMsg(why(e)))
      .finally(() => setBusy(false));
  };

  return <section className="story-admin" aria-label="스토리 검토 모드">
    <h3>스토리 검토 모드 {enabled ? <span className="role-badge">켜짐</span> : null}</h3>
    <p className="muted" role="status">{reviewModeSummary(state)}</p>
    <div className="row">
      <input value={reason} maxLength={500} disabled={busy || (!enabled && !state.allowed)} placeholder="메모 (선택)"
        aria-label="검토 모드 사유" onChange={(e) => { setReason(e.target.value); setMsg(''); }} />
      <button type="button" onClick={toggle} disabled={busy || (!enabled && !state.allowed)} aria-pressed={enabled}>
        {enabled ? '🧭 검토 모드 끄기' : '🧭 검토 모드 켜기'}
      </button>
    </div>
    {msg && <p className="muted">{msg}</p>}
  </section>;
}
