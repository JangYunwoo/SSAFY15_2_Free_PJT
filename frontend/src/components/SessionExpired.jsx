import { useEffect } from 'react';
import { ui, useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { useI18n } from '../i18n.js';

// 로그인 만료 또는 중복 탭 종료: 중복 탭에서는 안내를 닫고 계속 플레이할 수 없다.
// 다시 로그인 → 시작 화면의 로그인 화면 (ui.titleView = 'login')
export default function SessionExpired({ engine }) {
  const { t } = useI18n();
  const open = useUi((s) => s.authExpired);
  useEffect(() => { if (open) sfx.miss(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const overlay = document.getElementById('expiredOverlay');
    if (!overlay) return;
    const siblings = [...overlay.parentElement.children].filter((node) => node !== overlay);
    const wasInert = siblings.map((node) => node.inert);
    siblings.forEach((node) => { node.inert = true; });
    return () => siblings.forEach((node, index) => { node.inert = wasInert[index]; });
  }, [open]);
  if (!open || !engine) return null;
  return <SessionExpiredView open={open} engine={engine} t={t} />;
}

export function SessionExpiredView({ open, engine, t }) {
  const duplicate = open === 'duplicate';
  const later = () => { sfx.click(); ui.set({ authExpired: false }); };
  const relogin = () => {
    ui.set({ authExpired: false, titleView: 'login' });
    if (ui.get().mode === 'title') sfx.click(); else engine.toTitle();
  };
  return (
    <div id="expiredOverlay" onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
      <div id="expiredPanel" className="panel" role="alertdialog" aria-modal="true" aria-labelledby="expiredTitle" aria-describedby="expiredText">
        <h2 id="expiredTitle">{t(duplicate ? 'sessionDuplicateTitle' : 'sessionExpiredTitle')}</h2>
        <p id="expiredText">{t(duplicate ? 'sessionDuplicateText' : 'sessionExpiredText')}</p>
        <div className="btn-row">
          {!duplicate && <button type="button" className="btn" onClick={later}>{t('sessionLater')}</button>}
          <button type="button" className="btn green" onClick={relogin} autoFocus>{t(duplicate ? 'sessionLoginScreen' : 'sessionRelogin')}</button>
        </div>
      </div>
    </div>
  );
}
