import { WHEEL_HELP, WHEEL_LABEL } from '../game/wheelChoice.js';

// 바퀴 고르기: 자동 선택(기본) · 생성된 바퀴 유지 · 안정적인 기본 바퀴
//  resolved = wheelChoice.resolveWheels 결과 (미리보기 모델에서 읽음). 고를 수 없는 방식은 막고 이유를 보여 줌
//  고른 것은 색만이 아니라 글자(✓)와 aria-checked 로도 보인다. 속도 · 크기 · 좌석은 바뀌지 않는다
export default function WheelChoicePanel({ resolved, value = 'auto', disabled, onChange }) {
  const order = ['auto', 'generated', 'default'];
  return (
    <section className="vc-section wheel-choice" aria-label="바퀴">
      <h3>바퀴</h3>
      {!resolved && <p className="garage-note">자동차 모양을 불러오는 중…</p>}
      {resolved && <>
        <div className="vc-row" role="radiogroup" aria-label="바퀴 방식">
          {order.map((k) => {
            const allowed = resolved.options.includes(k), on = value === k;
            return (
              <button key={k} type="button" role="radio" aria-checked={on} disabled={disabled || !allowed}
                className={`btn${on ? ' green' : ''}`} title={allowed ? WHEEL_HELP[k] : resolved.blocked?.[k] ?? '이 자동차는 고를 수 없어요'}
                aria-describedby={`wheel-help-${k}`} onClick={() => onChange?.(k)}>
                {on ? '✓ ' : ''}{WHEEL_LABEL[k]}
              </button>
            );
          })}
        </div>
        <ul className="wheel-help">
          {order.map((k) => (
            <li key={k} id={`wheel-help-${k}`}><b>{WHEEL_LABEL[k]}</b> — {resolved.options.includes(k) ? WHEEL_HELP[k] : (resolved.blocked?.[k] ?? '이 자동차는 고를 수 없어요.')}</li>
          ))}
        </ul>
        <p className="garage-note" role="status">ℹ️ {resolved.reason}</p>
      </>}
    </section>
  );
}
