import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ui, useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { NOTE_MAX, REASONS, playerReportApi } from '../api/playerReportApi.js';

// 🚨 주민 신고 창 (server-scale-and-admin F-2). 까닭 하나 + 한 줄 설명(선택).
//  최근 채팅은 서버가 알아서 붙이고, 우리가 보낸 내용은 운영자만 봐요. 처리되면 폰 메일이 와요.
const why = (e) => (e?.status === 401 ? '로그인한 회원만 신고할 수 있어요'
  : e?.status === 429 ? '한 시간에 10번까지 신고할 수 있어요. 잠시 뒤에 다시 해 주세요'
    : e?.message || '신고를 보내지 못했어요');

export default function ReportDialog() {
  const target = useUi((s) => s.report);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!target) return undefined;
    setReason(''); setNote(''); setBusy(false);
    const d = ref.current;
    d?.showModal?.();
    return () => d?.close?.();
  }, [target]);

  if (!target) return null;
  const close = () => ui.set({ report: null });
  const send = async (e) => {
    e.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    try {
      const r = await playerReportApi.send({ id: target.id, reason, note, messageAt: target.messageAt });
      sfx.gold();
      toast(r.merged ? '앞서 보낸 신고에 더했어요. 운영자가 확인할게요' : '신고를 보냈어요. 처리되면 폰 메일로 알려 드릴게요');
      close();
    } catch (err) {
      sfx.miss();
      toast(why(err));
      setBusy(false);
    }
  };

  return createPortal(
    <dialog ref={ref} className="panel exit-confirm report-dialog" aria-labelledby="report-title" onCancel={(e) => { e.preventDefault(); close(); }}>
      <span className="exit-confirm-icon" aria-hidden="true">🚨</span>
      <h2 id="report-title">{target.name || '주민'} 님 신고</h2>
      {target.guest ? (
        <>
          <p>로그인한 회원만 신고할 수 있어요.</p>
          <div className="exit-confirm-actions"><button type="button" className="btn" onClick={close}>닫기</button></div>
        </>
      ) : (
        <form onSubmit={send}>
          <p>무슨 일이 있었나요? 최근 채팅은 서버가 함께 보내요{target.messageAt ? ' (고른 채팅 줄 포함)' : ''}. 운영자만 보고, 상대에게는 알리지 않아요.</p>
          <div className="report-reasons" role="radiogroup" aria-label="신고 까닭">
            {REASONS.map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={reason === v} className={`btn${reason === v ? ' green' : ''}`} onClick={() => setReason(v)}>{label}</button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} rows={3} placeholder="한 줄 설명 (선택)" aria-label="설명" />
          <div className="exit-confirm-actions">
            <button type="button" className="btn" onClick={close}>취소</button>
            <button type="submit" className="btn green" disabled={!reason || busy}>{busy ? '보내는 중…' : '신고하기'}</button>
          </div>
        </form>
      )}
    </dialog>,
    document.body,
  );
}
