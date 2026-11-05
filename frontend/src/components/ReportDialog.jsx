import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ui, useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { NOTE_MAX, REASONS, playerReportApi } from '../api/playerReportApi.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 🚨 주민 신고 창 (server-scale-and-admin F-2). 까닭 하나 + 한 줄 설명(선택).
//  최근 채팅은 서버가 알아서 붙이고, 우리가 보낸 내용은 운영자만 봐요. 처리되면 폰 메일이 와요.
const why = (e) => (e?.status === 401 ? i18n.t('reportMembersOnly')
  : e?.status === 429 ? i18n.t('reportRateLimited')
    : localizedErrorMessage(e, i18n.t, 'reportSendFailed'));

export default function ReportDialog() {
  const target = useUi((s) => s.report);
  const { t } = useI18n();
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
      toast(r.merged ? t('reportMerged') : t('reportSent'));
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
      <h2 id="report-title">{t('reportTitle', { name: target.name || t('reportResident') })}</h2>
      {target.guest ? (
        <>
          <p>{t('reportMembersOnlyNote')}</p>
          <div className="exit-confirm-actions"><button type="button" className="btn" onClick={close}>{t('phoneClose')}</button></div>
        </>
      ) : (
        <form onSubmit={send}>
          <p>{t('reportIntro', { picked: target.messageAt ? t('reportIntroPicked') : '' })}</p>
          <div className="report-reasons" role="radiogroup" aria-label={t('reportReasons')}>
            {REASONS.map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={reason === v} className={`btn${reason === v ? ' green' : ''}`} onClick={() => setReason(v)}>{t(`reportReason${v}`) === `reportReason${v}` ? label : t(`reportReason${v}`)}</button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} rows={3} placeholder={t('reportNotePlaceholder')} aria-label={t('reportNote')} />
          <div className="exit-confirm-actions">
            <button type="button" className="btn" onClick={close}>{t('phoneCancel')}</button>
            <button type="submit" className="btn green" disabled={!reason || busy}>{busy ? t('reportSending') : t('reportSubmit')}</button>
          </div>
        </form>
      )}
    </dialog>,
    document.body,
  );
}
