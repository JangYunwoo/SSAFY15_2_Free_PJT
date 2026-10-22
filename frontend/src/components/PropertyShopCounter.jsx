import { useEffect, useRef, useState } from 'react';

const GOODS_ICONS={PROPERTY_BREAD:'🥖',PROPERTY_FLOWER:'💐',PROPERTY_BOOK:'📚'};
export default function PropertyShopCounter({engine,propertyId}) {
  const [items,setItems]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(false),alive=useRef(false);
  const load=async()=>{try{const r=await engine.homeShop(propertyId);if(alive.current)setItems(r.items);}catch(e){if(alive.current)setMessage(e.message||'상품을 불러오지 못했어요. 다시 확인해 주세요.');}};
  useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;};},[engine,propertyId]);
  const trade=async(item,side)=>{
    if(pending.current)return;pending.current=true;setBusy(true);setMessage('');
    try {const r=await engine.tradeHomeGoods(propertyId,item.code,side);if(alive.current){setMessage(r?.ok?`${item.name} 1개를 ${side==='BUY'?'매입':'판매'}했어요.`:r?.message||'거래하지 못했어요.');await load();}}
    catch(e){if(alive.current)setMessage(e.message||'연결을 확인하고 다시 시도해 주세요.');}
    finally{pending.current=false;if(alive.current)setBusy(false);}
  };
  return <section className="estate-shop-counter" aria-label="상점 상품 거래" aria-busy={busy}>
    <h3>우리 가게 상품 거래</h3><p>보유 상품은 내 상점들이 함께 사용해요. 판매가는 매입가의 80%예요.</p>
    {items?items.map(item=><div className="estate-goods-row" key={item.code}>
      <div><span aria-hidden="true">{GOODS_ICONS[item.code]}</span><b>{item.name}</b><small>보유 {item.quantity}개</small></div>
      <div><button type="button" disabled={busy} onClick={()=>trade(item,'BUY')}>매입 {item.buyPrice}벨</button><button type="button" disabled={busy||item.quantity<1} onClick={()=>trade(item,'SELL')}>판매 {item.sellPrice}벨</button></div>
    </div>):message?<button type="button" disabled={busy} onClick={load}>상품 다시 불러오기</button>:<p role="status">상품을 불러오고 있어요…</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
