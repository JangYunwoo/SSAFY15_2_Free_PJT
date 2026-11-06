import { useEffect, useState } from 'react';
import { ui, useUi, toast } from '../game/ui.js';
import { call, FEATURE_DISABLED_EVENT } from '../api/v1.js';
import { useI18n } from '../i18n.js';

// 운영 상태: 화면 위 공지 띠(배너) · 점검 화면
//  - 처음 열 때와 1분마다 GET /api/v1/status, 섬 소식(banner · maintenance)이 오면 바로 바뀜
//  - 점검이 끝나면 새로고침해서 다시 들어감
const POLL = 60_000;

export default function ServerStatus() {
  const { t: tr, formatDate } = useI18n();
  const banner = useUi((s) => s.banner);
  const maintenance = useUi((s) => s.maintenance);
  const [, tick] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => call('GET', '/status').then((s) => {
      if (!alive) return;
      const was = ui.get().maintenance;
      const now = s?.maintenance?.active ? s.maintenance : null;
      ui.set({ banner: s?.banner || null, maintenance: now });
      if (was && !now) location.reload();
    }).catch(() => {});
    load();
    const t = setInterval(load, POLL);
    const onMaintenance = () => load();
    // 기능 스위치로 막힌 요청: 서버 안내문 그대로 (9번 2-d)
    const onFeatureDisabled = (e) => { if (e?.detail?.message) toast(e.detail.message, 3500); };
    window.addEventListener('seoulisland:maintenance', onMaintenance);
    window.addEventListener(FEATURE_DISABLED_EVENT, onFeatureDisabled);
    return () => {
      alive = false; clearInterval(t);
      window.removeEventListener('seoulisland:maintenance', onMaintenance);
      window.removeEventListener(FEATURE_DISABLED_EVENT, onFeatureDisabled);
    };
  }, []);

  // 배너 끝나는 시각이 지나면 숨김
  useEffect(() => {
    if (!banner?.endsAt) return undefined;
    const left = Date.parse(banner.endsAt) - Date.now();
    if (left <= 0) return undefined;
    const t = setTimeout(() => tick((n) => n + 1), Math.min(left + 500, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [banner]);

  const showBanner = banner && (!banner.endsAt || Date.parse(banner.endsAt) > Date.now());
  return (
    <>
      {showBanner && (
        <div id="noticeBanner" role="status">
          <b>📢 {banner.title}</b>{banner.body ? <span> · {banner.body}</span> : null}
        </div>
      )}
      {maintenance && (
        <div id="maintenancePanel" role="alertdialog" aria-labelledby="maintenanceTitle">
          <div className="panel">
            <h2 id="maintenanceTitle">{tr('serverMaintenanceTitle')}</h2>
            <p>{maintenance.message}</p>
            {maintenance.endsAt && (
              <p className="hint">{tr('serverMaintenanceEnds', { time: formatDate(new Date(maintenance.endsAt), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</p>
            )}
            <p className="hint">{tr('serverMaintenanceAuto')}</p>
          </div>
        </div>
      )}
    </>
  );
}
