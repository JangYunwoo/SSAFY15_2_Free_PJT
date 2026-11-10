import { useUi } from '../game/ui.js';
import { DEMO_PROPERTIES, DEMO_FURNITURE, PLACEABLE_FURNITURE } from '../game/propertyDemo.js';
import { furnitureImage } from '../data/catalog.js';
import { useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 데모 집 이름 · 설명 (game/propertyDemo.js 는 한국어) — 영어는 번역 키
const PROPERTY_KEYS = { sunny: ['propertySunnyName', 'propertySunnyDesc'], garden: ['propertyGardenName', 'propertyGardenDesc'] };

export default function PropertyPanel({ engine, inside }) {
  const { language, t } = useI18n();
  const panel = useUi((state) => state.propertyPanel);
  const demo = useUi((state) => state.propertyDemo);
  const coins = useUi((state) => state.player?.coins ?? 0);
  const busy = useUi((state) => state.propertyBusy);
  const active = useUi((state) => state.propertyActive);
  if (!panel) return null;
  const tab = inside && active ? panel.tab : 'homes';
  const placed = [...Object.values(demo?.layouts || {}).flat(), ...(demo?.legacyHouse || [])];
  const available = (id) => (demo?.inventory[id] || 0) - placed.filter((entry) => entry.itemId === id).length;
  const visibleFurniture = tab === 'decorate'
    ? PLACEABLE_FURNITURE.filter((item) => available(item.id) > 0)
    : DEMO_FURNITURE;
  const title = tab === 'homes' ? t('propertyTitleHomes') : tab === 'furniture' ? t('propertyTitleFurniture') : t('propertyTitleDecorate');
  const propertyText = (property, index) => (PROPERTY_KEYS[property.id] ? t(PROPERTY_KEYS[property.id][index]) : index ? property.description : property.name);

  return <section id="propertyPanel" className="panel" aria-label={title}>
    <div className="shop-head">
      <h2>{title}</h2>
      <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> {t('currency')}</span>
      <button type="button" className="btn shop-x" onClick={() => engine.closeProperties()}>{t('close')}</button>
    </div>
    {demo?.error && <p className="shop-desc">{demo.error}</p>}
    {!demo?.loaded && !demo?.error && <p className="shop-desc">{demo?.loading ? t('propertyLoading') : t('propertyNeedServer')}</p>}
    {demo?.loaded && tab === 'homes' && <p className="shop-desc">{t('propertyHomesDesc')}</p>}
    {demo?.loaded && tab === 'homes' && <div className="property-list">
      {DEMO_PROPERTIES.map((property) => {
        const owned = demo.owned.includes(property.id);
        return <article className="property-card" key={property.id}>
          <span className="property-icon" style={{ background: property.accent }}>{property.icon}</span>
          <div><b>{propertyText(property, 0)}</b><small>{propertyText(property, 1)}</small><span className="item-price"><i className="coin" />{property.price.toLocaleString()} {t('currency')}</span></div>
          {owned ? <button type="button" className="btn green" disabled={!demo.online || busy} onClick={() => engine.enterDemoProperty(property.id)}>{t('propertyEnter')}</button>
            : <button type="button" className="btn green" disabled={busy || !demo.online || coins < property.price} onClick={() => engine.buyDemoProperty(property.id)}>{coins < property.price ? t('shopShort') : t('shopItemBuy')}</button>}
        </article>;
      })}
      <p className="shop-desc">{t('propertyEnterHint')}</p>
    </div>}
    {demo?.loaded && (tab === 'furniture' || tab === 'decorate') && <>
      <p className="shop-desc">{tab === 'furniture' ? t('propertyFurnitureDesc') : active ? t('propertyDecorateDesc') : t('propertyEnterFirst')}</p>
      <div className="property-list">
        {tab === 'decorate' && visibleFurniture.length === 0 && <p className="shop-desc">{t('propertyNoPlaceable')}</p>}
        {visibleFurniture.map((item) => <article className="property-card" key={item.id}>
          <span className="property-icon">{furnitureImage(item) ? <img src={furnitureImage(item)} alt="" draggable={false} /> : item.icon}</span>
          <div><b>{localizeItemName(item.name, item.id, language)}</b><small>{t('propertyOwnedPlaceable', { owned: demo.inventory[item.id] || 0, available: available(item.id) })}</small>{tab === 'furniture' && <span className="item-price"><i className="coin" />{item.price.toLocaleString()} {t('currency')}</span>}</div>
          {tab === 'furniture' ? <button type="button" className="btn green" disabled={busy || !demo.online || coins < item.price} onClick={() => engine.buyDemoFurniture(item.id)}>{coins < item.price ? t('shopShort') : t('shopItemBuy')}</button>
            : <button type="button" className="btn green" disabled={!demo.online || !inside || !active || available(item.id) <= 0} onClick={() => engine.startPlacing(item.id)}>{t('propertyPlace')}</button>}
        </article>)}
      </div>
    </>}
  </section>;
}
