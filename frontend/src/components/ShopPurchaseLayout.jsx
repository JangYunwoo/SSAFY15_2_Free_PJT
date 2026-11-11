import './shopPurchaseLayout.css';

// Only the catalog scrolls; selecting an item keeps its purchase controls in view.
export default function ShopPurchaseLayout({ children, details }) {
  return <div className={`shop-purchase-layout${details ? ' has-selection' : ''}`}>
    <div className="shop-purchase-catalog">{children}</div>
    {details && <aside className="shop-purchase-details">{details}</aside>}
  </div>;
}
