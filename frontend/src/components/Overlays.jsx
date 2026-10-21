import { useUi } from '../game/ui.js';

// 알림 말풍선 · 지하철/택시 이동 화면
export default function Overlays() {
  const t = useUi((s) => s.toast);
  const tv = useUi((s) => s.travel);
  const casino = useUi((s) => s.casinoAnnouncement);
  return (
    <>
      {t && <div id="toast" key={t.id}>{t.msg}</div>}
      {casino && <div id="casinoAnnouncement" key={casino.id} role="status">🎰 {casino.name}님이 777 잭팟! {casino.payout.toLocaleString()}벨 당첨</div>}
      {tv && (
        <div id="travel" className={tv.kind === 'cab' ? 'cab' : ''}>
          <div className="travel-tunnel"><div className="travel-train"><i /><i /><i /></div></div>
          <div className="travel-text">
            {tv.kind === 'subway' && <span className="line2-badge">2</span>} {tv.title}<br /><small>{tv.sub}</small>
          </div>
        </div>
      )}
    </>
  );
}
