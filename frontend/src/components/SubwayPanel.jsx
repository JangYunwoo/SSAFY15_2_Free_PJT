import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 지하철 2호선 노선도 (숫자키나 클릭으로 역 고르기)
export default function SubwayPanel({ engine }) {
  const { t } = useI18n();
  const sw = useUi((s) => s.subway);
  if (!sw) return null;
  return (
    <div id="subwayPanel" className="panel">
      <h2><span className="line2-badge">2</span> {t('subwayLine2')} <b>{sw.here}</b>{t('subwayStation')}</h2>
      <p className="subway-sub">{t('subwaySub')}</p>
      <div className="subway-loop">
        <div className="loop-line" />
        {sw.stops.map((s) => (
          <button key={s.id} type="button" className={`stop${s.here ? ' here' : ''}`} style={{ left: `${s.left}%`, top: `${s.top}%` }}
            disabled={s.here} onClick={() => engine.rideTo(s.id)}>
            <i /><b>{s.name}</b><small>{s.here ? t('subwayHere') : s.secs ? t('subwayRideSecs', { key: s.key, secs: s.secs }) : t('subwayMinutes', { key: s.key, minutes: s.minutes })}</small><em>{s.near}</em>
          </button>
        ))}
      </div>
      <div className="btn-row"><button type="button" className="btn" onClick={() => engine.closeSubway()}>{t('subwayClose')}</button></div>
    </div>
  );
}
