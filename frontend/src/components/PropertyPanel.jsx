import { useUi } from '../game/ui.js';
import { DEMO_PROPERTIES, DEMO_FURNITURE, PLACEABLE_FURNITURE } from '../game/propertyDemo.js';
import { furnitureImage } from '../data/catalog.js';

export default function PropertyPanel({ engine, inside }) {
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
  const title = tab === 'homes' ? '집 고르기' : tab === 'furniture' ? '가구 구매' : '가구 배치';

  return <section id="propertyPanel" className="panel" aria-label={title}>
    <div className="shop-head">
      <h2>{title}</h2>
      <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 냥</span>
      <button type="button" className="btn shop-x" onClick={() => engine.closeProperties()}>닫기</button>
    </div>
    {demo?.error && <p className="shop-desc">{demo.error}</p>}
    {!demo?.loaded && !demo?.error && <p className="shop-desc">{demo?.loading ? '집 정보를 서버에서 불러오는 중…' : '집 구매·배치는 서버 연결이 필요해요.'}</p>}
    {demo?.loaded && tab === 'homes' && <p className="shop-desc">북촌 햇살집은 시작 집으로 지급돼요. 구매·배치 기록은 서버에 저장됩니다.</p>}
    {demo?.loaded && tab === 'homes' && <div className="property-list">
      {DEMO_PROPERTIES.map((property) => {
        const owned = demo.owned.includes(property.id);
        return <article className="property-card" key={property.id}>
          <span className="property-icon" style={{ background: property.accent }}>{property.icon}</span>
          <div><b>{property.name}</b><small>{property.description}</small><span className="item-price"><i className="coin" />{property.price.toLocaleString()} 냥</span></div>
          {owned ? <button type="button" className="btn green" disabled={!demo.online || busy} onClick={() => engine.enterDemoProperty(property.id)}>입장</button>
            : <button type="button" className="btn green" disabled={busy || !demo.online || coins < property.price} onClick={() => engine.buyDemoProperty(property.id)}>{coins < property.price ? '냥이 모자라요' : '구매'}</button>}
        </article>;
      })}
      <p className="shop-desc">집을 선택해 입장하면 가구를 구매하고 배치할 수 있어요.</p>
    </div>}
    {demo?.loaded && (tab === 'furniture' || tab === 'decorate') && <>
      <p className="shop-desc">{tab === 'furniture' ? '집을 구매한 뒤 가구를 살 수 있어요.' : active ? '가구를 고르거나 놓인 가구를 클릭하세요. WASD로 가구를 움직이고 E로 놓고 R로 회전할 수 있어요.' : '가구를 배치하려면 구매한 집에 입장해 주세요.'}</p>
      <div className="property-list">
        {tab === 'decorate' && visibleFurniture.length === 0 && <p className="shop-desc">배치 가능한 가구가 없어요. 가구를 더 구매하거나 놓인 가구를 옮겨 주세요.</p>}
        {visibleFurniture.map((item) => <article className="property-card" key={item.id}>
          <span className="property-icon">{furnitureImage(item) ? <img src={furnitureImage(item)} alt="" draggable={false} /> : item.icon}</span>
          <div><b>{item.name}</b><small>보유 {demo.inventory[item.id] || 0}개 · 배치 가능 {available(item.id)}개</small>{tab === 'furniture' && <span className="item-price"><i className="coin" />{item.price.toLocaleString()} 냥</span>}</div>
          {tab === 'furniture' ? <button type="button" className="btn green" disabled={busy || !demo.online || coins < item.price} onClick={() => engine.buyDemoFurniture(item.id)}>{coins < item.price ? '냥이 모자라요' : '구매'}</button>
            : <button type="button" className="btn green" disabled={!demo.online || !inside || !active || available(item.id) <= 0} onClick={() => engine.startPlacing(item.id)}>배치</button>}
        </article>)}
      </div>
    </>}
  </section>;
}
