import { useUi, dismissMailPopup } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { MAIL_KINDS } from './PhoneMail.jsx';
import { useI18n } from '../i18n.js';

// ✉️ 새 메일 알림 (오른쪽 위): 메일이 오면 제목 · 내용 앞부분을 잠깐 보여 줌 (ui.mailPopups · engine 섬 소식 { t:mail })
//  아래 막대가 줄어들면 저절로 사라짐 (마우스를 올리면 멈춤) · X 로 바로 닫기 · 누르면 폰 메일함 (mail.app 이 있으면 그 앱 · 친구 소식은 친구 앱)
const SHOW_MS = 6000;

export default function MailPopups({ engine }) {
  const popups = useUi((s) => s.mailPopups);
  const firstTutorial = useUi((s) => !!s.firstTutorial); // 첫 튜토리얼 동안은 아무 알림도 안 띄움 ([넘기기] 단추를 가림)
  if (!popups.length || firstTutorial) return null;
  return (
    <div id="mailPopups" aria-live="polite">
      {popups.map(({ key, mail }) => <MailPopup key={key} id={key} mail={mail} engine={engine} />)}
    </div>
  );
}

function MailPopup({ id, mail, engine }) {
  const { t } = useI18n();
  const k = MAIL_KINDS[mail.kind] || { icon: '✉️', tone: 'pink' };
  const close = (e) => { e.stopPropagation(); sfx.click(); dismissMailPopup(id); };
  const open = () => { dismissMailPopup(id); engine?.openPhone(mail.app || 'mail'); };
  return (
    <div className={`mail-pop tone-${k.tone}`} role="status">
      <button type="button" className="mail-pop-main" onClick={open} title={mail.app === 'friends' ? t('mailPopupOpenFriends') : t('mailPopupOpenMail')}>
        <span className="mail-pop-icon" aria-hidden="true">{k.icon}</span>
        <span className="mail-pop-text">
          <b>{mail.title}</b>
          {mail.body && <small>{mail.body}</small>}
        </span>
      </button>
      <button type="button" className="mail-pop-x" onClick={close} aria-label={t('mailPopupClose')}>×</button>
      <i className="mail-pop-timer" style={{ animationDuration: `${SHOW_MS}ms` }}
        onAnimationEnd={(e) => { if (e.animationName === 'mail-pop-timer') dismissMailPopup(id); }} />
    </div>
  );
}
