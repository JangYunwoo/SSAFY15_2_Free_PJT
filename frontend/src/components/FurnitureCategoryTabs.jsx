import { useState } from 'react';
import { FURNITURE_CATEGORIES, inFurnitureCategory } from '../data/catalog.js';
import { useI18n } from '../i18n.js';

// 가구 목록 위 카테고리 탭 (전체 · 소파·의자 · 테이블·책상 …): 목록에 있는 가구 수를 같이 보여 주고, 하나도 없는 카테고리는 숨김
//  고른 탭은 가구점 · 놓아 보기 · 배치 목록을 오가도 그대로 (모듈 안에 기억)
let remembered = 'all';
export function useFurnitureCategory() {
  const [category, setCategory] = useState(remembered);
  return [category, (next) => { remembered = next; setCategory(next); }];
}

// 카테고리 이름 번역 키 (data/catalog.js FURNITURE_CATEGORIES 의 id): seat → furnitureCatSeat
const catKey = (id) => `furnitureCat${id[0].toUpperCase()}${id.slice(1)}`;

export default function FurnitureCategoryTabs({ items, value, onChange }) {
  const { t } = useI18n();
  const count = (id) => items.filter(inFurnitureCategory(id)).length;
  const tabs = [['all'], ...FURNITURE_CATEGORIES].filter(([id]) => id === 'all' || id === value || count(id));
  return <div className="shop-tabs furniture-cats" role="tablist" aria-label={t('furnitureCatAria')}>
    {tabs.map(([id]) => <button key={id} type="button" role="tab" aria-selected={value === id} className={`chip${value === id ? ' on' : ''}`}
      onClick={() => onChange(id)}>{t(catKey(id))} <small>{count(id)}</small></button>)}
  </div>;
}
