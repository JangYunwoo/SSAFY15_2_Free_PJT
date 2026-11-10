import { useI18n } from '../i18n.js';

// 바퀴 고르기: 자동 선택(기본) · 생성된 바퀴 유지 · 안정적인 기본 바퀴
//  resolved = wheelChoice.resolveWheels 결과 (미리보기 모델에서 읽음). 고를 수 없는 방식은 막고 이유를 보여 줌
//  고른 것은 색만이 아니라 글자(✓)와 aria-checked 로도 보인다. 속도 · 크기 · 좌석은 바뀌지 않는다
export default function WheelChoicePanel({ resolved, value = 'auto', disabled, onChange }) {
  const { t } = useI18n();
  const order = ['auto', 'generated', 'default'];
  const label = (key) => t(`vehicleWheel${key[0].toUpperCase()}${key.slice(1)}`);
  const help = (key) => t(`vehicleWheel${key[0].toUpperCase()}${key.slice(1)}Help`);
  return (
    <section className="vc-section wheel-choice" aria-label={t('vehicleWheels')}>
      <h3>{t('vehicleWheels')}</h3>
      {!resolved && <p className="garage-note">{t('vehicleShapeLoading')}</p>}
      {resolved && <>
        <div className="vc-row" role="radiogroup" aria-label={t('vehicleWheelStyle')}>
          {order.map((k) => {
            const allowed = resolved.options.includes(k), on = value === k;
            return (
              <button key={k} type="button" role="radio" aria-checked={on} disabled={disabled || !allowed}
                className={`btn${on ? ' green' : ''}`} title={allowed ? help(k) : resolved.blocked?.[k] ?? t('vehicleWheelUnavailable')}
                aria-describedby={`wheel-help-${k}`} onClick={() => onChange?.(k)}>
                {on ? '✓ ' : ''}{label(k)}
              </button>
            );
          })}
        </div>
        <ul className="wheel-help">
          {order.map((k) => (
            <li key={k} id={`wheel-help-${k}`}><b>{label(k)}</b> — {resolved.options.includes(k) ? help(k) : (resolved.blocked?.[k] ?? t('vehicleWheelUnavailable'))}</li>
          ))}
        </ul>
        <p className="garage-note" role="status">ℹ️ {resolved.reason}</p>
      </>}
    </section>
  );
}
