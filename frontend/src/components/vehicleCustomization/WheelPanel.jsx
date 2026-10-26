// 바퀴: 지금은 차종마다 정해진 안정적인 기본 바퀴 하나 (고르는 자리만 먼저 둔다)
//  바퀴 모양은 속도 · 충돌 크기 · 좌석 위치를 바꾸지 않는다
export default function WheelPanel() {
  return (
    <section className="vc-section" aria-label="바퀴">
      <h3>바퀴</h3>
      <div className="vc-row" role="radiogroup" aria-label="바퀴 방식">
        <button type="button" role="radio" aria-checked="true" className="btn green">✓ 기본 바퀴</button>
      </div>
      <small className="garage-note">차종에 맞춘 안정적인 바퀴예요. 다른 바퀴 고르기는 곧 열려요.</small>
    </section>
  );
}
