import { useState } from 'react';
import { FURNITURE_CATEGORIES, inFurnitureCategory } from '../data/catalog.js';

// 가구 목록 위 카테고리 탭 (전체 · 소파·의자 · 테이블·책상 …): 목록에 있는 가구 수를 같이 보여 주고, 하나도 없는 카테고리는 숨김
//  고른 탭은 가구점 · 놓아 보기 · 배치 목록을 오가도 그대로 (모듈 안에 기억)
let remembered = 'all';
export function useFurnitureCategory() {
  const [category, setCategory] = useState(remembered);
  return [category, (next) => { remembered = next; setCategory(next); }];
}

export default function FurnitureCategoryTabs({ items, value, onChange }) {
  const count = (id) => items.filter(inFurnitureCategory(id)).length;
  const tabs = [['all', '전체'], ...FURNITURE_CATEGORIES].filter(([id]) => id === 'all' || id === value || count(id));
  return <div className="shop-tabs furniture-cats" role="tablist" aria-label="가구 종류">
    {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} className={`chip${value === id ? ' on' : ''}`}
      onClick={() => onChange(id)}>{label} <small>{count(id)}</small></button>)}
  </div>;
}
