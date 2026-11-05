import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { i18n, useI18n } from '../i18n.js';

// 📷 폰 카메라: HUD 를 숨긴 채 걷고 시점을 돌리다가 셔터(Space)로 찰칵 → 미리 보고 내 기기에 저장
//  ui.photo = { shot: null | dataURL }
const fileName = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${i18n.t('photoFilePrefix')}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
};

export default function PhotoMode({ engine }) {
  const { t } = useI18n();
  const photo = useUi((s) => s.photo);
  if (!photo || !engine) return null;
  if (photo.shot) {
    return (
      <div id="photoMode" className="shot">
        <figure className="photo-preview panel">
          <img src={photo.shot} alt={t('photoAlt')} />
          <figcaption className="btn-row">
            <a className="btn green" href={photo.shot} download={fileName()} onClick={() => sfx.gold()}>💾 {t('photoSave')}</a>
            <button type="button" className="btn" onClick={() => engine.retakePhoto()}>{t('photoRetake')}</button>
            <button type="button" className="btn" onClick={() => engine.closePhoto()}>{t('photoExitEsc')}</button>
          </figcaption>
        </figure>
      </div>
    );
  }
  return (
    <div id="photoMode">
      <i className="photo-frame" aria-hidden="true" />
      <div className="photo-bar">
        <button type="button" className="btn" onClick={() => engine.closePhoto()}>✕ {t('photoExit')}</button>
        <button type="button" className="photo-shutter" aria-label={t('photoShutterAria')} onClick={() => engine.snapPhoto()} />
        <span className="photo-tip">{t('photoTip')}</span>
      </div>
    </div>
  );
}
