import { BODY_CLASSES, CLASS_ORDER } from '../../game/vehicleModels.js';
import { useI18n } from '../../i18n.js';

// 차체 디자인: 서버 성능 모델 목록에 실제로 있는 차종과 지금 차체를 보여 준다 (없는 차종은 늘어놓지 않음)
//  - 차체는 성능 모델과 한 몸이라 바꾸면 그 차종의 성능이 된다 (색 · 마감 · 스티커 · 바퀴 모양은 성능을 바꾸지 않음)
//  - 가진 차종만 바로 바꿀 수 있고, 나머지는 성능 상점 안내. 지금 차체는 색이 아니라 "지금 차체" 글자로도 표시
export default function BodyDesignPanel({ bodyClass, models, owned, disabled, onSwitch, onShop }) {
  const { t } = useI18n();
  const ownedByClass = new Map(owned.map((m) => [m.bodyClass, m]));
  const offered = new Set([bodyClass, ...models.map((m) => m.bodyClass)]);
  const classes = CLASS_ORDER.filter((c) => offered.has(c));
  return (
    <section className="vc-section" aria-label={t('vehicleBodyDesign')}>
      <h3>{t('vehicleBodyDesign')}</h3>
      <ul className="vc-bodies">
        {classes.map((c) => {
          const now = c === bodyClass;
          const m = ownedByClass.get(c);
          return (
            <li key={c} className={now ? 'now' : ''}>
              <b>{BODY_CLASSES[c].name}</b>
              <small>{BODY_CLASSES[c].role}</small>
              {now ? <em>{t('vehicleCurrentBody')}</em>
                : m ? <button type="button" className="btn" disabled={disabled} onClick={() => onSwitch(m)}>{t('vehicleSwitchBody')}</button>
                  : <small>{t('vehicleBodyAtPerformanceShop')}</small>}
            </li>
          );
        })}
      </ul>
      <small className="garage-note">{t('vehicleBodyDesignNote')}</small>
      {onShop && <button type="button" className="btn" onClick={onShop}>{t('vehicleViewPerformanceShop')}</button>}
    </section>
  );
}
