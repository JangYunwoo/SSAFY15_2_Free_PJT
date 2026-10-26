import { BODY_CLASSES, CLASS_ORDER } from '../../game/vehicleModels.js';

// 차체 디자인: 서버 성능 모델 목록에 실제로 있는 차종과 지금 차체를 보여 준다 (없는 차종은 늘어놓지 않음)
//  - 차체는 성능 모델과 한 몸이라 바꾸면 그 차종의 성능이 된다 (색 · 마감 · 스티커 · 바퀴 모양은 성능을 바꾸지 않음)
//  - 가진 차종만 바로 바꿀 수 있고, 나머지는 성능 상점 안내. 지금 차체는 색이 아니라 "지금 차체" 글자로도 표시
export default function BodyDesignPanel({ bodyClass, models, owned, disabled, onSwitch, onShop }) {
  const ownedByClass = new Map(owned.map((m) => [m.bodyClass, m]));
  const offered = new Set([bodyClass, ...models.map((m) => m.bodyClass)]);
  const classes = CLASS_ORDER.filter((c) => offered.has(c));
  return (
    <section className="vc-section" aria-label="차체 디자인">
      <h3>차체 디자인</h3>
      <ul className="vc-bodies">
        {classes.map((c) => {
          const now = c === bodyClass;
          const m = ownedByClass.get(c);
          return (
            <li key={c} className={now ? 'now' : ''}>
              <b>{BODY_CLASSES[c].name}</b>
              <small>{BODY_CLASSES[c].role}</small>
              {now ? <em>✓ 지금 차체</em>
                : m ? <button type="button" className="btn" disabled={disabled} onClick={() => onSwitch(m)}>이 차체로 바꾸기</button>
                  : <small>성능 상점에서 살 수 있어요</small>}
            </li>
          );
        })}
      </ul>
      <small className="garage-note">색 · 마감 · 스티커는 속도와 충돌 크기를 바꾸지 않아요. 차체를 바꾸면 그 차종의 성능으로 달려요.</small>
      {onShop && <button type="button" className="btn" onClick={onShop}>성능 상점 보기</button>}
    </section>
  );
}
