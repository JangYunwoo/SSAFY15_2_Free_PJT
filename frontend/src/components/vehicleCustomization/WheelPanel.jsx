import { useI18n } from '../../i18n.js';

// 바퀴: 지금은 차종마다 정해진 안정적인 기본 바퀴 하나 (고르는 자리만 먼저 둔다)
//  바퀴 모양은 속도 · 충돌 크기 · 좌석 위치를 바꾸지 않는다
export default function WheelPanel() {
  const { t } = useI18n();
  return (
    <section className="vc-section" aria-label={t('vehicleWheels')}>
      <h3>{t('vehicleWheels')}</h3>
      <div className="vc-row" role="radiogroup" aria-label={t('vehicleWheelStyle')}>
        <button type="button" role="radio" aria-checked="true" className="btn green">✓ {t('vehicleDefaultWheels')}</button>
      </div>
      <small className="garage-note">{t('vehicleWheelsHelp')}</small>
    </section>
  );
}
