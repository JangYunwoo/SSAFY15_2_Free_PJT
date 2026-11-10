import { GRADES } from './fishDexView.js';

const names = new Intl.Collator('ko');
const rarity = grade => { const rank = GRADES.indexOf(grade); return rank < 0 ? GRADES.length : rank; };

/** 가방의 어획 개체: 희귀도 내림차순 → 가나다순 → 같은 이름은 길이 내림차순. */
export function sortFishInventory(items = []) {
  return [...items].sort((a, b) => rarity(a.grade) - rarity(b.grade)
    || names.compare(a.name || '', b.name || '')
    || (Number(b.lengthCm) || 0) - (Number(a.lengthCm) || 0));
}
