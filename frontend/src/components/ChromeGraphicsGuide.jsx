import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n.js';
import { needsChromeGraphicsGuide } from '../lib/chromeGraphicsAcceleration.js';

const settingsAddress = 'chrome://settings/system';

export default function ChromeGraphicsGuide() {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    if (!needsChromeGraphicsGuide(navigator, () => document.createElement('canvas'))) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(settingsAddress);
      setCopyStatus('graphicsGuideCopied');
    } catch {
      setCopyStatus('graphicsGuideCopyFailed');
    }
  }

  return (
    <dialog ref={dialogRef} className="panel exit-confirm graphics-guide" aria-labelledby="graphics-guide-title"
      aria-describedby="graphics-guide-description" onKeyDown={(event) => event.stopPropagation()}>
      <h2 id="graphics-guide-title">{t('graphicsGuideTitle')}</h2>
      <p id="graphics-guide-description">{t('graphicsGuideDescription')}</p>
      <ol>
        <li>{t('graphicsGuideOpen')} <code>{settingsAddress}</code></li>
        <li>{t('graphicsGuideEnable')}</li>
        <li>{t('graphicsGuideRestart')}</li>
      </ol>
      <form method="dialog" className="exit-confirm-actions">
        <button type="submit" className="btn">{t('graphicsGuideClose')}</button>
        <button type="button" className="btn green" onClick={copyAddress}>{t('graphicsGuideCopy')}</button>
      </form>
      <div className="graphics-guide-status" role="status">{copyStatus && t(copyStatus)}</div>
    </dialog>
  );
}
